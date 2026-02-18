const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../auth');
const { getDb } = require('../database');
const {
  validate, validateQuery, validateId,
  productCreateSchema, productUpdateSchema, paginationSchema,
} = require('../utils/validation');
const { createLogger } = require('../utils/logger');

function getAdapter(platform) {
  switch (platform) {
    case 'stockx': return new (require('../adapters/StockXAdapter'))();
    case 'ebay':   return new (require('../adapters/EbayAdapter'))();
    default: return null;
  }
}

// Try to list a product on a platform — logs failures but does NOT throw
async function tryListOnPlatform(db, platform, productId, product, askPrice, logger) {
  const adapter = getAdapter(platform);
  if (!adapter) return;

  const qty = product.quantity || 1;

  try {
    if (platform === 'stockx') {
      // StockX: one ask per pair — create qty separate listings
      const { variantId } = await adapter.findVariantId(product.sku, product.size);
      const listingIds = [];
      for (let i = 0; i < qty; i++) {
        const listing = await adapter.createListing(variantId, askPrice);
        if (listing?.listingId) listingIds.push(String(listing.listingId));
      }
      if (listingIds.length > 0) {
        // Store all listing IDs as JSON array
        db.prepare(`
          UPDATE platform_listings SET platform_listing_id = ?, status = 'active'
          WHERE product_id = ? AND platform = ?
        `).run(JSON.stringify(listingIds), productId, platform);
        logger.info(`Listed on StockX: ${listingIds.length} asks created`);
      }
    } else if (platform === 'ebay') {
      // eBay: one listing with quantity=N
      const { offerId, listingId } = await adapter.listProduct(product, askPrice, qty);
      db.prepare(`
        UPDATE platform_listings SET platform_listing_id = ?, platform_item_id = ?, status = 'active'
        WHERE product_id = ? AND platform = ?
      `).run(String(offerId), String(listingId), productId, platform);
      logger.info(`Listed on eBay: offerId=${offerId}, listingId=${listingId}, qty=${qty}`);
    }
  } catch (err) {
    logger.warn(`Failed to list on ${platform}: ${err.message}`);
    db.prepare(`
      UPDATE platform_listings SET status = 'error', error_message = ? WHERE product_id = ? AND platform = ?
    `).run(err.message, productId, platform);

    // Queue for retry
    db.prepare(`
      INSERT INTO pending_actions (product_id, platform, action, payload, next_retry_at)
      VALUES (?, ?, 'list', ?, datetime('now', '+1 minute'))
    `).run(productId, platform, JSON.stringify({ productId, askPrice }));
  }
}

// Try to delist from a platform — logs failures, queues retry
async function tryDelistFromPlatform(db, platform, listingId, productId, logger) {
  const adapter = getAdapter(platform);
  if (!adapter) return;

  try {
    // StockX stores multiple listing IDs as a JSON array
    if (platform === 'stockx') {
      let ids;
      try { ids = JSON.parse(listingId); } catch { ids = [listingId]; }
      for (const id of (Array.isArray(ids) ? ids : [ids]).filter(Boolean)) {
        await adapter.deleteListing(id);
      }
    } else {
      await adapter.deleteListing(listingId);
    }
    logger.info(`Delisted from ${platform}: ${listingId}`);
  } catch (err) {
    logger.warn(`Failed to delist from ${platform}: ${err.message}`);
    // Queue for retry (product is deleted from DB but we still need to delist)
    db.prepare(`
      INSERT INTO pending_actions (product_id, platform, action, payload, next_retry_at)
      VALUES (?, ?, 'delist', ?, datetime('now', '+1 minute'))
    `).run(productId, platform, JSON.stringify({ platform_listing_id: listingId }));
  }
}

const logger = createLogger('Products');

// All product routes require auth
router.use(authMiddleware);

// GET /products — paginated list with platform listing status
router.get('/', validateQuery(paginationSchema), (req, res) => {
  try {
    const db = getDb();
    const { page, limit } = req.pagination;
    const offset = (page - 1) * limit;

    const total = db.prepare('SELECT COUNT(*) as count FROM products').get().count;
    const products = db.prepare(`
      SELECT p.*,
        json_group_array(
          CASE WHEN pl.id IS NOT NULL THEN
            json_object(
              'platform', pl.platform,
              'status', pl.status,
              'ask_price', pl.ask_price,
              'platform_listing_id', pl.platform_listing_id
            )
          ELSE NULL END
        ) as listings
      FROM products p
      LEFT JOIN platform_listings pl ON p.id = pl.product_id
      GROUP BY p.id
      ORDER BY p.created_at DESC
      LIMIT ? OFFSET ?
    `).all(limit, offset);

    // Parse the listings JSON
    for (const product of products) {
      const parsed = JSON.parse(product.listings);
      product.listings = parsed.filter(l => l !== null);
    }

    res.json({
      data: products,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    logger.error('Failed to list products', err.message);
    res.status(500).json({ error: 'Failed to list products' });
  }
});

// GET /products/:id — single product with full platform detail
router.get('/:id', validateId, (req, res) => {
  try {
    const db = getDb();
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);

    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    const listings = db.prepare('SELECT * FROM platform_listings WHERE product_id = ?').all(req.params.id);
    product.listings = listings;

    res.json(product);
  } catch (err) {
    logger.error('Failed to get product', err.message);
    res.status(500).json({ error: 'Failed to get product' });
  }
});

// POST /products — add new product
router.post('/', validate(productCreateSchema), async (req, res) => {
  try {
    const db = getDb();
    const data = req.validated;

    const result = db.prepare(`
      INSERT INTO products (sku, name, brand, colorway, size, size_type, condition, quantity, cost_price, notes, image_url)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      data.sku, data.name, data.brand || null, data.colorway || null,
      data.size, data.size_type, data.condition,
      data.quantity || 1,
      data.cost_price || null, data.notes || null, data.image_url || null
    );

    const productId = result.lastInsertRowid;

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);

    // If platforms are specified, insert pending listings then attempt to list live
    if (data.platforms) {
      const insertListing = db.prepare(`
        INSERT INTO platform_listings (product_id, platform, ask_price, status)
        VALUES (?, ?, ?, 'pending')
      `);

      const listPromises = [];
      for (const [platform, config] of Object.entries(data.platforms)) {
        if (config.enabled) {
          insertListing.run(productId, platform, config.ask_price);
          listPromises.push(
            tryListOnPlatform(db, platform, productId, product, config.ask_price, logger)
          );
        }
      }

      // Fire and forget — respond immediately, listings update in background
      Promise.allSettled(listPromises);
    }

    const listings = db.prepare('SELECT * FROM platform_listings WHERE product_id = ?').all(productId);
    product.listings = listings;

    logger.info(`Product created: ${data.sku} (ID: ${productId})`);
    res.status(201).json(product);
  } catch (err) {
    if (err.message.includes('UNIQUE constraint failed')) {
      return res.status(409).json({ error: 'A product with this SKU already exists' });
    }
    logger.error('Failed to create product', err.message);
    res.status(500).json({ error: 'Failed to create product' });
  }
});

// PUT /products/:id — update product
router.put('/:id', validateId, validate(productUpdateSchema), (req, res) => {
  try {
    const db = getDb();
    const data = req.validated;

    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Product not found' });
    }

    // Build dynamic update query from provided fields
    const fields = [];
    const values = [];
    for (const [key, value] of Object.entries(data)) {
      fields.push(`${key} = ?`);
      values.push(value);
    }

    if (fields.length === 0) {
      return res.status(400).json({ error: 'No fields to update' });
    }

    values.push(req.params.id);
    db.prepare(`UPDATE products SET ${fields.join(', ')} WHERE id = ?`).run(...values);

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    const listings = db.prepare('SELECT * FROM platform_listings WHERE product_id = ?').all(req.params.id);
    product.listings = listings;

    logger.info(`Product updated: ID ${req.params.id}`);
    res.json(product);
  } catch (err) {
    logger.error('Failed to update product', err.message);
    res.status(500).json({ error: 'Failed to update product' });
  }
});

// DELETE /products/:id — remove product + delist from all platforms
router.delete('/:id', validateId, async (req, res) => {
  try {
    const db = getDb();
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);

    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    // Get active listings and delist from each platform first
    const activeListings = db.prepare(
      "SELECT * FROM platform_listings WHERE product_id = ? AND status = 'active'"
    ).all(req.params.id);

    // Delist from all platforms (failures get queued for retry)
    await Promise.allSettled(
      activeListings
        .filter(l => l.platform_listing_id)
        .map(l => tryDelistFromPlatform(db, l.platform, l.platform_listing_id, req.params.id, logger))
    );

    // CASCADE delete removes platform_listings automatically
    db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);

    logger.info(`Product deleted: ${product.sku} (ID: ${req.params.id}), ${activeListings.length} listings removed`);
    res.json({ message: 'Product deleted', delistedCount: activeListings.length });
  } catch (err) {
    logger.error('Failed to delete product', err.message);
    res.status(500).json({ error: 'Failed to delete product' });
  }
});

module.exports = router;
