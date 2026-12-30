import { defineConfig } from '@playwright/test';

const channel = process.platform === 'win32' ? { channel: 'msedge', launchOptions: { args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--mute-audio'] } } : {};
export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  workers: 3,
  timeout: 60_000,
  expect: { timeout: 8_000 },
  reporter: 'list',
  use: { baseURL: 'http://localhost:4173', ...channel },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
  ],
  // Three read-only servers on their own ports and folders, so Vite's one-per-project check does not apply.
  webServer: [
    { command: 'npx vite preview --mode fixtures --outDir dist-fixtures --port 4173 --strictPort --bypass-lock', url: 'http://localhost:4173', reuseExistingServer: !process.env.CI },
    { command: 'npx vite preview --outDir dist-studio --port 4174 --strictPort --bypass-lock', url: 'http://localhost:4174', reuseExistingServer: !process.env.CI },
    { command: 'npx vite preview --outDir dist --port 4175 --strictPort --bypass-lock', url: 'http://localhost:4175', reuseExistingServer: !process.env.CI },
  ],
});
