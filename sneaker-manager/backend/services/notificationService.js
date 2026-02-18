const { createLogger } = require('../utils/logger');

const logger = createLogger('Notifications');

function notifyCriticalError(platform, productId, action, errorMessage) {
  // For Phase 1, just log. Phase 5 will add dashboard banner persistence.
  logger.error(`CRITICAL: ${action} failed on ${platform} for product ${productId}: ${errorMessage}`);
}

function notifySaleDetected(platform, productId, soldPrice) {
  logger.info(`SALE: Product ${productId} sold on ${platform} for $${soldPrice}`);
}

function notifyDelistSuccess(platform, productId) {
  logger.info(`DELIST: Product ${productId} successfully delisted from ${platform}`);
}

function notifyDelistFailure(platform, productId, errorMessage) {
  logger.error(`DELIST FAILED: Product ${productId} on ${platform}: ${errorMessage}`);
}

module.exports = {
  notifyCriticalError,
  notifySaleDetected,
  notifyDelistSuccess,
  notifyDelistFailure,
};
