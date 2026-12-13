/** @type {import('jest').Config} */
module.exports = {
  // Use ts-jest to transform TypeScript files
  preset: 'ts-jest',

  // Node.js environment (not browser)
  testEnvironment: 'node',

  // Root directory
  rootDir: '.',

  // Where to find tests
  testMatch: [
    '<rootDir>/src/**/__tests__/**/*.test.ts',
    '<rootDir>/tests/**/*.test.ts',
    '<rootDir>/tests/**/*.spec.ts',
  ],

  // TypeScript transformation
  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      {
        tsconfig: 'tsconfig.json',
        compiler: require.resolve('typescript', { paths: [__dirname] }),
      },
    ],
  },

  // Path aliases (mirrors tsconfig paths)
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },

  // Coverage settings
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/**/*.types.ts',
    '!src/**/*.interface.ts',
    '!src/server.ts', // Entry point - not unit testable
    '!src/app.ts', // App setup - tested via integration
    '!src/scripts/**', // Manual dev/seed scripts
    '!src/utils/seed.ts', // CLI dev seed script (not runtime)
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html'],
  coverageThreshold: {
    global: {
      branches: 60,
      functions: 70,
      lines: 70,
      statements: 70,
    },
  },

  // Setup files
  globalSetup: './tests/helpers/globalSetup.ts',
  globalTeardown: './tests/helpers/globalTeardown.ts',

  // Timeout
  testTimeout: 30000,

  // Verbose output
  verbose: true,
};
