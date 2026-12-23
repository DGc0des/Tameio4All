// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerServiceWorker, UPDATE_CHECK_MS } from '../../src/pwa/register';
import { UpdateNotice } from '../../src/pwa/UpdateNotice';

afterEach(cleanup);

class FakeWorker extends EventTarget {
  state = 'installing';
  postMessage = vi.fn();
  become(state: string) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

function setup(opts: { controller?: boolean; waiting?: FakeWorker; fails?: boolean } = {}) {
  const registration = Object.assign(new EventTarget(), {
    waiting: opts.waiting ?? null,
    installing: null as FakeWorker | null,
    update: vi.fn(async () => {}),
  });
  const container = Object.assign(new EventTarget(), {
    controller: opts.controller === false ? null : {},
    register: vi.fn(async () => {
      if (opts.fails) throw new Error('blocked');
      return registration;
    }),
  });
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
  let time = 0;
  const reload = vi.fn();
  const updates = registerServiceWorker({
    serviceWorker: container as unknown as ServiceWorkerContainer,
    document: doc as unknown as Document,
    reload,
    now: () => time,
  });
  const found = (w: FakeWorker) => {
    registration.installing = w;
    registration.dispatchEvent(new Event('updatefound'));
  };
  return { updates, registration, container, doc, reload, found, advance: (ms: number) => { time += ms; } };
}

const settle = () => act(async () => {});

describe('registerServiceWorker', () => {
  it('offers a newer build, and reloads only after the person asks', async () => {
    const s = setup();
    render(<UpdateNotice updates={s.updates} />);
    await settle();
    const worker = new FakeWorker();
    s.found(worker);
    expect(screen.queryByRole('status')).toBeNull();
    act(() => worker.become('installed'));
    expect(screen.getByRole('status').textContent).toContain('νέα έκδοση');
    s.container.dispatchEvent(new Event('controllerchange'));
    expect(s.reload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Ανανέωση' }));
    expect(worker.postMessage).toHaveBeenCalledWith('activate-update');
    s.container.dispatchEvent(new Event('controllerchange'));
    expect(s.reload).toHaveBeenCalledOnce();
  });

  it('says nothing on the first install', async () => {
    const s = setup({ controller: false });
    const onReady = vi.fn();
    s.updates.subscribe(onReady);
    await settle();
    const worker = new FakeWorker();
    s.found(worker);
    worker.become('installed');
    expect(onReady).not.toHaveBeenCalled();
  });

  it('reports a build that was already waiting; a worker another tab activated means a plain reload', async () => {
    const waiting = new FakeWorker();
    waiting.state = 'installed';
    const s = setup({ waiting });
    await settle();
    const onReady = vi.fn();
    s.updates.subscribe(onReady);
    expect(onReady).toHaveBeenCalledOnce();
    waiting.state = 'activated';
    s.updates.apply();
    expect(s.reload).toHaveBeenCalledOnce();
  });

  it('asks for a new build when the app comes back into view, not more often than the limit', async () => {
    const s = setup();
    await settle();
    s.doc.dispatchEvent(new Event('visibilitychange'));
    expect(s.registration.update).not.toHaveBeenCalled();
    s.advance(UPDATE_CHECK_MS);
    s.doc.dispatchEvent(new Event('visibilitychange'));
    s.doc.dispatchEvent(new Event('visibilitychange'));
    expect(s.registration.update).toHaveBeenCalledOnce();
  });

  it('a refused or missing service worker changes nothing', async () => {
    const s = setup({ fails: true });
    await settle();
    expect(s.reload).not.toHaveBeenCalled();
    expect(() => registerServiceWorker({ serviceWorker: undefined, document, reload: vi.fn(), now: () => 0 })).not.toThrow();
  });
});
