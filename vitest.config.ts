import { defineConfig } from 'vitest/config';

// Activity date/relative-time formatting uses the host's local timezone;
// pin the test timezone to UTC+8 to match the +0800 fixtures on any CI runner.
process.env.TZ = 'Asia/Shanghai';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
