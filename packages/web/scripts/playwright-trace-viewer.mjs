import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

/** Bundle the matching, unmodified Playwright viewer without a runtime dependency. */
export function playwrightTraceViewer() {
  const require = createRequire(import.meta.url);
  const root = path.join(path.dirname(require.resolve('playwright-core/package.json')), 'lib/vite/traceViewer');
  const files = new Map();
  function visit(directory, prefix = '') {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const filename = `${prefix}${entry.name}`;
      if (entry.isDirectory()) visit(path.join(directory, entry.name), `${filename}/`);
      else files.set(filename, readFileSync(path.join(directory, entry.name)));
    }
  }
  visit(root);
  for (const filename of ['LICENSE', 'NOTICE', 'ThirdPartyNotices.txt'])
    files.set(filename, readFileSync(path.resolve(root, '../../..', filename)));
  let config;
  return {
    name: 'cbt-playwright-trace-viewer',
    configResolved(value) { config = value; },
    buildStart() {
      if (config.command !== 'build' || config.build.ssr) return;
      for (const [filename, source] of files)
        this.emitFile({ type: 'asset', fileName: `cbt-trace-viewer/${filename}`, source });
    },
    configureServer(server) {
      server.middlewares.use(`${server.config.base}cbt-trace-viewer/`, (req, res, next) => {
        const filename = (req.url ?? '').split('?')[0].replace(/^\/+/, '');
        const bytes = files.get(filename);
        if (!bytes) return next();
        const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', ttf: 'font/ttf', webmanifest: 'application/manifest+json' };
        res.setHeader('Content-Type', types[path.extname(filename).slice(1)] ?? 'application/octet-stream');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.end(bytes);
      });
    },
  };
}
