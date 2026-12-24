import { defineConfig } from 'vitest/config';

// エンジンのテストは、DOM の無い Node.js の上で動かす（要件 ENG-01）。
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 30_000, // 1,000 サイクルや、でたらめな定義を何百件も動かす試験がある
  },
});
