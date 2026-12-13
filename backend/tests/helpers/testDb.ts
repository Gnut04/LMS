/**
 * backend/tests/helpers/testDb.ts
 *
 * Database Isolation & Safety Helper for Jest Tests.
 * - Tuyệt đối không kết nối hoặc fallback về lms_dev / production DB.
 * - Chỉ cho phép danh sách database test được whitelist.
 */

import mongoose from 'mongoose';

export const ALLOWED_TEST_DB_NAMES = ['lms_test', 'lms_jest_test'];

/**
 * Kiểm tra URI & tên database phải là database test hợp lệ
 */
export function assertSafeTestMongoUri(uri?: string): { uri: string; dbName: string } {
  const effectiveUri = (uri || process.env['MONGODB_URI_TEST'] || '').trim();
  if (!effectiveUri) {
    throw new Error(
      '[TEST DB SAFETY] MONGODB_URI_TEST is not set. Refusing to run tests without an explicit test database URI.'
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(effectiveUri);
  } catch {
    throw new Error(`[TEST DB SAFETY] Invalid MONGODB_URI_TEST format: ${effectiveUri}`);
  }

  const dbName = parsed.pathname.replace(/^\//, '').split('?')[0].trim();
  if (!ALLOWED_TEST_DB_NAMES.includes(dbName)) {
    throw new Error(
      `[TEST DB SAFETY] Unsafe database "${dbName}" in MONGODB_URI_TEST. Allowed test DBs: ${ALLOWED_TEST_DB_NAMES.join(', ')}`
    );
  }

  // Chặn rõ ràng mọi tên gợi ý dev/prod
  if (dbName.includes('dev') || dbName.includes('prod')) {
    throw new Error(`[TEST DB SAFETY] Refusing to touch development/production database: ${dbName}`);
  }

  return { uri: effectiveUri, dbName };
}

/**
 * Kết nối Mongoose tới test DB đã được xác minh an toàn
 */
export async function connectTestDb(): Promise<void> {
  const { uri, dbName } = assertSafeTestMongoUri(process.env['MONGODB_URI_TEST']);

  if (mongoose.connection.readyState === 1) {
    const currentDbName = mongoose.connection.db?.databaseName;
    if (currentDbName && !ALLOWED_TEST_DB_NAMES.includes(currentDbName)) {
      throw new Error(`[TEST DB SAFETY] Existing connection is to unsafe DB: ${currentDbName}`);
    }
    return;
  }

  await mongoose.connect(uri, { dbName });
}

/**
 * Xóa dữ liệu các collection trong test DB (chỉ khi đã xác minh là test DB)
 */
export async function clearTestDb(): Promise<void> {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return;
  }
  const currentDbName = mongoose.connection.db.databaseName;
  if (!ALLOWED_TEST_DB_NAMES.includes(currentDbName)) {
    throw new Error(
      `[TEST DB SAFETY] Refusing to clear collections on non-test database: "${currentDbName}"`
    );
  }

  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((col) => col.deleteMany({})));
}

/**
 * Đóng kết nối MongoDB an toàn sau khi test xong
 */
export async function disconnectTestDb(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close();
  }
}
