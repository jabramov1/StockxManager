const axios = require('axios');
const { BaseAdapter } = require('./BaseAdapter');
const { throttle } = require('../utils/rateLimiter');
const tokenManager = require('../services/tokenManager');

class EbayAdapter extends BaseAdapter {
  constructor() {
    super('ebay');
    const sandbox = process.env.EBAY_SANDBOX === 'true';
    this.baseUrl = sandbox
      ? 'https://api.sandbox.ebay.com'
      : 'https://api.ebay.com';
    this.marketplaceId = 'EBAY_US';
    this.sneakerCategoryId = '15709';
  }

  // Make an authenticated, rate-limited request to eBay
  async request(method, path, data, extraHeaders = {}) {
    return throttle('ebay', async () => {
      const token = await tokenManager.getValidToken('ebay');

      try {
        const response = await axios({
          method,
          url: `${this.baseUrl}${path}`,
          data,
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
            ...extraHeaders,
          },
        });
        // 204 No Content — return empty object
        return response.data || {};
      } catch (err) {
        const body = err.response?.data;
        const msg = body?.errors?.[0]?.message || body?.error_description || body?.message || err.message;
        const status = err.response?.status;
        throw new Error(`eBay API error ${status}: ${msg}`);
      }
    });
  }

  // GET seller's fulfillment, payment, and return policy IDs
  // These are required when creating an offer
  async fetchPolicies() {
    this.logger.info('Fetching eBay seller policies');
    const [fulfillment, payment, returnPolicy] = await Promise.all([
      this.request('GET', `/sell/account/v1/fulfillment_policy?marketplace_id=${this.marketplaceId}`),
      this.request('GET', `/sell/account/v1/payment_policy?marketplace_id=${this.marketplaceId}`),
      this.request('GET', `/sell/account/v1/return_policy?marketplace_id=${this.marketplaceId}`),
    ]);

    return {
      fulfillmentPolicyId: fulfillment.fulfillmentPolicies?.[0]?.fulfillmentPolicyId || null,
      paymentPolicyId: payment.paymentPolicies?.[0]?.paymentPolicyId || null,
      returnPolicyId: returnPolicy.returnPolicies?.[0]?.returnPolicyId || null,
    };
  }

  // GET or create the merchant location key stored in extra_data
  async setupLocation() {
    const creds = tokenManager.getCredentials('ebay');
    const existingKey = creds?.extra_data?.locationKey;
    if (existingKey) return existingKey;

    const locationKey = `sneaker-manager-warehouse`;
    this.logger.info(`Creating eBay merchant location: ${locationKey}`);

    try {
      await this.request('POST', `/sell/inventory/v1/location/${locationKey}`, {
        location: {
          address: {
            addressLine1: '1 Main Street',
            city: 'Los Angeles',
            stateOrProvince: 'CA',
            postalCode: '90001',
            country: 'US',
          },
        },
        name: 'Sneaker Manager Warehouse',
        locationTypes: ['WAREHOUSE'],
      }, { 'Content-Language': 'en-US' });
    } catch (err) {
      // 409 = already exists — that's fine
      if (!err.message.includes('409')) throw err;
    }

    return locationKey;
  }

  // PUT /sell/inventory/v1/inventory_item/{sku} — create/update inventory item
  async createInventoryItem(sku, product, quantity = 1) {
    this.logger.info(`Creating eBay inventory item: ${sku} qty=${quantity}`);

    const aspects = {};
    if (product.brand) aspects['Brand'] = [product.brand];
    if (product.size) aspects['US Shoe Size'] = [String(product.size)];
    if (product.colorway) aspects['Color'] = [product.colorway];

    const body = {
      condition: this._mapCondition(product.condition),
      product: {
        title: `${product.name} Size ${product.size}`,
        description: product.notes || `${product.name} Size ${product.size} ${product.condition === 'new_no_defects' ? '- Brand New' : ''}`,
        aspects,
        imageUrls: product.image_url ? [product.image_url] : [],
      },
      availability: {
        shipToLocationAvailability: { quantity },
      },
    };

    // PUT returns 204 — no body
    await this.request('PUT', `/sell/inventory/v1/inventory_item/${encodeURIComponent(sku)}`, body, {
      'Content-Language': 'en-US',
    });
  }

  // POST /sell/inventory/v1/offer — create offer (listing details)
  // Returns offerId
  async createOffer(sku, price, policies, locationKey, quantity = 1) {
    this.logger.info(`Creating eBay offer for SKU: ${sku}, price: $${price}, qty=${quantity}`);

    const body = {
      sku,
      marketplaceId: this.marketplaceId,
      format: 'FIXED_PRICE',
      availableQuantity: quantity,
      categoryId: this.sneakerCategoryId,
      pricingSummary: {
        price: {
          value: price.toFixed(2),
          currency: 'USD',
        },
      },
      merchantLocationKey: locationKey,
      listingPolicies: {
        fulfillmentPolicyId: policies.fulfillmentPolicyId,
        paymentPolicyId: policies.paymentPolicyId,
        returnPolicyId: policies.returnPolicyId,
      },
    };

    const data = await this.request('POST', '/sell/inventory/v1/offer', body);
    return data.offerId;
  }

  // POST /sell/inventory/v1/offer/{offerId}/publish — makes listing live
  // Returns listingId (public eBay item ID)
  async publishOffer(offerId) {
    this.logger.info(`Publishing eBay offer: ${offerId}`);
    const data = await this.request('POST', `/sell/inventory/v1/offer/${offerId}/publish`);
    return data.listingId;
  }

  // Full 3-step listing flow: inventoryItem → offer → publish
  // Returns { offerId, listingId } — store both in DB
  async listProduct(product, price, quantity = 1) {
    const sku = `sneaker-${product.id || product.sku}`;

    const [policies, locationKey] = await Promise.all([
      this.fetchPolicies(),
      this.setupLocation(),
    ]);

    if (!policies.fulfillmentPolicyId || !policies.paymentPolicyId || !policies.returnPolicyId) {
      throw new Error('eBay: Missing seller policies. Please set up fulfillment, payment, and return policies in your eBay account first.');
    }

    await this.createInventoryItem(sku, product, quantity);
    const offerId = await this.createOffer(sku, price, policies, locationKey, quantity);
    const listingId = await this.publishOffer(offerId);

    this.logger.info(`eBay listing live: offerId=${offerId}, listingId=${listingId}`);
    return { offerId, listingId };
  }

  // BaseAdapter.createListing override — wraps listProduct for sync engine compatibility
  async createListing(variantId, amount) {
    throw new Error('eBay: use listProduct(product, price) instead — eBay needs full product data');
  }

  // PUT /sell/inventory/v1/offer/{offerId} — update price, then republish
  async updateListing(offerId, price) {
    this.logger.info(`Updating eBay offer ${offerId} to $${price}`);

    // Fetch current offer to preserve all fields
    const current = await this.request('GET', `/sell/inventory/v1/offer/${offerId}`);

    const body = {
      ...current,
      pricingSummary: {
        price: {
          value: price.toFixed(2),
          currency: 'USD',
        },
      },
    };

    // Remove read-only fields that eBay rejects on PUT
    delete body.offerId;
    delete body.status;
    delete body.listing;

    await this.request('PUT', `/sell/inventory/v1/offer/${offerId}`, body);
    await this.publishOffer(offerId);

    return { offerId, newPrice: price };
  }

  // DELETE /sell/inventory/v1/offer/{offerId} — delist
  async deleteListing(offerId) {
    this.logger.info(`Deleting eBay offer: ${offerId}`);
    await this.request('DELETE', `/sell/inventory/v1/offer/${offerId}`);
    return true;
  }

  // GET /sell/inventory/v1/offer?status=PUBLISHED — all active listings
  async getActiveListings() {
    const data = await this.request('GET', `/sell/inventory/v1/offer?marketplace_id=${this.marketplaceId}&status=PUBLISHED&limit=200`);
    return data.offers || [];
  }

  // GET /sell/fulfillment/v1/order — detect sales since timestamp
  async getSoldOrders(since) {
    const sinceEncoded = encodeURIComponent(since);
    // eBay filter format: lastmodifieddate:[{from}..{to}]
    const now = encodeURIComponent(new Date().toISOString());
    const filter = `lastmodifieddate:[${sinceEncoded}..${now}],orderfulfillmentstatus:{IN_PROGRESS|FULFILLED}`;

    const data = await this.request('GET', `/sell/fulfillment/v1/order?filter=${filter}&limit=200`);
    const orders = data.orders || [];

    // Normalize to our expected shape
    // Match legacyItemId in lineItems to platform_listings.platform_item_id
    return orders.flatMap(o =>
      (o.lineItems || []).map(li => ({
        listingId: li.legacyItemId,   // matches platform_item_id in DB
        orderId: o.orderId,
        amount: parseFloat(o.pricingSummary?.total?.value || 0),
        soldAt: o.creationDate,
      }))
    );
  }

  // POST /sell/inventory/v1/bulk_update_price_quantity — batch reprice
  async bulkUpdatePrices(items) {
    // items: [{ sku, offerId, price }]
    this.logger.info(`Bulk updating ${items.length} eBay listings`);

    const body = {
      requests: items.map(i => ({
        sku: i.sku,
        shipToLocationAvailability: { quantity: 1 },
        offers: [{
          offerId: i.offerId,
          price: { value: i.price.toFixed(2), currency: 'USD' },
        }],
      })),
    };

    const data = await this.request('POST', '/sell/inventory/v1/bulk_update_price_quantity', body);
    return data.responses || [];
  }

  // eBay doesn't have a direct "lowest ask" endpoint like StockX
  // We use the Browse API to search for completed sold listings
  async getLowestAsk(sku, size) {
    try {
      // Search active listings by keyword — get lowest BuyItNow price
      const query = encodeURIComponent(`${sku} size ${size}`);
      const data = await this.request(
        'GET',
        `/buy/browse/v1/item_summary/search?q=${query}&category_ids=${this.sneakerCategoryId}&filter=conditionIds:{1000}&limit=10`
      );

      const items = data.itemSummaries || [];
      if (!items.length) return { lowestAsk: null };

      // Find the lowest price among current listings
      const prices = items
        .map(i => parseFloat(i.price?.value))
        .filter(p => !isNaN(p) && p > 0);

      if (!prices.length) return { lowestAsk: null };

      return { lowestAsk: Math.min(...prices) };
    } catch (err) {
      this.logger.warn(`getLowestAsk failed for eBay: ${err.message}`);
      return { lowestAsk: null };
    }
  }

  // Test connection with a lightweight call
  async testConnection() {
    try {
      await this.request('GET', `/sell/inventory/v1/offer?marketplace_id=${this.marketplaceId}&limit=1`);
      return { success: true, message: 'eBay connected' };
    } catch (err) {
      return { success: false, message: err.message };
    }
  }

  // Map our condition strings to eBay condition codes
  _mapCondition(condition) {
    const map = {
      'new_no_defects': 'NEW',
      'new_with_defects': 'LIKE_NEW',
      'used_good': 'GOOD_REFURBISHED',
      'used_fair': 'ACCEPTABLE_REFURBISHED',
    };
    return map[condition] || 'NEW';
  }
}

module.exports = EbayAdapter;
