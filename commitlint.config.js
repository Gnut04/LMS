// commitlint.config.js
// Enforces Conventional Commits format for all commit messages
// Docs: https://www.conventionalcommits.org/

/** @type {import('@commitlint/types').UserConfig} */
module.exports = {
  extends: ['@commitlint/config-conventional'],
  rules: {
    // Allowed commit types
    'type-enum': [
      2,
      'always',
      [
        'feat',     // New feature
        'fix',      // Bug fix
        'refactor', // Code change that neither fixes a bug nor adds a feature
        'perf',     // Performance improvement
        'style',    // Formatting, missing semicolons, etc.
        'test',     // Adding or fixing tests
        'docs',     // Documentation only
        'chore',    // Build process, dependency updates
        'ci',       // CI/CD changes
        'revert',   // Revert a commit
        'security', // Security fixes
      ],
    ],
    'scope-case': [2, 'always', 'lower-case'],
    'subject-case': [2, 'never', ['upper-case', 'pascal-case', 'start-case']],
    'subject-max-length': [2, 'always', 100],
    'subject-empty': [2, 'never'],
    'body-max-line-length': [2, 'always', 200],
  },
};
