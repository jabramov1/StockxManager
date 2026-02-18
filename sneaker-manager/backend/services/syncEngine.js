const cron = require('node-cron');
const { getDb, getConfig } = require('../database');
const { createLogger } = require('../utils/logger');
const { notifyCriticalError, notifySaleDetected, notifyDelistSuccess, notifyDelistFailure } = require('./notificationService');

const logger = createLogger('SyncEngine');

const LOCK_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
let cronJob = null;
let running = false;

function acquireLock() {
  const db = getDb();
  const existing = db.prepare("SELECT value FROM config WHERE key = 'sync_lock_at'").get();

  if (existing && existing.value) {
    const lockAge = Date.now() - new Date(existing.value).getTime();
    if (lockAge < LOCK_TIMEOUT_MS) {
      return false; // Lock is valid
    }
    logger.warn('Stale sync lock detected, taking over');
  }

  db.prepare("INSERT OR REPLACE INTO config VALUES ('sync_lock_at', ?)").run(new Date().toISOString());
  return true;
}

function releaseLock() {
  try {
    const db = getDb();
    db.prepare("DELETE FROM config WHERE key = 'sync_lock_at'").run();
  } catch (err) {
    logger.error('Failed to release sync lock', err.message);
  }
}

function isRunning() {
  return running;
}

function getStatus() {
  return running ? 'running' : 'idle';
}

function logSync(action, productId, platform, status, message, details) {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO sync_log (platform, action, product_id, status, message, details)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(platform, action, productId, status, message || null, details ? JSON.stringify(details) : null);
  } catch (err) {
    logger.error('Failed to write sync log', err.message);
  }
}

function getAdapter(platform) {
  switch (platform) {
    case 'stockx': return new (require('../adapters/StockXAdapter'))();
    case 'ebay': return new (require('../adapters/EbayAdapter'))();
    case 'goat': return new (require('../adapters/GoatAdapter'))();
    default: throw new Error(`Unknown platform: ${platform}`);
  }
}

async function processRetryQueue() {
  const db = getDb();
  const pending = db.prepare(
    'SELECT * FROM pending_actions WHERE next_retry_at <= ? AND attempts < max_attempts'
  ).all(new Date().toISOString());

  if (pending.length === 0) return;
  logger.info(`Processing ${pending.length} pending retry actions`);

  for (const action of pending) {
    try {
      const adapter = getAdapter(action.platform);
      const payload = JSON.parse(action.payload || '{}');

      if (action.action === 'delist') {
        // Backward compatibility: old payloads used "listingId"
        const platformListingId = payload.platform_listing_id || payload.listingId;
        if (!platformListingId) {
          throw new Error('Missing platform listing ID in retry payload');
        }

        if (action.platform === 'stockx') {
          let ids;
          try { ids = JSON.parse(platformListingId); } catch { ids = [platformListingId]; }
          for (const id of (Array.isArray(ids) ? ids : [ids]).filter(Boolean)) {
            await adapter.deleteListing(id);
          }
        } else {
          await adapter.deleteListing(platformListingId);
        }
        db.prepare('DELETE FROM pending_actions WHERE id = ?').run(action.id);

        // Update the listing status
        if (payload.listing_id) {
          db.prepare("UPDATE platform_listings SET status = 'delisted' WHERE id = ?").run(payload.listing_id);
        }

        logSync('delist_retry', action.product_id, action.platform, 'success', 'Retry succeeded');
        notifyDelistSuccess(action.platform, action.product_id);

      } else if (action.action === 'list') {
        const productId = payload.productId;
        const askPrice = payload.askPrice;
        const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
        if (!product) {
          // Product was deleted — nothing to list, discard
          db.prepare('DELETE FROM pending_actions WHERE id = ?').run(action.id);
        } else {
          const qty = product.quantity || 1;
          if (action.platform === 'stockx') {
            const { variantId } = await adapter.findVariantId(product.sku, product.size);
            const listingIds = [];
            for (let i = 0; i < qty; i++) {
              const listing = await adapter.createListing(variantId, askPrice);
              if (listing?.listingId) listingIds.push(String(listing.listingId));
            }
            if (listingIds.length > 0) {
              db.prepare(
                "UPDATE platform_listings SET platform_listing_id = ?, status = 'active' WHERE product_id = ? AND platform = ?"
              ).run(JSON.stringify(listingIds), productId, action.platform);
            }
          } else if (action.platform === 'ebay') {
            const { offerId, listingId } = await adapter.listProduct(product, askPrice, qty);
            db.prepare(
              "UPDATE platform_listings SET platform_listing_id = ?, platform_item_id = ?, status = 'active' WHERE product_id = ? AND platform = ?"
            ).run(String(offerId), String(listingId), productId, action.platform);
          }
          db.prepare('DELETE FROM pending_actions WHERE id = ?').run(action.id);
          logSync('list_retry', productId, action.platform, 'success', 'Retry succeeded');
        }
      }
    } catch (err) {
      const backoffMinutes = [1, 5, 15, 60, 240][action.attempts] || 240;
      const nextRetry = new Date(Date.now() + backoffMinutes * 60000).toISOString();

      db.prepare(
        'UPDATE pending_actions SET attempts = attempts + 1, next_retry_at = ?, last_error = ? WHERE id = ?'
      ).run(nextRetry, err.message, action.id);

      logSync(`${action.action}_retry`, action.product_id, action.platform, 'error',
        `Attempt ${action.attempts + 1}/${action.max_attempts}: ${err.message}`);

      if (action.attempts + 1 >= action.max_attempts) {
        notifyCriticalError(action.platform, action.product_id, action.action,
          `Max retries (${action.max_attempts}) exhausted: ${err.message}`);
      }
    }
  }
}

function enqueueRetry(action, productId, platform, payload, errorMsg) {
  const db = getDb();
  db.prepare(
    'INSERT INTO pending_actions (action, product_id, platform, payload, last_error) VALUES (?, ?, ?, ?, ?)'
  ).run(action, productId, platform, JSON.stringify(payload), errorMsg);
}

async function checkForSales(platform) {
  const db = getDb();
  const adapter = getAdapter(platform);

  // Get last checked timestamp
  const cred = db.prepare('SELECT last_checked_at FROM platform_credentials WHERE platform = ?').get(platform);
  const since = cred?.last_checked_at || new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const orders = await adapter.getSoldOrders(since);

  // Update last checked timestamp
  db.prepare("UPDATE platform_credentials SET last_checked_at = datetime('now') WHERE platform = ?").run(platform);

  // Match orders to our listings — handles both single IDs and JSON arrays (StockX)
  const sales = [];
  const activeListings = db.prepare(
    "SELECT * FROM platform_listings WHERE platform = ? AND status = 'active'"
  ).all(platform);

  for (const order of orders) {
    for (const listing of activeListings) {
      let matched = false;

      // eBay: match platform_item_id (legacyItemId)
      if (listing.platform_item_id === String(order.listingId)) {
        matched = true;
      }

      // StockX: platform_listing_id is a JSON array of individual ask IDs
      if (!matched && listing.platform_listing_id) {
        try {
          const ids = JSON.parse(listing.platform_listing_id);
          if (Array.isArray(ids) && ids.includes(String(order.listingId))) {
            matched = true;
          }
        } catch {
          // Single ID (legacy format)
          if (listing.platform_listing_id === String(order.listingId)) matched = true;
        }
      }

      if (matched) {
        sales.push({
          soldListingId: String(order.listingId),
          platform_listing_id: listing.platform_listing_id,
          product_id: listing.product_id,
          listing_db_id: listing.id,
          soldPrice: order.amount || order.soldPrice,
        });
        break;
      }
    }
  }

  return sales;
}

// Decrement product quantity and return new value
function decrementQuantity(productId) {
  const db = getDb();
  db.prepare('UPDATE products SET quantity = MAX(0, quantity - 1) WHERE id = ?').run(productId);
  const row = db.prepare('SELECT quantity FROM products WHERE id = ?').get(productId);
  return row?.quantity ?? 0;
}

// Remove one StockX listing ID from the JSON array; returns remaining IDs
function removeStockXListingId(currentJson, soldId) {
  try {
    const ids = JSON.parse(currentJson);
    return Array.isArray(ids) ? ids.filter(id => id !== soldId) : [];
  } catch {
    return [];
  }
}

async function markSaleAndDecrement(sale, platform, connectedPlatforms) {
  const db = getDb();

  if (platform === 'stockx') {
    // Remove just the sold listing ID from the array
    const remaining = removeStockXListingId(sale.platform_listing_id, sale.soldListingId);
    const newQty = decrementQuantity(sale.product_id);

    if (remaining.length === 0 || newQty === 0) {
      // All pairs sold — mark listing as sold
      db.prepare("UPDATE platform_listings SET status = 'sold', sold_at = datetime('now'), sold_price = ? WHERE id = ?")
        .run(sale.soldPrice, sale.listing_db_id);
      await delistFromPlatforms(sale.product_id, connectedPlatforms.filter(p => p !== platform));
    } else {
      // Still have pairs left — update the ID array and keep listing active
      db.prepare('UPDATE platform_listings SET platform_listing_id = ? WHERE id = ?')
        .run(JSON.stringify(remaining), sale.listing_db_id);
      // Update eBay quantity to match
      const ebayListing = db.prepare(
        "SELECT * FROM platform_listings WHERE product_id = ? AND platform = 'ebay' AND status = 'active'"
      ).get(sale.product_id);
      if (ebayListing) {
        try {
          const ebay = getAdapter('ebay');
          await ebay.updateListing(ebayListing.platform_listing_id, ebayListing.ask_price);
          // Note: eBay quantity update requires republishing — updateListing handles this
        } catch (err) {
          logger.warn(`Failed to sync eBay qty after StockX sale: ${err.message}`);
        }
      }
    }
  } else if (platform === 'ebay') {
    const newQty = decrementQuantity(sale.product_id);

    if (newQty === 0) {
      // All sold — mark listing done and delist from StockX
      db.prepare("UPDATE platform_listings SET status = 'sold', sold_at = datetime('now'), sold_price = ? WHERE id = ?")
        .run(sale.soldPrice, sale.listing_db_id);
      await delistFromPlatforms(sale.product_id, connectedPlatforms.filter(p => p !== platform));
    }
    // If qty > 0, eBay auto-decrements its own counter — nothing to do
  }
}

async function delistFromPlatforms(productId, platforms) {
  const db = getDb();

  for (const platform of platforms) {
    try {
      const listing = db.prepare(
        "SELECT * FROM platform_listings WHERE product_id = ? AND platform = ? AND status = 'active'"
      ).get(productId, platform);

      if (!listing) continue;

      // Log BEFORE acting
      logSync('delist', productId, platform, 'pending', 'Attempting delist');

      const adapter = getAdapter(platform);
      // StockX: platform_listing_id is a JSON array — delete all asks
      if (platform === 'stockx') {
        let ids;
        try { ids = JSON.parse(listing.platform_listing_id); } catch { ids = [listing.platform_listing_id]; }
        for (const id of (Array.isArray(ids) ? ids : [ids]).filter(Boolean)) {
          await adapter.deleteListing(id);
        }
      } else {
        await adapter.deleteListing(listing.platform_listing_id);
      }

      db.prepare("UPDATE platform_listings SET status = 'delisted' WHERE id = ?").run(listing.id);
      logSync('delist', productId, platform, 'success');
      notifyDelistSuccess(platform, productId);
    } catch (err) {
      const db = getDb();
      const listing = db.prepare(
        "SELECT * FROM platform_listings WHERE product_id = ? AND platform = ?"
      ).get(productId, platform);

      if (listing) {
        db.prepare("UPDATE platform_listings SET status = 'error', error_message = ? WHERE id = ?")
          .run(err.message, listing.id);
      }

      logSync('delist', productId, platform, 'error', err.message);
      notifyDelistFailure(platform, productId, err.message);

      // Enqueue for retry
      enqueueRetry('delist', productId, platform, {
        platform_listing_id: listing?.platform_listing_id,
        listing_id: listing?.id,
      }, err.message);
    }
  }
}

async function runSync() {
  if (!acquireLock()) {
    logger.info('Sync already running, skipping');
    return;
  }

  running = true;
  logger.info('Sync started');

  try {
    // Step 0: Process retry queue first
    await processRetryQueue();

    const db = getDb();
    const connectedPlatforms = db.prepare(
      "SELECT platform FROM platform_credentials WHERE connected = 1"
    ).all().map(r => r.platform).filter(p => p !== 'goat');

    if (connectedPlatforms.length === 0) {
      logger.info('No platforms connected, skipping sync');
      return;
    }

    for (const platform of connectedPlatforms) {
      try {
        const sales = await checkForSales(platform);

        for (const sale of sales) {
          notifySaleDetected(platform, sale.product_id, sale.soldPrice);

          await markSaleAndDecrement(sale, platform, connectedPlatforms);

          logSync('check_sales', sale.product_id, platform, 'success',
            `Sale detected, price: $${sale.soldPrice}`);
        }

        if (sales.length === 0) {
          logSync('check_sales', null, platform, 'success', 'No new sales');
        }
      } catch (err) {
        logSync('check_sales', null, platform, 'error', err.message);
        logger.error(`Sync error for ${platform}`, err.message);
      }
    }
  } finally {
    running = false;
    releaseLock();
    logger.info('Sync completed');
  }
}

function startCron() {
  const intervalMinutes = parseInt(getConfig('sync_interval_minutes') || '5', 10);
  logger.info(`Starting sync cron job every ${intervalMinutes} minutes`);

  if (cronJob) {
    cronJob.stop();
  }

  cronJob = cron.schedule(`*/${intervalMinutes} * * * *`, () => {
    runSync().catch(err => {
      logger.error('Cron sync failed', err.message);
    });
  });
}

function stopCron() {
  if (cronJob) {
    cronJob.stop();
    cronJob = null;
  }
}

module.exports = { runSync, startCron, stopCron, isRunning, getStatus, releaseLock };
