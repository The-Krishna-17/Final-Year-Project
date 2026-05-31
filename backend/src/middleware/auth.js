'use strict';

const { verifyAccessToken } = require('../services/tokenService');
const User = require('../models/User');
const { ApiError, asyncHandler } = require('../utils/apiHelpers');

// ── Authenticate: verify JWT, attach req.user ──────────────────────────────
const authenticate = asyncHandler(async (req, _res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    throw ApiError.unauthorized('Authorization header missing or malformed');
  }

  const token = authHeader.slice(7);
  const decoded = verifyAccessToken(token);

  const user = await User.findById(decoded.sub).select('-passwordHash -refreshToken');
  if (!user) throw ApiError.unauthorized('User no longer exists');
  if (!user.isActive) throw ApiError.unauthorized('Account is deactivated');
  if (user.isSuspended) throw ApiError.forbidden('Account is suspended');

  req.user = user;
  next();
});

// ── Authorize: role-based access control ──────────────────────────────────
const authorize = (...roles) =>
  (req, _res, next) => {
    if (!req.user) throw ApiError.unauthorized();
    if (!roles.includes(req.user.role)) {
      throw ApiError.forbidden(`Role '${req.user.role}' cannot access this resource`);
    }
    next();
  };

// ── Self or admin: user can only access their own resource, or admin can access any
const selfOrAdmin = (userIdParam = 'id') =>
  (req, _res, next) => {
    const paramId = req.params[userIdParam];
    if (req.user.role === 'admin' || req.user._id.toString() === paramId) {
      return next();
    }
    throw ApiError.forbidden('You can only access your own resources');
  };

module.exports = { authenticate, authorize, selfOrAdmin };
