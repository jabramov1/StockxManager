require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { initDatabase, getDb } = require('./database');
const syncEngine = require('./services/syncEngine');
const { createLogger } = require('./utils/logger');

const logger = createLogger('Server');
const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors({ origin: process.env.FRONTEND_URL || 'http://localhost:3000' }));
app.use(express.json());

// Rate limit auth endpoints to prevent brute force
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20,
  message: { error: 'Too many requests, please try again later' },
});
app.use('/auth/login', authLimiter);

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    syncStatus: syncEngine.getStatus(),
    timestamp: new Date().toISOString(),
  });
});

// Routes
app.use('/auth', require('./routes/authRoutes'));
app.use('/products', require('./routes/productRoutes'));
app.use('/platforms', require('./routes/platformRoutes'));
app.use('/sync', require('./routes/syncRoutes'));
app.use('/reprice', require('./routes/repriceRoutes'));

// Initialize database
initDatabase();

// Start sync cron job
syncEngine.startCron();

// Start server
const server = app.listen(PORT, () => {
  logger.info(`Server running on port ${PORT}`);
});

// Graceful shutdown
function gracefulShutdown(signal) {
  logger.info(`${signal} received, shutting down gracefully...`);
  syncEngine.releaseLock();
  syncEngine.stopCron();

  server.close(() => {
    try {
      getDb().close();
    } catch (err) {
      // DB may already be closed
    }
    logger.info('Server shut down');
    process.exit(0);
  });

  // Force exit after 10s if something is hung
  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

module.exports = app;
