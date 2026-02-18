const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../auth');
const { validate, validateId, repriceApplySchema, repriceAutoSchema } = require('../utils/validation');
const { createLogger } = require('../utils/logger');
const { getMarketData, applyReprice, autoReprice } = require('../services/repriceService');

const logger = createLogger('Reprice');

router.use(authMiddleware);

// GET /reprice/market-price?sku=DD1391-100&size=10.5 — fetch lowest ask by SKU+size (no product needed)
router.get('/market-price', async (req, res) => {
  try {
    const { sku, size } = req.query;
    if (!sku || !size) {
      return res.status(400).json({ error: 'sku and size are required' });
    }
    const StockXAdapter = require('../adapters/StockXAdapter');
    const adapter = new StockXAdapter();
    const result = await adapter.getLowestAsk(sku, size);
    if (result.error) {
      return res.status(503).json({ error: result.error });
    }
    res.json({ sku, size, lowestAsk: result.lowestAsk });
  } catch (err) {
    logger.error('Failed to get market price', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /reprice/market-data/:id — fetch lowest ask on each connected platform
router.get('/market-data/:id', validateId, async (req, res) => {
  try {
    const data = await getMarketData(req.params.id);
    res.json({ productId: req.params.id, marketData: data });
  } catch (err) {
    logger.error('Failed to get market data', err.message);
    const status = err.message === 'Product not found' ? 404 : 500;
    res.status(status).json({ error: err.message });
  }
});

// POST /reprice/apply — apply a new price to one or more platforms
// Body: { productId, prices: { stockx: 250, ebay: 245 } }
router.post('/apply', validate(repriceApplySchema), async (req, res) => {
  try {
    const { productId, prices } = req.validated;
    const results = await applyReprice(productId, prices);
    res.json({ productId, results });
  } catch (err) {
    logger.error('Failed to apply reprice', err.message);
    const status = err.message === 'Product not found' ? 404 : 500;
    res.status(status).json({ error: err.message });
  }
});

// POST /reprice/auto — set price to $X below lowest ask on all platforms
// Body: { productId, belowLowestAskBy }
router.post('/auto', validate(repriceAutoSchema), async (req, res) => {
  try {
    const { productId, belowLowestAskBy } = req.validated;
    const results = await autoReprice(productId, belowLowestAskBy);
    res.json({ productId, results });
  } catch (err) {
    logger.error('Failed to auto-reprice', err.message);
    const status = err.message === 'Product not found' ? 404 : 500;
    res.status(status).json({ error: err.message });
  }
});

module.exports = router;
