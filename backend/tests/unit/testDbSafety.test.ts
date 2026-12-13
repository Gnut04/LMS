/**
 * backend/tests/unit/testDbSafety.test.ts
 * Unit tests verifying strict Database Isolation & Test Safety rules
 */
import { assertSafeTestMongoUri } from '../helpers/testDb';

describe('Unit: Test Database Isolation Safety', () => {
  it('should allow whitelisted test databases only', () => {
    expect(assertSafeTestMongoUri('mongodb://127.0.0.1:27017/lms_test')).toEqual({
      uri: 'mongodb://127.0.0.1:27017/lms_test',
      dbName: 'lms_test',
    });
    expect(assertSafeTestMongoUri('mongodb://localhost:27018/lms_jest_test')).toEqual({
      uri: 'mongodb://localhost:27018/lms_jest_test',
      dbName: 'lms_jest_test',
    });
  });

  it('should refuse development or production databases', () => {
    expect(() => assertSafeTestMongoUri('mongodb://localhost:27017/lms_dev')).toThrow(/Unsafe database/i);
    expect(() => assertSafeTestMongoUri('mongodb://localhost:27017/lms_prod')).toThrow(/Unsafe database/i);
    expect(() => assertSafeTestMongoUri('mongodb://localhost:27017/lms')).toThrow(/Unsafe database/i);
  });

  it('should refuse invalid or empty URI', () => {
    expect(() => assertSafeTestMongoUri('not-a-uri')).toThrow(/Invalid MONGODB_URI_TEST/i);
    const prev = process.env['MONGODB_URI_TEST'];
    delete process.env['MONGODB_URI_TEST'];
    expect(() => assertSafeTestMongoUri('')).toThrow(/not set/i);
    process.env['MONGODB_URI_TEST'] = prev;
  });
});
