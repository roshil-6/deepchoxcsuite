import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/** Writes sw.js with the exact files this build needs to open offline. */
export function offline(): Plugin {
  return {
    name: 'offline',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = Object.values(bundle);
      const shell = new Set<string>();
      const visit = (name: string) => {
        const f = bundle[name];
        if (!f || shell.has(name)) return;
        shell.add(name);
        if (f.type === 'chunk') f.imports.forEach(visit);
      };
      for (const f of files) if (f.type === 'chunk' && f.isEntry) visit(f.fileName);
      for (const f of files)
        if (/\.css$/.test(f.fileName) || /(unbounded|figtree)-latin-wght-normal.*\.woff2$/.test(f.fileName)) shell.add(f.fileName);
      const all = files.map((f) => `/${f.fileName}`);
      const source = readFileSync('src/portal/sw.template.js', 'utf8')
        .replace('__SHELL__', JSON.stringify([...shell].map((f) => `/${f}`)))
        .replace('__ALL__', JSON.stringify(all))
        .replace('__VERSION__', createHash('sha1').update(all.join()).digest('hex').slice(0, 10));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}
