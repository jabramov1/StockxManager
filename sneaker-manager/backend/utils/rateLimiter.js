const { createLogger } = require('./logger');
const logger = createLogger('RateLimiter');

// Per-platform request queues to enforce rate limits
const queues = {};
const configs = {
  stockx: { minDelayMs: 1100 }, // 1 req/sec + buffer
  ebay: { minDelayMs: 200 },    // eBay is more lenient
};

function getQueue(platform) {
  if (!queues[platform]) {
    queues[platform] = {
      lastRequestTime: 0,
      pending: Promise.resolve(),
    };
  }
  return queues[platform];
}

async function throttle(platform, fn) {
  const queue = getQueue(platform);
  const config = configs[platform] || { minDelayMs: 200 };

  // Chain onto the existing queue to serialize requests
  queue.pending = queue.pending.then(async () => {
    const now = Date.now();
    const elapsed = now - queue.lastRequestTime;
    const waitTime = Math.max(0, config.minDelayMs - elapsed);

    if (waitTime > 0) {
      logger.debug(`Throttling ${platform} for ${waitTime}ms`);
      await new Promise(resolve => setTimeout(resolve, waitTime));
    }

    queue.lastRequestTime = Date.now();
    return fn();
  });

  return queue.pending;
}

module.exports = { throttle };
