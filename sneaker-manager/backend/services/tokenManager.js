const axios = require('axios');
const { getDb } = require('../database');
const { encrypt, decrypt } = require('../utils/encryption');
const { createLogger } = require('../utils/logger');

const logger = createLogger('TokenManager');

function getCredentials(platform) {
  const db = getDb();
  const row = db.prepare('SELECT * FROM platform_credentials WHERE platform = ?').get(platform);
  if (!row) return null;

  return {
    ...row,
    access_token: row.access_token ? decrypt(row.access_token) : null,
    refresh_token: row.refresh_token ? decrypt(row.refresh_token) : null,
    extra_data: row.extra_data ? JSON.parse(decrypt(row.extra_data)) : null,
  };
}

function saveCredentials(platform, { accessToken, refreshToken, expiresAt, extraData, connected }) {
  const db = getDb();
  db.prepare(`
    INSERT INTO platform_credentials (platform, access_token, refresh_token, token_expires_at, extra_data, connected, last_checked_at)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(platform) DO UPDATE SET
      access_token = excluded.access_token,
      refresh_token = excluded.refresh_token,
      token_expires_at = excluded.token_expires_at,
      extra_data = COALESCE(excluded.extra_data, platform_credentials.extra_data),
      connected = excluded.connected,
      last_checked_at = datetime('now')
  `).run(
    platform,
    accessToken ? encrypt(accessToken) : null,
    refreshToken ? encrypt(refreshToken) : null,
    expiresAt || null,
    extraData ? encrypt(JSON.stringify(extraData)) : null,
    connected ? 1 : 0
  );
}

async function getValidToken(platform) {
  const creds = getCredentials(platform);
  if (!creds || !creds.connected) {
    throw new Error(`${platform} is not connected`);
  }

  // Check if token is expired or about to expire (within 5 minutes)
  if (creds.token_expires_at) {
    const expiresAt = new Date(creds.token_expires_at);
    const buffer = 5 * 60 * 1000; // 5 minutes
    if (Date.now() > expiresAt.getTime() - buffer) {
      logger.info(`Refreshing ${platform} token (expires at ${creds.token_expires_at})`);
      return await refreshToken(platform, creds);
    }
  }

  return creds.access_token;
}

async function refreshToken(platform, creds) {
  if (platform === 'stockx') {
    return await refreshStockXToken(creds);
  } else if (platform === 'ebay') {
    return await refreshEbayToken(creds);
  }
  throw new Error(`Token refresh not supported for ${platform}`);
}

async function refreshStockXToken(creds) {
  const response = await axios.post('https://accounts.stockx.com/oauth/token',
    new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: process.env.STOCKX_CLIENT_ID,
      client_secret: process.env.STOCKX_CLIENT_SECRET,
      refresh_token: creds.refresh_token,
    }),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
  );

  const { access_token, refresh_token, expires_in } = response.data;
  const expiresAt = new Date(Date.now() + (expires_in || 43200) * 1000).toISOString();

  saveCredentials('stockx', {
    accessToken: access_token,
    refreshToken: refresh_token || creds.refresh_token,
    expiresAt,
    connected: true,
  });

  logger.info('StockX token refreshed');
  return access_token;
}

async function refreshEbayToken(creds) {
  const clientId = process.env.EBAY_APP_ID;
  const certId = process.env.EBAY_CERT_ID;
  const sandbox = process.env.EBAY_SANDBOX === 'true';
  const baseUrl = sandbox ? 'https://api.sandbox.ebay.com' : 'https://api.ebay.com';

  const auth = Buffer.from(`${clientId}:${certId}`).toString('base64');

  const response = await axios.post(`${baseUrl}/identity/v1/oauth2/token`,
    new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: creds.refresh_token,
      scope: 'https://api.ebay.com/oauth/api_scope/sell.inventory https://api.ebay.com/oauth/api_scope/sell.fulfillment',
    }),
    {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${auth}`,
      },
    }
  );

  const { access_token, expires_in } = response.data;
  const expiresAt = new Date(Date.now() + (expires_in || 7200) * 1000).toISOString();

  saveCredentials('ebay', {
    accessToken: access_token,
    refreshToken: creds.refresh_token, // eBay doesn't rotate refresh tokens
    expiresAt,
    connected: true,
  });

  logger.info('eBay token refreshed');
  return access_token;
}

async function exchangeStockXCode(code) {
  const response = await axios.post('https://accounts.stockx.com/oauth/token',
    new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: process.env.STOCKX_CLIENT_ID,
      client_secret: process.env.STOCKX_CLIENT_SECRET,
      code,
      redirect_uri: process.env.STOCKX_REDIRECT_URI,
    }),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
  );

  const { access_token, refresh_token, expires_in } = response.data;
  const expiresAt = new Date(Date.now() + (expires_in || 43200) * 1000).toISOString();

  saveCredentials('stockx', {
    accessToken: access_token,
    refreshToken: refresh_token,
    expiresAt,
    extraData: { api_key: process.env.STOCKX_API_KEY },
    connected: true,
  });

  logger.info('StockX connected via OAuth');
}

async function exchangeEbayCode(code) {
  const clientId = process.env.EBAY_APP_ID;
  const certId = process.env.EBAY_CERT_ID;
  const ruName = process.env.EBAY_RUNAME;
  const sandbox = process.env.EBAY_SANDBOX === 'true';
  const baseUrl = sandbox ? 'https://api.sandbox.ebay.com' : 'https://api.ebay.com';

  const auth = Buffer.from(`${clientId}:${certId}`).toString('base64');

  const response = await axios.post(`${baseUrl}/identity/v1/oauth2/token`,
    new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: ruName,
    }),
    {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${auth}`,
      },
    }
  );

  const { access_token, refresh_token, expires_in } = response.data;
  const expiresAt = new Date(Date.now() + (expires_in || 7200) * 1000).toISOString();

  saveCredentials('ebay', {
    accessToken: access_token,
    refreshToken: refresh_token,
    expiresAt,
    connected: true,
  });

  logger.info('eBay connected via OAuth');
}

module.exports = {
  getCredentials,
  saveCredentials,
  getValidToken,
  exchangeStockXCode,
  exchangeEbayCode,
};
