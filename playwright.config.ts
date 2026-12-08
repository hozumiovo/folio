import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  workers: 1,
  use: { channel: process.env.PAPER_BROWSER_CHANNEL ?? 'chrome', trace: 'retain-on-failure' },
});
