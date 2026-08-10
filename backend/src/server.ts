/**
 * backend/src/server.ts
 *
 * HTTP Server Entry Point
 *
 * Responsibilities:
 * 1. Connect to MongoDB
 * 2. Start Express HTTP server
 * 3. Handle process-level errors (uncaughtException, unhandledRejection)
 *
 * WHY handle uncaughtException and unhandledRejection?
 * - uncaughtException: thrown errors that nobody caught (e.g., throw in setTimeout)
 * - unhandledRejection: rejected Promises that nobody handled
 * - Without handlers: Node.js prints a warning but continues running in a bad state
 * - With handlers: we log the error and exit gracefully → process manager (PM2/Docker) restarts
 *
 * IMPORTANT: server.ts should NOT be imported in tests
 * → Tests import app.ts directly
 */

import app from './app';
import { connectDatabase } from './config/database';
import { env } from './config/env';
import { logger } from './utils/logger';

const startServer = async (): Promise<void> => {
  try {
    // Step 1: Connect to database BEFORE accepting requests
    // If DB is unavailable → app should NOT start
    logger.info('🔌 Connecting to MongoDB...');
    await connectDatabase();

    // Step 2: Start HTTP server
    const server = app.listen(env.PORT, () => {
      logger.info('');
      logger.info('🚀 LMS Backend started successfully');
      logger.info(`   Environment : ${env.NODE_ENV}`);
      logger.info(`   Port        : ${env.PORT}`);
      logger.info(`   Health      : http://localhost:${env.PORT}/health`);
      logger.info(`   API         : http://localhost:${env.PORT}/api/v1`);
      logger.info('');
    });

    // Step 3: Handle server-level errors
    server.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') {
        logger.error(`❌ Port ${env.PORT} is already in use`);
      } else {
        logger.error('Server error:', error);
      }
      process.exit(1);
    });

  } catch (error) {
    logger.error('❌ Failed to start server:', error);
    process.exit(1);
  }
};

// ─── Process-level Error Handlers ────────────────────────────────────────────

process.on('uncaughtException', (error: Error) => {
  logger.error('💥 Uncaught Exception — shutting down', {
    message: error.message,
    stack: error.stack,
  });
  process.exit(1);
});

process.on('unhandledRejection', (reason: unknown) => {
  logger.error('💥 Unhandled Promise Rejection — shutting down', { reason });
  process.exit(1);
});

// ─── Start ────────────────────────────────────────────────────────────────────
startServer();
