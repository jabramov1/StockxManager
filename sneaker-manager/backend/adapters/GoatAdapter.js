const { BaseAdapter } = require('./BaseAdapter');

class GoatAdapter extends BaseAdapter {
  constructor() {
    super('goat');
  }

  async authenticate() {
    this.logger.warn('GOAT adapter called but not implemented');
    return { success: false, platform: 'goat', message: 'GOAT integration not yet implemented' };
  }

  async createListing() {
    this.logger.warn('GOAT createListing called but not implemented');
    return { success: false, platform: 'goat', message: 'Not implemented' };
  }

  async updateListing() {
    this.logger.warn('GOAT updateListing called but not implemented');
    return { success: false, platform: 'goat', message: 'Not implemented' };
  }

  async deleteListing() {
    this.logger.warn('GOAT deleteListing called but not implemented');
    return { success: false, platform: 'goat', message: 'Not implemented' };
  }

  async getActiveListings() {
    this.logger.warn('GOAT getActiveListings called but not implemented');
    return [];
  }

  async getSoldOrders() {
    this.logger.warn('GOAT getSoldOrders called but not implemented');
    return [];
  }

  async getLowestAsk() {
    this.logger.warn('GOAT getLowestAsk called but not implemented');
    return null;
  }

  async testConnection() {
    return { success: false, message: 'GOAT integration coming soon' };
  }
}

module.exports = GoatAdapter;
