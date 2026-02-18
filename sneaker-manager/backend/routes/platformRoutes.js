const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../auth');
const { getDb } = require('../database');
const { createLogger } = require('../utils/logger');

const logger = createLogger('Platforms');

router.use(authMiddleware);

// GET /platforms — health/connection status for all platforms
router.get('/', (req, res) => {
  const db = getDb();
  const credentials = db.prepare(
    'SELECT platform, connected, last_checked_at FROM platform_credentials'
  ).all();

  const platforms = {};
  for (const cred of credentials) {
    platforms[cred.platform] = {
      connected: cred.connected === 1,
      lastChecked: cred.last_checked_at,
    };
  }

  for (const platform of ['stockx', 'ebay', 'goat']) {
    if (!platforms[platform]) {
      platforms[platform] = { connected: false, lastChecked: null };
    }
  }

  // Add listing counts per platform
  const counts = db.prepare(`
    SELECT platform, status, COUNT(*) as count
    FROM platform_listings
    GROUP BY platform, status
  `).all();

  for (const row of counts) {
    if (platforms[row.platform]) {
      if (!platforms[row.platform].listings) platforms[row.platform].listings = {};
      platforms[row.platform].listings[row.status] = row.count;
    }
  }

  res.json(platforms);
});

// POST /platforms/:platform/test — test connection with a real API call
router.post('/:platform/test', async (req, res) => {
  const { platform } = req.params;

  if (!['stockx', 'ebay', 'goat'].includes(platform)) {
    return res.status(400).json({ error: 'Invalid platform' });
  }

  const db = getDb();
  const cred = db.prepare('SELECT connected FROM platform_credentials WHERE platform = ?').get(platform);

  if (!cred || !cred.connected) {
    return res.json({ success: false, message: `${platform} is not connected` });
  }

  // GOAT is stubbed — no real test
  if (platform === 'goat') {
    return res.json({ success: false, message: 'GOAT integration not yet implemented' });
  }

  try {
    let adapter;
    if (platform === 'stockx') {
      adapter = new (require('../adapters/StockXAdapter'))();
    } else if (platform === 'ebay') {
      adapter = new (require('../adapters/EbayAdapter'))();
    }

    const result = await adapter.testConnection();

    // Update last_checked_at on success
    if (result.success) {
      db.prepare("UPDATE platform_credentials SET last_checked_at = datetime('now') WHERE platform = ?").run(platform);
    }

    res.json(result);
  } catch (err) {
    logger.error(`Test connection failed for ${platform}`, err.message);
    res.json({ success: false, message: err.message });
  }
});

// POST /platforms/:platform/disconnect — revoke tokens, mark disconnected
router.post('/:platform/disconnect', (req, res) => {
  const { platform } = req.params;

  if (!['stockx', 'ebay', 'goat'].includes(platform)) {
    return res.status(400).json({ error: 'Invalid platform' });
  }

  const db = getDb();
  db.prepare(`
    UPDATE platform_credentials
    SET access_token = NULL, refresh_token = NULL, connected = 0, extra_data = NULL
    WHERE platform = ?
  `).run(platform);

  logger.info(`${platform} disconnected`);
  res.json({ message: `${platform} disconnected` });
});

module.exports = router;
