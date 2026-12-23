import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin } from 'vite';

/** Files the phone needs to start offline. `.woff` is skipped: every browser with service workers takes `.woff2`. */
const SHELL_FILE = /\.(?:js|css|woff2|png|svg|webmanifest)$/;

/** URL paths to precache, given paths relative to the output folder. `index.html` is stored as `/`. */
export function shellUrls(files: readonly string[]): string[] {
  const urls = files
    .filter((f) => f !== 'sw.js' && f !== 'index.html' && SHELL_FILE.test(f))
    .map((f) => `/${f}`)
    .sort();
  return ['/', ...urls];
}

/** The service worker source with its version and file list filled in. */
export function renderServiceWorker(source: string, version: string, urls: readonly string[]): string {
  const out = source.replace("'__VERSION__'", () => JSON.stringify(version)).replace("'__PRECACHE__'", () => JSON.stringify(urls));
  if (/'__(?:VERSION|PRECACHE)__'/.test(out) || out === source) throw new Error('service worker placeholders not found');
  return out;
}

function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).split(sep).join('/'));
}

/**
 * After the bundle is written, generates `sw.js` from src/pwa/sw.js: any changed file makes a new version. So does a change of
 * the response headers (`headersFile`, vercel.json): the stored page keeps the headers (CSP) it was stored with.
 */
export function pwaPlugin(swSource: string, headersFile: string): Plugin {
  return {
    name: 'tameio4all-pwa',
    apply: 'build',
    writeBundle: {
      sequential: true,
      order: 'post',
      handler(options) {
        const dir = options.dir;
        if (dir === undefined) throw new Error('no output folder');
        const files = listFiles(dir);
        const urls = shellUrls(files);
        const source = readFileSync(swSource, 'utf8');
        const hash = createHash('sha256').update(source).update(readFileSync(headersFile));
        for (const url of urls) hash.update(url).update(readFileSync(join(dir, url === '/' ? 'index.html' : url)));
        writeFileSync(join(dir, 'sw.js'), renderServiceWorker(source, hash.digest('hex').slice(0, 16), urls));
      },
    },
  };
}
