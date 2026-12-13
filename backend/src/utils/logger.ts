/**
 * backend/src/utils/logger.ts
 *
 * WHY a dedicated logger instead of console.log?
 * - console.log has no log levels → can't filter noise in production
 * - console.log has no structured output → hard to parse in log aggregation tools
 * - Winston supports: levels, timestamps, JSON format, file output, transports
 *
 * Log Levels (most → least severe):
 *   error  → System errors, exceptions
 *   warn   → Degraded state, unexpected but handled
 *   info   → Normal events (startup, request completed)
 *   debug  → Development details (only in dev mode)
 *
 * SECURITY RULE:
 *   NEVER log: passwords, tokens, API keys, personal data
 *   logger.info('Login attempt', { email }) ✅
 *   logger.info('Login', { password }) ❌ NEVER
 */

import winston from 'winston';
import { env } from '../config/env';
import { getRequestId } from './requestContext';

const injectRequestId = winston.format((info) => {
  const requestId = getRequestId();
  if (requestId && !info.requestId) {
    info.requestId = requestId;
  }
  return info;
});

const { combine, timestamp, printf, colorize, errors, json } = winston.format;

// ─── Development Format (human-readable) ──────────────────────────────────────
const devFormat = combine(
  colorize({ all: true }),
  timestamp({ format: 'HH:mm:ss' }),
  errors({ stack: true }),
  printf(({ level, message, timestamp: ts, stack, service: _s, environment: _e, ...meta }) => {
    // Exclude defaultMeta fields (service, environment) from inline output
    // They're only useful in production JSON logs
    const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
    return `${ts} [${level}]: ${stack ?? message}${metaStr}`;
  }),
);

// ─── Production Format (structured JSON for log aggregation) ─────────────────
const prodFormat = combine(
  timestamp(),
  errors({ stack: true }),
  json(),
);

// ─── Logger Instance ──────────────────────────────────────────────────────────
export const logger = winston.createLogger({
  level: env.NODE_ENV === 'production' ? 'info' : 'debug',
  format: combine(injectRequestId(), env.NODE_ENV === 'production' ? prodFormat : devFormat),
  defaultMeta: {
    service: 'lms-backend',
    environment: env.NODE_ENV,
  },
  transports: [
    new winston.transports.Console(),
    // In production, add file transports
    ...(env.NODE_ENV === 'production'
      ? [
          new winston.transports.File({
            filename: 'logs/error.log',
            level: 'error',
            maxsize: 10 * 1024 * 1024, // 10MB
            maxFiles: 5,
          }),
          new winston.transports.File({
            filename: 'logs/combined.log',
            maxsize: 10 * 1024 * 1024, // 10MB
            maxFiles: 10,
          }),
        ]
      : []),
  ],
});

// ─── Stream for Morgan HTTP Logger ────────────────────────────────────────────
export const httpLogStream = {
  write: (message: string): void => {
    // Morgan adds a newline — trim it
    logger.info(message.trim(), { type: 'http' });
  },
};
