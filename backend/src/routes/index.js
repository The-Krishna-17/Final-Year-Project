'use strict';

const { Router } = require('express');
const { body } = require('express-validator');
const matchController = require('../controllers/matchController');
const swapController = require('../controllers/swapController');
const sessionController = require('../controllers/sessionController');
const reviewController = require('../controllers/reviewController');
const notificationController = require('../controllers/notificationController');
const reportController = require('../controllers/reportController');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/errorHandler');

// ── Matches ────────────────────────────────────────────────────────────────
const matchRouter = Router();
matchRouter.use(authenticate);
matchRouter.get('/', matchController.getMatches);
matchRouter.post('/refresh', matchController.refreshMatches);
matchRouter.get('/:id/explain', matchController.explainMatch);
matchRouter.patch('/:id/dismiss', matchController.dismissMatch);

// ── Swap Requests ──────────────────────────────────────────────────────────
const swapRouter = Router();
swapRouter.use(authenticate);
swapRouter.post(
  '/',
  [
    body('receiverId').isMongoId().withMessage('Valid receiver ID required'),
    body('offeredSkillName').trim().notEmpty().isLength({ max: 80 }),
    body('soughtSkillName').trim().notEmpty().isLength({ max: 80 }),
    body('message').optional().trim().isLength({ max: 500 }),
    body('matchResultId').optional().isMongoId(),
  ],
  validate,
  swapController.createSwap,
);
swapRouter.get('/', swapController.listSwaps);
swapRouter.get('/:id', swapController.getSwap);
swapRouter.patch(
  '/:id/status',
  [
    body('status')
      .isIn(['pending', 'accepted', 'declined', 'cancelled', 'completed', 'reviewed'])
      .withMessage('Invalid status'),
    body('reason').optional().isString().trim(),
  ],
  validate,
  swapController.updateSwapStatus,
);
swapRouter.delete('/:id', swapController.deleteSwap);

// ── Sessions ───────────────────────────────────────────────────────────────
const sessionRouter = Router();
sessionRouter.use(authenticate);
sessionRouter.post(
  '/',
  [
    body('swapRequestId').isMongoId().withMessage('Valid swap request ID required'),
    body('scheduledAt').isISO8601().withMessage('Valid ISO 8601 date required'),
    body('durationMinutes').optional().isInt({ min: 15, max: 240 }),
    body('meetingLink').optional().isURL().withMessage('Meeting link must be a valid URL'),
  ],
  validate,
  sessionController.createSession,
);
sessionRouter.get('/', sessionController.listSessions);
sessionRouter.get('/:id', sessionController.getSession);
sessionRouter.patch('/:id', sessionController.updateSession);
sessionRouter.post('/:id/confirm', sessionController.confirmSession);

// ── Reviews ────────────────────────────────────────────────────────────────
const reviewRouter = Router();
reviewRouter.use(authenticate);
reviewRouter.post(
  '/',
  [
    body('sessionId').isMongoId().withMessage('Valid session ID required'),
    body('starRating').isInt({ min: 1, max: 5 }).withMessage('Rating must be 1-5'),
    body('comment').optional().trim().isLength({ max: 1000 }),
    body('skillTagsHighlighted').optional().isArray(),
  ],
  validate,
  reviewController.createReview,
);
reviewRouter.get('/:id', reviewController.getReview);
reviewRouter.patch('/:id', reviewController.updateReview);

// ── Notifications ──────────────────────────────────────────────────────────
const notificationRouter = Router();
notificationRouter.use(authenticate);
notificationRouter.get('/', notificationController.listNotifications);
notificationRouter.patch('/read-all', notificationController.markAllRead);
notificationRouter.patch('/:id/read', notificationController.markRead);
notificationRouter.delete('/:id', notificationController.deleteNotification);

// ── Reports ────────────────────────────────────────────────────────────────
const reportRouter = Router();
reportRouter.use(authenticate);
reportRouter.post(
  '/',
  [
    body('reportedUserId').isMongoId().withMessage('Valid user ID required'),
    body('reason')
      .isIn(['unresponsive_partner', 'skill_misrepresentation', 'inappropriate_behaviour', 'spam', 'other'])
      .withMessage('Invalid report reason'),
    body('description').trim().notEmpty().isLength({ max: 1000 }),
    body('relatedSwapId').optional().isMongoId(),
  ],
  validate,
  reportController.createReport,
);
reportRouter.get('/my', reportController.myReports);

module.exports = { matchRouter, swapRouter, sessionRouter, reviewRouter, notificationRouter, reportRouter };
