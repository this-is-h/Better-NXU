import test from 'node:test';
import assert from 'node:assert/strict';
import { toast as dingToast } from '@yusufceng1z/ding';
import { PORTAL_CARDS } from '../src/sites/portal/components/portal-cards.js';

const originalDocument = globalThis.document;
const originalLocation = globalThis.location;
const originalBridge = originalDocument[globalThis.__MONKEY_WINDOW_KEY__];
const { buildPortalOnNavigate, injectPortalHall } =
  await import('../src/sites/portal/components/hall-injector.js');

function createFrame(populated) {
  const cards = new Set();
  const firstItem = {};
  const list = {
    attributes: [],
    querySelector: () => firstItem,
    insertBefore(card) {
      cards.add(card.id);
    },
  };
  const frameDocument = {
    querySelector(selector) {
      if (selector === 'div.city_sort') return populated ? list : null;
      if (selector.startsWith('#')) return cards.has(selector.slice(1)) ? {} : null;
      return null;
    },
    createElement() {
      return { querySelectorAll: () => [], addEventListener() {} };
    },
  };
  return { frame: { contentDocument: frameDocument, contentWindow: { document: frameDocument } }, cards };
}

test('portal waits for a same-origin document when an iframe is being replaced', async (t) => {
  const pendingFrame = {
    contentDocument: null,
    contentWindow: {
      get document() {
        throw new DOMException('Cross-origin frame', 'SecurityError');
      },
    },
  };
  const currentPage = createFrame(true);
  let frame = pendingFrame;
  globalThis.document = { querySelector: () => frame };
  t.after(() => {
    globalThis.document = originalDocument;
  });
  const pending = injectPortalHall();
  frame = currentPage.frame;
  await pending;
  assert.deepEqual(
    [...currentPage.cards],
    PORTAL_CARDS.map(({ id }) => id)
  );
});

test('portal navigation cancels stale iframe waits and injects into the current frame', async (t) => {
  const notifications = [];
  t.mock.method(dingToast, 'show', (...args) => notifications.push(args));
  let currentFrame;
  const currentDocument = {
    [globalThis.__MONKEY_WINDOW_KEY__]: { GM_openInTab() {}, unsafeWindow: globalThis },
    querySelector: () => currentFrame,
  };
  globalThis.document = currentDocument;
  globalThis.location = { pathname: '/index.html', href: 'https://portal.nxu.edu.cn/index.html#/hall' };
  const oldPage = createFrame(false);
  const newPage = createFrame(true);
  currentFrame = oldPage.frame;
  const onNavigate = buildPortalOnNavigate(() => globalThis.location.pathname);

  try {
    const oldNavigation = onNavigate();
    await Promise.resolve();
    globalThis.location.href = 'https://portal.nxu.edu.cn/index.html#/home';
    await onNavigate();
    globalThis.location.href = 'https://portal.nxu.edu.cn/index.html#/hall';
    currentFrame = newPage.frame;
    await onNavigate();
    await oldNavigation;

    assert.deepEqual([...oldPage.cards], []);
    assert.deepEqual([...newPage.cards].sort(), PORTAL_CARDS.map(({ id }) => id).sort());
    assert.deepEqual(notifications, []);
  } finally {
    globalThis.document = originalDocument;
    if (originalBridge === undefined) delete originalDocument[globalThis.__MONKEY_WINDOW_KEY__];
    else originalDocument[globalThis.__MONKEY_WINDOW_KEY__] = originalBridge;
    if (originalLocation === undefined) delete globalThis.location;
    else globalThis.location = originalLocation;
  }
});
