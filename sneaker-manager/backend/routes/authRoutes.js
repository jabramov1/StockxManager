const express = require('express');
const bcrypt = require('bcrypt');
const router = express.Router();
const { generateToken, verifyToken, authMiddleware } = require('../auth');
const { getDb, getConfig, setConfig } = require('../database');
const { validate, loginSchema } = require('../utils/validation');
const { createLogger } = require('../utils/logger');

const logger = createLogger('Auth');

// POST /auth/login — single-user local login
router.post('/login', validate(loginSchema), async (req, res) => {
  try {
    const { password } = req.validated;

    // Get or create the password hash on first login
    let storedHash = getConfig('password_hash');
    if (!storedHash) {
      // First time setup — store the password
      const hash = await bcrypt.hash(password, 10);
      setConfig('password_hash', hash);
      storedHash = hash;
      logger.info('Initial password set');
    }

    const valid = await bcrypt.compare(password, storedHash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid password' });
    }

    const token = generateToken({ role: 'admin' });
    res.json({ token });
  } catch (err) {
    logger.error('Login failed', err.message);
    res.status(500).json({ error: 'Login failed' });
  }
});

// POST /auth/refresh — refresh JWT before expiry
router.post('/refresh', authMiddleware, (req, res) => {
  const token = generateToken({ role: req.user.role });
  res.json({ token });
});

// GET /auth/status — connection status for all platforms
router.get('/status', authMiddleware, (req, res) => {
  const db = getDb();
  const credentials = db.prepare('SELECT platform, connected, last_checked_at FROM platform_credentials').all();

  const status = {};
  for (const cred of credentials) {
    status[cred.platform] = {
      connected: cred.connected === 1,
      lastChecked: cred.last_checked_at,
    };
  }

  // Ensure all platforms are represented
  for (const platform of ['stockx', 'ebay', 'goat']) {
    if (!status[platform]) {
      status[platform] = { connected: false, lastChecked: null };
    }
  }

  res.json(status);
});

// GET /auth/stockx/connect — redirect to StockX OAuth
router.get('/stockx/connect', authMiddleware, (req, res) => {
  const clientId = process.env.STOCKX_CLIENT_ID;
  const redirectUri = process.env.STOCKX_REDIRECT_URI;

  if (!clientId) {
    return res.status(500).json({ error: 'StockX client ID not configured' });
  }

  const state = require('crypto').randomBytes(16).toString('hex');
  setConfig('stockx_oauth_state', state);

  const url = `https://accounts.stockx.com/authorize?` +
    `response_type=code&client_id=${clientId}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&scope=offline_access%20openid` +
    `&audience=gateway.stockx.com` +
    `&state=${state}`;

  res.json({ url });
});

// GET /auth/stockx/callback — handle StockX OAuth callback
router.get('/stockx/callback', async (req, res) => {
  try {
    const { code, state } = req.query;
    const expectedState = getConfig('stockx_oauth_state');

    if (!state || state !== expectedState) {
      return res.status(400).send('Invalid OAuth state. Please try connecting again.');
    }

    const tokenManager = require('../services/tokenManager');
    await tokenManager.exchangeStockXCode(code);

    res.send('<html><body><h2>StockX connected successfully!</h2><p>You can close this window.</p></body></html>');
  } catch (err) {
    logger.error('StockX OAuth callback failed', err.message);
    res.status(500).send(`<html><body><h2>Connection failed</h2><p>${err.message}</p></body></html>`);
  }
});

// GET /auth/ebay/connect — redirect to eBay OAuth
router.get('/ebay/connect', authMiddleware, (req, res) => {
  const clientId = process.env.EBAY_APP_ID;
  const ruName = process.env.EBAY_RUNAME;
  const sandbox = process.env.EBAY_SANDBOX === 'true';

  if (!clientId || !ruName) {
    return res.status(500).json({ error: 'eBay credentials not configured' });
  }

  const state = require('crypto').randomBytes(16).toString('hex');
  setConfig('ebay_oauth_state', state);

  const authDomain = sandbox ? 'auth.sandbox.ebay.com' : 'auth.ebay.com';
  const scopes = encodeURIComponent(
    'https://api.ebay.com/oauth/api_scope/sell.inventory ' +
    'https://api.ebay.com/oauth/api_scope/sell.fulfillment'
  );

  const url = `https://${authDomain}/oauth2/authorize?` +
    `client_id=${clientId}` +
    `&redirect_uri=${encodeURIComponent(ruName)}` +
    `&response_type=code` +
    `&scope=${scopes}` +
    `&state=${state}`;

  res.json({ url });
});

// GET /auth/ebay/callback — handle eBay OAuth callback
router.get('/ebay/callback', async (req, res) => {
  try {
    const { code, state } = req.query;
    const expectedState = getConfig('ebay_oauth_state');

    if (!state || state !== expectedState) {
      return res.status(400).send('Invalid OAuth state. Please try connecting again.');
    }

    const tokenManager = require('../services/tokenManager');
    await tokenManager.exchangeEbayCode(code);

    res.send('<html><body><h2>eBay connected successfully!</h2><p>You can close this window.</p></body></html>');
  } catch (err) {
    logger.error('eBay OAuth callback failed', err.message);
    res.status(500).send(`<html><body><h2>Connection failed</h2><p>${err.message}</p></body></html>`);
  }
});

module.exports = router;
