import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderServiceWorker, shellUrls } from '../../build/pwaPlugin';

const source = readFileSync(new URL('../../src/pwa/sw.js', import.meta.url), 'utf8');
const ORIGIN = 'https://app.example';

afterEach(() => {
  vi.useRealTimers();
});

/** Runs the real generated worker against an in-memory Cache API. */
function startWorker(fetchImpl: (url: string) => Promise<Response>, urls = ['/', '/assets/app.js']) {
  const stores = new Map<string, Map<string, Response>>();
  const pathOf = (x: string | Request) => new URL(typeof x === 'string' ? x : x.url, ORIGIN).pathname;
  const openStore = (name: string) => {
    const m = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, m);
    return {
      addAll: async (reqs: Request[]) => {
        for (const r of reqs) m.set(pathOf(r), await fetchImpl(r.url));
      },
      match: async (x: string | Request) => m.get(pathOf(x))?.clone(),
    };
  };
  const listeners = new Map<string, (e: unknown) => void>();
  const skipWaiting = vi.fn();
  const self = {
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    skipWaiting,
    clients: { claim: vi.fn(async () => {}) },
    location: { origin: ORIGIN },
  };
  class AppRequest extends Request {
    constructor(url: string, init?: RequestInit) {
      super(new URL(url, ORIGIN), init);
    }
  }
  runInNewContext(renderServiceWorker(source, 'v2', urls), {
    self,
    caches: {
      open: async (name: string) => openStore(name),
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
    },
    fetch: (r: Request) => fetchImpl(r.url),
    Request: AppRequest, Response, URL, setTimeout, clearTimeout,
  });
  const lifecycle = async (type: 'install' | 'activate') => {
    let done: Promise<unknown> = Promise.resolve();
    listeners.get(type)?.({ waitUntil: (p: Promise<unknown>) => { done = p; } });
    await done;
  };
  const request = (path: string, init: { mode?: string; method?: string } = {}) => {
    let answer: Promise<Response> | undefined;
    const req = { url: new URL(path, ORIGIN).href, method: init.method ?? 'GET', mode: init.mode ?? 'cors' };
    listeners.get('fetch')?.({ request: req, respondWith: (p: Promise<Response>) => { answer = p; } });
    return answer;
  };
  return { stores, lifecycle, request, skipWaiting, message: (data: unknown) => listeners.get('message')?.({ data }) };
}

const text = async (r: Promise<Response> | undefined) => (await r)?.text();

describe('shellUrls', () => {
  it('stores the page as / and skips the worker itself, .woff files and the notices', () => {
    expect(shellUrls(['sw.js', 'index.html', 'assets/b.js', 'assets/a.css', 'f.woff', 'f.woff2', 'THIRD_PARTY_NOTICES.txt', 'manifest.webmanifest']))
      .toEqual(['/', '/assets/a.css', '/assets/b.js', '/f.woff2', '/manifest.webmanifest']);
  });
});

describe('renderServiceWorker', () => {
  it('refuses a source without the placeholders', () => {
    expect(() => renderServiceWorker('self.x = 1', 'v', [])).toThrow();
  });
});

describe('service worker', () => {
  it('opens the app from the stored shell when there is no network', async () => {
    let online = true;
    const w = startWorker(async (url) => {
      if (!online) throw new TypeError('offline');
      return new Response(`net ${new URL(url).pathname}`);
    });
    await w.lifecycle('install');
    online = false;
    expect(await text(w.request('/', { mode: 'navigate' }))).toBe('net /');
    expect(await text(w.request('/?auth=signup', { mode: 'navigate' }))).toBe('net /');
    expect(await text(w.request('/assets/app.js'))).toBe('net /assets/app.js');
  });

  it('prefers the network page, so a new deploy is seen on the next open', async () => {
    let body = 'old';
    const w = startWorker(async () => new Response(body));
    await w.lifecycle('install');
    body = 'new';
    expect(await text(w.request('/', { mode: 'navigate' }))).toBe('new');
  });

  it('uses the stored page when the network is stalled or the host fails', async () => {
    vi.useFakeTimers();
    let mode: 'ok' | 'stall' | '503' = 'ok';
    const w = startWorker(async () => {
      if (mode === 'stall') return new Promise<Response>(() => {});
      return new Response(mode, { status: mode === '503' ? 503 : 200 });
    });
    await w.lifecycle('install');
    mode = 'stall';
    const stalled = text(w.request('/', { mode: 'navigate' }));
    await vi.advanceTimersByTimeAsync(4000);
    expect(await stalled).toBe('ok');
    mode = '503';
    expect(await text(w.request('/', { mode: 'navigate' }))).toBe('ok');
  });

  it('leaves Supabase, writes and unknown files alone', () => {
    const w = startWorker(async () => new Response('x'));
    expect(w.request('https://abc.supabase.co/rest/v1/rpc/x')).toBeUndefined();
    expect(w.request('/', { method: 'POST' })).toBeUndefined();
    expect(w.request('/assets/other.js')).toBeUndefined();
    expect(w.request('/THIRD_PARTY_NOTICES.txt', { mode: 'navigate' })).toBeUndefined();
  });

  it('deletes only older shells on activation and never takes over on its own', async () => {
    const w = startWorker(async () => new Response('x'));
    w.stores.set('tameio4all-shell-v1', new Map());
    w.stores.set('someone-else', new Map());
    await w.lifecycle('install');
    expect(w.skipWaiting).not.toHaveBeenCalled();
    await w.lifecycle('activate');
    expect([...w.stores.keys()].sort()).toEqual(['someone-else', 'tameio4all-shell-v2']);
    w.message('activate-update');
    expect(w.skipWaiting).toHaveBeenCalledOnce();
  });
});
