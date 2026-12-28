/**
 * backend/src/config/env.ts
 *
 * WHY this file exists:
 * - Validates ALL environment variables at startup using Zod
 * - If any required variable is missing → app crashes IMMEDIATELY with a clear error
 * - Better to fail fast at startup than to fail mysteriously at runtime
 * - Exports a typed `env` object → TypeScript knows the exact shape of config
 *
 * HOW it works:
 * 1. dotenv loads .env file into process.env
 * 2. Zod schema validates and transforms the values
 * 3. If invalid → print error + process.exit(1)
 * 4. If valid → export typed env object
 */

import dotenv from 'dotenv';
import { z } from 'zod';

// Load .env file
dotenv.config();

// Define the schema — every variable must be declared here
const envSchema = z.object({
  // App
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().positive().default(3000),

  // Database
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  MONGODB_URI_TEST: z.string().optional(),

  // JWT — minimum 32 characters for security
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),

  // Client
  CLIENT_URL: z.string().url().default('http://localhost:5173'),

  // AI (all optional — defaults to 'mock' if not configured)
  AI_PROVIDER: z.enum(['openai', 'gemini', 'mock']).default('mock'),
  OPENAI_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  AI_MAX_TOKENS: z.coerce.number().positive().default(2000),
  AI_REQUESTS_PER_HOUR: z.coerce.number().positive().default(20),

  // Email (optional — logs to console if not set)
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().optional(),
  SMTP_SECURE: z.coerce.boolean().default(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().default('noreply@lms.local'),

  // File Upload
  MAX_FILE_SIZE_MB: z.coerce.number().positive().default(50),
  UPLOAD_PATH: z.string().default('./uploads'),

  // Rate Limiting
  RATE_LIMIT_WINDOW_MS: z.coerce.number().positive().default(900000), // 15 minutes
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().positive().default(1000),
  MEDIA_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().positive().default(5000),

  // Security Secrets (required in production)
  MEDIA_STREAM_SECRET: z.string().optional(),
  OTP_HASH_SECRET: z.string().optional(),
  REDIS_URL: z.string().optional(),
}).superRefine((data, ctx) => {
  if (data.NODE_ENV === 'production') {
    if (!data.MEDIA_STREAM_SECRET || data.MEDIA_STREAM_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['MEDIA_STREAM_SECRET'],
        message: 'MEDIA_STREAM_SECRET must be at least 32 characters in production',
      });
    }
    if (data.MEDIA_STREAM_SECRET === 'lms_media_stream_secret_fallback_key_2026') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['MEDIA_STREAM_SECRET'],
        message: 'MEDIA_STREAM_SECRET must not use an insecure default value',
      });
    }
    if (!data.OTP_HASH_SECRET || data.OTP_HASH_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['OTP_HASH_SECRET'],
        message: 'OTP_HASH_SECRET must be at least 32 characters in production',
      });
    }
  }
});

// Validate
const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('');
  console.error('❌ INVALID ENVIRONMENT VARIABLES — App cannot start');
  console.error('─'.repeat(50));
  const errors = parsed.error.flatten().fieldErrors;
  Object.entries(errors).forEach(([field, messages]) => {
    console.error(`  ${field}: ${messages?.join(', ')}`);
  });
  console.error('─'.repeat(50));
  console.error('💡 Copy .env.example to .env and fill in the values');
  console.error('');
  process.exit(1);
}

export const env = parsed.data;

// Derived helpers
export const isDev = env.NODE_ENV === 'development';
export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
