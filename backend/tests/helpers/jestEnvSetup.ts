/**
 * backend/tests/helpers/jestEnvSetup.ts
 *
 * Isolates automated Jest runs from local developer `.env` webhook keys
 * (dotenv.config() does not overwrite keys already defined in process.env).
 * Tests specifically verifying SEPAY_API_KEY fail-closed behavior set process.env.SEPAY_API_KEY explicitly.
 */
process.env.SEPAY_API_KEY = '';
