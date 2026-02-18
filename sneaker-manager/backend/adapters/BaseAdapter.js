const { createLogger } = require('../utils/logger');

class NotImplementedError extends Error {
  constructor(method, platform) {
    super(`${method}() is not implemented for ${platform}`);
    this.name = 'NotImplementedError';
  }
}

class BaseAdapter {
  constructor(platform) {
    this.platform = platform;
    this.logger = createLogger(`Adapter:${platform}`);
  }

  async authenticate(code) { throw new NotImplementedError('authenticate', this.platform); }
  async refreshTokenIfNeeded() { throw new NotImplementedError('refreshTokenIfNeeded', this.platform); }
  async createListing(data) { throw new NotImplementedError('createListing', this.platform); }
  async updateListing(listingId, amount) { throw new NotImplementedError('updateListing', this.platform); }
  async deleteListing(listingId) { throw new NotImplementedError('deleteListing', this.platform); }
  async getActiveListings() { throw new NotImplementedError('getActiveListings', this.platform); }
  async getSoldOrders(since) { throw new NotImplementedError('getSoldOrders', this.platform); }
  async getLowestAsk(sku, size) { throw new NotImplementedError('getLowestAsk', this.platform); }
  async testConnection() { throw new NotImplementedError('testConnection', this.platform); }
}

module.exports = { BaseAdapter, NotImplementedError };
