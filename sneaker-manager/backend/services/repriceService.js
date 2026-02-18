const { getDb } = require('../database');
const { createLogger } = require('../utils/logger');

const logger = createLogger('RepriceService');

// Will be fully implemented in Phase 4
// Skeleton for now so routes can reference it

function getAdapter(platform) {
  switch (platform) {
    case 'stockx': return new (require('../adapters/StockXAdapter'))();
    case 'ebay': return new (require('../adapters/EbayAdapter'))();
    case 'goat': return new (require('../adapters/GoatAdapter'))();
    default: throw new Error(`Unknown platform: ${platform}`);
  }
}

function parseStockXListingIds(value) {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) {
      return parsed.map(id => String(id)).filter(Boolean);
    }
  } catch {
    // Legacy single-ID format; fall through
  }
  return [String(value)].filter(Boolean);
}

async function getMarketData(productId) {
  const db = getDb();
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
  if (!product) throw new Error('Product not found');

  const result = {};
  const connectedPlatforms = db.prepare(
    "SELECT platform FROM platform_credentials WHERE connected = 1"
  ).all().map(r => r.platform).filter(p => p !== 'goat');

  const promises = connectedPlatforms.map(async (platform) => {
    try {
      const adapter = getAdapter(platform);
      const data = await adapter.getLowestAsk(product.sku, product.size);
      result[platform] = data;
    } catch (err) {
      logger.warn(`Failed to get market data from ${platform}`, err.message);
      result[platform] = { error: err.message };
    }
  });

  await Promise.allSettled(promises);
  return result;
}

async function applyReprice(productId, prices) {
  const db = getDb();
  const listings = db.prepare(
    "SELECT * FROM platform_listings WHERE product_id = ? AND status = 'active'"
  ).all(productId);

  const results = {};

  for (const [platform, newPrice] of Object.entries(prices)) {
    const listing = listings.find(l => l.platform === platform);
    if (!listing) {
      results[platform] = { success: false, message: 'No active listing' };
      continue;
    }

    try {
      const adapter = getAdapter(platform);
      if (platform === 'stockx') {
        const listingIds = parseStockXListingIds(listing.platform_listing_id);
        if (listingIds.length === 0) {
          throw new Error('No StockX listing IDs found');
        }
        for (const listingId of listingIds) {
          await adapter.updateListing(listingId, newPrice);
        }
      } else {
        await adapter.updateListing(listing.platform_listing_id, newPrice);
      }

      db.prepare('UPDATE platform_listings SET ask_price = ? WHERE id = ?').run(newPrice, listing.id);

      db.prepare(`
        INSERT INTO sync_log (platform, action, product_id, status, message)
        VALUES (?, 'reprice', ?, 'success', ?)
      `).run(platform, productId, `New price: $${newPrice}`);

      results[platform] = { success: true, newPrice };
    } catch (err) {
      logger.error(`Reprice failed on ${platform}`, err.message);
      results[platform] = { success: false, message: err.message };
    }
  }

  return results;
}

async function autoReprice(productId, belowLowestAskBy = 1) {
  const marketData = await getMarketData(productId);
  const prices = {};

  for (const [platform, data] of Object.entries(marketData)) {
    if (data && data.lowestAsk && !data.error) {
      prices[platform] = Math.max(data.lowestAsk - belowLowestAskBy, 1);
    }
  }

  if (Object.keys(prices).length === 0) {
    return { message: 'No market data available for repricing' };
  }

  return await applyReprice(productId, prices);
}

module.exports = { getMarketData, applyReprice, autoReprice };
