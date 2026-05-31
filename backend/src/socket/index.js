'use strict';

const { Server } = require('socket.io');
const { verifyAccessToken } = require('../services/tokenService');
const { setIO } = require('../services/notificationService');
const logger = require('../utils/logger');

/**
 * SkillXchange Socket.io Server
 * ─────────────────────────────
 * Rooms:
 *   user:{userId}          — personal notification channel (FR10)
 *   match:{matchId}        — private chat room between matched pair (FR05)
 *
 * Client events received:
 *   sendMessage            — user sends a chat message to a match room
 *   typing                 — user is typing indicator
 *   joinMatchRoom          — user joins a match-specific chat room
 *   leaveMatchRoom         — user leaves a match-specific chat room
 *
 * Server events emitted:
 *   receiveMessage         — broadcast message to match room
 *   userTyping             — typing indicator to match room
 *   notification           — push to user:{userId} room (FR10)
 *   error                  — socket-level error back to sender
 */
const initSocket = (httpServer) => {
  const io = new Server(httpServer, {
    cors: {
      origin: (process.env.CORS_ORIGINS || 'http://localhost:3000').split(','),
      methods: ['GET', 'POST'],
      credentials: true,
    },
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  // ── JWT authentication middleware ──────────────────────────────────────
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.headers?.authorization?.split(' ')[1];
    if (!token) return next(new Error('Authentication token required'));

    try {
      const decoded = verifyAccessToken(token);
      socket.userId = decoded.sub;
      socket.userEmail = decoded.email;
      next();
    } catch (err) {
      logger.warn(`Socket auth failed: ${err.message}`);
      next(new Error('Invalid or expired token'));
    }
  });

  // ── Connection handler ─────────────────────────────────────────────────
  io.on('connection', (socket) => {
    const { userId } = socket;
    logger.info(`Socket connected: userId=${userId} socketId=${socket.id}`);

    // Auto-join personal notification room
    socket.join(`user:${userId}`);

    // ── joinMatchRoom ────────────────────────────────────────────────────
    socket.on('joinMatchRoom', ({ matchId }) => {
      if (!matchId || typeof matchId !== 'string') {
        return socket.emit('error', { message: 'Invalid matchId' });
      }
      const room = `match:${matchId}`;
      socket.join(room);
      logger.debug(`Socket ${socket.id} joined room ${room}`);
    });

    // ── leaveMatchRoom ───────────────────────────────────────────────────
    socket.on('leaveMatchRoom', ({ matchId }) => {
      if (!matchId) return;
      socket.leave(`match:${matchId}`);
    });

    // ── sendMessage (FR05) ───────────────────────────────────────────────
    socket.on('sendMessage', ({ matchId, text }) => {
      if (!matchId || !text?.trim()) {
        return socket.emit('error', { message: 'matchId and text are required' });
      }

      const trimmed = text.trim().slice(0, 2000); // max message length
      const payload = {
        matchId,
        from: userId,
        text: trimmed,
        sentAt: new Date().toISOString(),
      };

      // Broadcast to everyone in the room including sender (for UI echo consistency)
      io.to(`match:${matchId}`).emit('receiveMessage', payload);

      logger.debug(`Message in match:${matchId} from user:${userId}`);
    });

    // ── typing indicator ─────────────────────────────────────────────────
    socket.on('typing', ({ matchId, isTyping }) => {
      if (!matchId) return;
      socket.to(`match:${matchId}`).emit('userTyping', {
        userId,
        matchId,
        isTyping: Boolean(isTyping),
      });
    });

    // ── disconnect ───────────────────────────────────────────────────────
    socket.on('disconnect', (reason) => {
      logger.info(`Socket disconnected: userId=${userId} reason=${reason}`);
    });

    // ── generic error ────────────────────────────────────────────────────
    socket.on('error', (err) => {
      logger.error(`Socket error: ${err.message}`);
    });
  });

  // Make io available to the notification service
  setIO(io);

  logger.info('Socket.io server initialised');
  return io;
};

module.exports = { initSocket };
