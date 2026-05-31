'use strict';

const { createLogger, format, transports } = require('winston');
const { combine, timestamp, colorize, printf, errors, json } = format;

const isProd = process.env.NODE_ENV === 'production';

// ── Dev format: human-readable coloured output ─────────────────────────────
const devFormat = combine(
  colorize({ all: true }),
  timestamp({ format: 'HH:mm:ss' }),
  errors({ stack: true }),
  printf(({ level, message, timestamp: ts, stack, ...meta }) => {
    const extras = Object.keys(meta).length ? `\n  ${JSON.stringify(meta, null, 2)}` : '';
    return `${ts} [${level}] ${stack || message}${extras}`;
  }),
);

// ── Prod format: structured JSON for log aggregation ──────────────────────
const prodFormat = combine(
  timestamp(),
  errors({ stack: true }),
  json(),
);

const logger = createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: isProd ? prodFormat : devFormat,
  transports: [new transports.Console()],
  exitOnError: false,
});

// Morgan-compatible stream for HTTP request logging
logger.stream = {
  write: (message) => logger.http(message.trim()),
};

module.exports = logger;
