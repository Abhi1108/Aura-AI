import fs from 'node:fs';
import { defineConfig } from '@playwright/test';

const macChromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const hasMacChrome = fs.existsSync(macChromePath);

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 30_000,
  retries: 0,
  use: {
    baseURL: 'http://localhost:3000',
    headless: true,
    launchOptions: hasMacChrome ? { executablePath: macChromePath } : undefined,
  },
  webServer: [
    {
      command: 'pnpm --filter @aura/api dev',
      cwd: '../..',
      url: 'http://127.0.0.1:5001/healthz',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: 'pnpm --filter @aura/web start',
      cwd: '.',
      url: 'http://localhost:3000/login',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
});
