const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../auth');
const { getDb } = require('../database');
const { validateQuery, paginationSchema } = require('../utils/validation');
const { createLogger } = require('../utils/logger');

const logger = createLogger('Sync');

router.use(authMiddleware);

// POST /sync/run — manually trigger a full sync now
router.post('/run', async (req, res) => {
  try {
    const syncEngine = require('../services/syncEngine');
    const isRunning = syncEngine.isRunning();

    if (isRunning) {
      return res.json({ message: 'Sync is already running', status: 'running' });
    }

    // Run sync in background, don't block the response
    syncEngine.runSync().catch(err => {
      logger.error('Manual sync failed', err.message);
    });

    res.json({ message: 'Sync started', status: 'running' });
  } catch (err) {
    logger.error('Failed to start sync', err.message);
    res.status(500).json({ error: 'Failed to start sync' });
  }
});

// GET /sync/logs — paginated sync log entries
router.get('/logs', validateQuery(paginationSchema), (req, res) => {
  try {
    const db = getDb();
    const { page, limit } = req.pagination;
    const offset = (page - 1) * limit;

    const total = db.prepare('SELECT COUNT(*) as count FROM sync_log').get().count;
    const logs = db.prepare(
      'SELECT * FROM sync_log ORDER BY run_at DESC LIMIT ? OFFSET ?'
    ).all(limit, offset);

    res.json({
      data: logs,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    logger.error('Failed to get sync logs', err.message);
    res.status(500).json({ error: 'Failed to get sync logs' });
  }
});

// GET /sync/pending — list all pending retry actions with product info
router.get('/pending', (req, res) => {
  try {
    const db = getDb();
    const rows = db.prepare(`
      SELECT pa.id, pa.action, pa.platform, pa.attempts, pa.max_attempts,
             pa.next_retry_at, pa.created_at, pa.last_error,
             p.name as product_name, p.sku, p.size
      FROM pending_actions pa
      LEFT JOIN products p ON p.id = pa.product_id
      WHERE pa.attempts < pa.max_attempts
      ORDER BY pa.created_at DESC
    `).all();
    res.json({ data: rows });
  } catch (err) {
    logger.error('Failed to get pending actions', err.message);
    res.status(500).json({ error: 'Failed to get pending actions' });
  }
});

// DELETE /sync/pending/:id — remove a single pending action
router.delete('/pending/:id', (req, res) => {
  try {
    const db = getDb();
    const id = parseInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid id' });
    const result = db.prepare('DELETE FROM pending_actions WHERE id = ?').run(id);
    if (result.changes === 0) return res.status(404).json({ error: 'Not found' });
    res.json({ message: 'Removed' });
  } catch (err) {
    logger.error('Failed to delete pending action', err.message);
    res.status(500).json({ error: 'Failed to delete pending action' });
  }
});

// GET /sync/status — current sync state
router.get('/status', (req, res) => {
  const syncEngine = require('../services/syncEngine');
  const db = getDb();

  const lastSync = db.prepare(
    'SELECT run_at FROM sync_log ORDER BY run_at DESC LIMIT 1'
  ).get();

  const pendingRetries = db.prepare(
    'SELECT COUNT(*) as count FROM pending_actions WHERE attempts < max_attempts'
  ).get().count;

  const recentErrors = db.prepare(
    "SELECT COUNT(*) as count FROM sync_log WHERE status = 'error' AND run_at > datetime('now', '-1 hour')"
  ).get().count;

  res.json({
    running: syncEngine.isRunning(),
    lastSync: lastSync ? lastSync.run_at : null,
    pendingRetries,
    recentErrors,
  });
});

module.exports = router;
