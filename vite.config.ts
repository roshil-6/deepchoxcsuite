import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type UserConfig } from 'vite';
import { offline } from './scripts/vite/offline.ts';
import { rights } from './scripts/vite/rights.ts';
import { missing, sharing } from './scripts/vite/sharing.ts';

/** The security headers the live site sends, so the local preview behaves the same. */
const { headers } = JSON.parse(readFileSync('vercel.json', 'utf8')) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
const everywhere = headers.find((h) => h.source === '/(.*)')!.headers;

export default defineConfig(({ mode }) => ({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  plugins: [offline(), rights(), sharing(), missing()],
  // Test tools (autopilot, effect panel, filming) are cut out of the public build.
  define: { __TOOLS__: JSON.stringify(mode !== 'production') },
  build: { target: 'es2022', chunkSizeWarningLimit: 2600, sourcemap: false },
  preview: { headers: Object.fromEntries(everywhere.map((h) => [h.key, h.value])) },
  test: { include: ['tests/unit/**/*.test.ts', 'games/**/*.test.ts'] },
}) as UserConfig);
