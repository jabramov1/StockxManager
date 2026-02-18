const axios = require('axios');
const { BaseAdapter } = require('./BaseAdapter');
const { throttle } = require('../utils/rateLimiter');
const tokenManager = require('../services/tokenManager');

class StockXAdapter extends BaseAdapter {
  constructor() {
    super('stockx');
    this.baseUrl = 'https://api.stockx.com/v2';
  }

  // Make an authenticated, rate-limited request to StockX
  async request(method, path, data) {
    return throttle('stockx', async () => {
      const token = await tokenManager.getValidToken('stockx');
      const creds = tokenManager.getCredentials('stockx');
      const apiKey = creds?.extra_data?.api_key || process.env.STOCKX_API_KEY;

      try {
        const response = await axios({
          method,
          url: `${this.baseUrl}${path}`,
          data,
          headers: {
            'Authorization': `Bearer ${token}`,
            'x-api-key': apiKey,
            'Content-Type': 'application/json',
          },
        });
        return response.data;
      } catch (err) {
        const msg = err.response?.data?.message || err.response?.data?.error || err.message;
        const status = err.response?.status;
        throw new Error(`StockX API error ${status}: ${msg}`);
      }
    });
  }

  // GET /v2/catalog/search — find a product by SKU or name
  async searchProduct(query) {
    this.logger.info(`Searching StockX catalog: ${query}`);
    const data = await this.request('GET', `/catalog/search?query=${encodeURIComponent(query)}&pageNumber=1&pageSize=10`);
    return data.products || [];
  }

  // GET /v2/catalog/products/{productId}/variants — get size variants
  async getVariants(productId) {
    this.logger.info(`Getting variants for productId: ${productId}`);
    const data = await this.request('GET', `/catalog/products/${productId}/variants`);
    return data.variants || [];
  }

  // Find the variantId for a specific size from search results
  // Returns null if not found
  async findVariantId(sku, size) {
    // Step 1: Search catalog by SKU
    const products = await this.searchProduct(sku);
    if (!products.length) {
      throw new Error(`StockX: No product found for SKU "${sku}"`);
    }

    // Best match: styleId matches our SKU exactly
    const product = products.find(p =>
      p.styleId?.toLowerCase() === sku.toLowerCase()
    ) || products[0];

    this.logger.info(`Found StockX product: ${product.title} (${product.productId})`);

    // Step 2: Get variants (each variant = one size)
    const variants = await this.getVariants(product.productId);

    // Step 3: Match size — StockX sizes are in sizeOptions like "10.5" or "10 1/2"
    const normalizedTarget = String(size).toLowerCase().replace(' ', '');
    const match = variants.find(v => {
      const vSize = String(v.sizeOptions?.us || v.size || '').toLowerCase().replace(' ', '');
      return vSize === normalizedTarget;
    });

    if (!match) {
      const available = variants.map(v => v.sizeOptions?.us || v.size).join(', ');
      throw new Error(`StockX: Size ${size} not found. Available: ${available}`);
    }

    this.logger.info(`Found variant: ${match.variantId} for size ${size}`);
    return { variantId: match.variantId, productId: product.productId };
  }

  // POST /v2/selling/listings — create a single listing
  async createListing(variantId, amount) {
    this.logger.info(`Creating StockX listing: variantId=${variantId}, amount=$${amount}`);

    // StockX amount must be an integer (no cents)
    const intAmount = Math.round(amount);

    // Default expiry: 1 year from now
    const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

    const data = await this.request('POST', '/selling/listings', {
      amount: intAmount,
      variantId,
      currencyCode: 'USD',
      expiresAt,
    });

    return data.listing; // { listingId, amount, status }
  }

  // PATCH /v2/selling/listings/{listingId} — update price
  async updateListing(listingId, amount) {
    this.logger.info(`Updating StockX listing ${listingId} to $${amount}`);
    const intAmount = Math.round(amount);

    const data = await this.request('PATCH', `/selling/listings/${listingId}`, {
      amount: intAmount,
      currencyCode: 'USD',
    });

    return data.listing;
  }

  // DELETE /v2/selling/listings/{listingId} — delist
  async deleteListing(listingId) {
    this.logger.info(`Deleting StockX listing: ${listingId}`);
    // Returns 204 No Content on success
    await this.request('DELETE', `/selling/listings/${listingId}`);
    return true;
  }

  // GET /v2/selling/listings?status=ACTIVE — get all active listings
  async getActiveListings() {
    const data = await this.request('GET', '/selling/listings?status=ACTIVE&pageSize=100');
    return data.listings || [];
  }

  // GET /v2/selling/orders?status=SOLD — detect sales since a timestamp
  async getSoldOrders(since) {
    const sinceEncoded = encodeURIComponent(since);
    const data = await this.request('GET', `/selling/orders?status=SOLD&updatedAfter=${sinceEncoded}`);
    const orders = data.orders || [];

    // Normalize to our expected shape
    return orders.map(o => ({
      listingId: o.listingId,
      orderId: o.orderId,
      amount: parseFloat(o.amount),
      soldAt: o.createdAt,
    }));
  }

  // GET market data for repricing — lowest ask for this product+size
  async getLowestAsk(sku, size) {
    try {
      const products = await this.searchProduct(sku);
      if (!products.length) return { lowestAsk: null };

      const product = products.find(p =>
        p.styleId?.toLowerCase() === sku.toLowerCase()
      ) || products[0];

      // Try the market-data endpoint first
      try {
        const data = await this.request('GET', `/catalog/products/${product.productId}/market-data`);
        // Find the variant matching our size in market data
        const variants = data.variants || [];
        const normalizedTarget = String(size).toLowerCase().replace(' ', '');
        const v = variants.find(v => {
          const vSize = String(v.sizeOptions?.us || v.size || '').toLowerCase().replace(' ', '');
          return vSize === normalizedTarget;
        });
        if (v?.marketData?.lowestAsk) {
          return { lowestAsk: parseFloat(v.marketData.lowestAsk) };
        }
      } catch (e) {
        this.logger.warn('Market-data endpoint failed, falling back to catalog search');
      }

      // Fallback: use market data embedded in catalog search result
      if (product.market?.bids?.lowestAsk) {
        return { lowestAsk: parseFloat(product.market.bids.lowestAsk) };
      }

      return { lowestAsk: null };
    } catch (err) {
      this.logger.warn(`getLowestAsk failed: ${err.message}`);
      return { lowestAsk: null, error: err.message };
    }
  }

  // POST /v2/selling/batch/create-listing — batch create
  async batchCreateListings(items) {
    // items: [{ variantId, amount }]
    this.logger.info(`Batch creating ${items.length} StockX listings`);
    const data = await this.request('POST', '/selling/batch/create-listing', {
      listings: items.map(i => ({
        amount: Math.round(i.amount),
        variantId: i.variantId,
        currencyCode: 'USD',
        expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
      })),
    });
    return data.batchId;
  }

  // POST /v2/selling/batch/update-listing — batch update prices
  async batchUpdateListings(items) {
    // items: [{ listingId, amount }]
    this.logger.info(`Batch updating ${items.length} StockX listings`);
    const data = await this.request('POST', '/selling/batch/update-listing', {
      listings: items.map(i => ({
        listingId: i.listingId,
        amount: Math.round(i.amount),
        currencyCode: 'USD',
      })),
    });
    return data.batchId;
  }

  // Poll batch until COMPLETED or FAILED — exponential backoff
  async pollBatchStatus(type, batchId) {
    const path = `/selling/batch/${type}-listing/${batchId}`;
    const delays = [2000, 4000, 8000, 16000, 30000, 30000, 30000];

    for (const delay of delays) {
      await new Promise(r => setTimeout(r, delay));
      const data = await this.request('GET', path);
      const status = data.batchStatus || data.status;

      this.logger.info(`Batch ${batchId} status: ${status}`);

      if (status === 'COMPLETED') return data;
      if (status === 'FAILED') throw new Error(`StockX batch ${batchId} failed`);
    }

    throw new Error(`StockX batch ${batchId} timed out`);
  }

  // Test connection with a lightweight call
  async testConnection() {
    try {
      await this.request('GET', '/selling/listings?status=ACTIVE&pageSize=1');
      return { success: true, message: 'StockX connected' };
    } catch (err) {
      return { success: false, message: err.message };
    }
  }
}

module.exports = StockXAdapter;
