import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { BRAND, STUDIO } from '../../src/brand.ts';

const OPEN_SOURCE = ['three', '@dimforge/rapier3d-compat', 'preact', '@fontsource-variable/unbounded', '@fontsource-variable/figtree'];

/** Marks every shipped script as ours, and ships the licence texts the open source parts ask for. */
export function rights(): Plugin {
  const notice = `/*! ${BRAND} (c) ${new Date().getFullYear()} ${STUDIO}. All rights reserved. Copying or reuse needs written permission. Open source parts: /licenses.txt */\n`;
  return {
    name: 'rights',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        for (const f of Object.values(bundle)) if (f.type === 'chunk') f.code = notice + f.code;
        const texts = OPEN_SOURCE.map((name) => {
          const { version } = JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8')) as { version: string };
          return `${name} ${version}\n\n${readFileSync(`node_modules/${name}/LICENSE`, 'utf8').trim()}`;
        });
        const source = `${BRAND} is made by ${STUDIO}. All rights reserved.\nIt includes these open source parts, each under its own licence.\n\n${texts.join(`\n\n${'-'.repeat(72)}\n\n`)}\n`;
        this.emitFile({ type: 'asset', fileName: 'licenses.txt', source });
      },
    },
  };
}
