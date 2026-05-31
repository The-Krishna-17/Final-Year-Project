'use strict';

const { validationResult } = require('express-validator');
const { ApiError } = require('../utils/apiHelpers');
const logger = require('../utils/logger');

// ── express-validator error formatter ─────────────────────────────────────
const validate = (req, _res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const details = errors.array().map((e) => ({ field: e.path, message: e.msg }));
    throw ApiError.badRequest('Validation failed', details);
  }
  next();
};

// ── 404 handler (attach after all routes) ─────────────────────────────────
const notFound = (req, _res, next) => {
  next(ApiError.notFound(`Route ${req.method} ${req.originalUrl}`));
};

// ── Global error handler ───────────────────────────────────────────────────
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, _next) => {
  // Known API errors
  if (err instanceof ApiError || err.statusCode) {
    const statusCode = err.statusCode || 500;
    if (statusCode >= 500) {
      logger.error(`[${req.method}] ${req.originalUrl} — ${err.message}`, { stack: err.stack });
    } else {
      logger.warn(`[${req.method}] ${req.originalUrl} — ${err.message}`);
    }
    return res.status(statusCode).json({
      success: false,
      message: err.message,
      code: err.code || 'ERROR',
      ...(err.details && { details: err.details }),
    });
  }

  // Mongoose validation errors
  if (err.name === 'ValidationError') {
    const details = Object.values(err.errors).map((e) => ({
      field: e.path,
      message: e.message,
    }));
    return res.status(422).json({
      success: false,
      message: 'Data validation failed',
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  // Mongoose duplicate key
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    return res.status(409).json({
      success: false,
      message: `${field} already exists`,
      code: 'CONFLICT',
    });
  }

  // JWT errors (shouldn't reach here but defensive)
  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    return res.status(401).json({ success: false, message: 'Invalid token', code: 'UNAUTHORIZED' });
  }

  // Unknown errors
  logger.error(`Unhandled error: ${err.message}`, { stack: err.stack });
  return res.status(500).json({
    success: false,
    message: process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message,
    code: 'INTERNAL_ERROR',
  });
};

module.exports = { validate, notFound, errorHandler };
