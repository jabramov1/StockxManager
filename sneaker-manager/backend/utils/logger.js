const LOG_LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };
const currentLevel = LOG_LEVELS[process.env.LOG_LEVEL] ?? LOG_LEVELS.info;

function formatMessage(level, context, message, data) {
  const timestamp = new Date().toISOString();
  const prefix = `[${timestamp}] [${level.toUpperCase()}]${context ? ` [${context}]` : ''}`;
  return { prefix, message, data };
}

function log(level, context, message, data) {
  if (LOG_LEVELS[level] > currentLevel) return;
  const { prefix } = formatMessage(level, context, message, data);
  const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
  if (data !== undefined) {
    fn(`${prefix} ${message}`, data);
  } else {
    fn(`${prefix} ${message}`);
  }
}

function createLogger(context) {
  return {
    error: (msg, data) => log('error', context, msg, data),
    warn: (msg, data) => log('warn', context, msg, data),
    info: (msg, data) => log('info', context, msg, data),
    debug: (msg, data) => log('debug', context, msg, data),
  };
}

module.exports = { createLogger };
