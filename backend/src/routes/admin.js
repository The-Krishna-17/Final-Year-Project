'use strict';

const { Router } = require('express');
const { body } = require('express-validator');
const adminController = require('../controllers/adminController');
const reportController = require('../controllers/reportController');
const { authenticate, authorize } = require('../middleware/auth');
const { validate } = require('../middleware/errorHandler');

const router = Router();

// All admin routes: must be authenticated AND have role=admin
router.use(authenticate, authorize('admin'));

// ── Dashboard metrics ─────────────────────────────────────────────────────
router.get('/metrics', adminController.getMetrics);

// ── User management ───────────────────────────────────────────────────────
router.get('/users', adminController.listUsers);
router.patch(
  '/users/:id/suspend',
  [
    body('suspend').optional().isBoolean(),
    body('reason').optional().trim().isLength({ max: 300 }),
  ],
  validate,
  adminController.suspendUser,
);
router.patch(
  '/users/:id/role',
  [body('role').isIn(['user', 'admin']).withMessage('Role must be user or admin')],
  validate,
  adminController.changeRole,
);
router.delete('/users/:id', adminController.deleteUser);

// ── Swap oversight ────────────────────────────────────────────────────────
router.get('/swaps', adminController.listAllSwaps);

// ── Report management ─────────────────────────────────────────────────────
router.get('/reports', reportController.listReports);
router.patch(
  '/reports/:id',
  [
    body('status')
      .optional()
      .isIn(['open', 'under_review', 'resolved', 'dismissed'])
      .withMessage('Invalid status'),
    body('adminNotes').optional().trim().isLength({ max: 1000 }),
  ],
  validate,
  reportController.updateReport,
);

// ── Review moderation ─────────────────────────────────────────────────────
router.patch('/reviews/:id/flag', adminController.flagReview);

module.exports = router;
