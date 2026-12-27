import appyConfig from '@appydave/appystack-config/eslint/react';

export default [
  ...appyConfig,
  {
    // Sent to other Macs as one piece of plain CommonJS, so it cannot use imports
    files: ['server/src/conversation-list/reader.cjs'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
];
