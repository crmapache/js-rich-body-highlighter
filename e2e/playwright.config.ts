import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:5180';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const reuseExistingServer = !process.env.CI;

export default defineConfig({
  testDir: '.',
  fullyParallel: true,
  use: { baseURL, trace: 'on-first-retry' },
  webServer: [
    {
      cwd, reuseExistingServer,
      command: 'npm run dev:e2e -- --host 127.0.0.1 --strictPort --mode test',
      url: `${baseURL}/test.html`,
    },
    {
      cwd, reuseExistingServer,
      command: 'npm run dev:demo -- --host 127.0.0.1 --port 5181 --strictPort --mode test',
      url: 'http://127.0.0.1:5181/',
    },
  ],
});
