import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createToaster, TIMING } from '@yusufceng1z/ding';

const source = readFileSync(new URL('../src/sites/webvpn/pages/tools.page.js', import.meta.url), 'utf8');
const loadPage = new Function(
  'GM_openInTab',
  'buildWebVpnUrl',
  'mountAppPage',
  'mountVueApp',
  'ToolsApp',
  'toolsStyle',
  'MyConsole',
  'updateToastHandle',
  'removeToastHandle',
  'window',
  'document',
  'performance',
  source
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export async function register', 'async function register') + '\nreturn register;'
);

function setup(t, openInTab) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const window = new EventTarget();
  const toaster = createToaster();
  const mount = t.mock.fn();
  const register = loadPage(
    openInTab,
    (url) => url,
    () => ({ deployToast: toaster.loading('正在加载页面…') }),
    mount,
    {},
    {},
    () => () => {},
    toaster.update,
    toaster.dismiss,
    window,
    { head: { appendChild() {} } },
    { now: () => Date.now() }
  );
  return { register, mount, window, toaster, messages: () => toaster.getState().toasts };
}

function finishDismissal(t) {
  t.mock.timers.tick(TIMING.closing);
  t.mock.timers.tick(TIMING.exit);
}

test('tools show one countdown until the last background tab is due to close', async (t) => {
  const closePortal = t.mock.fn();
  const closeStudent = t.mock.fn();
  const open = t.mock.fn((url) => {
    if (url.includes('portal.')) return { close: closePortal };
    return new Promise((resolve) => setTimeout(() => resolve({ close: closeStudent }), 1000));
  });
  const { register, mount, messages, toaster } = setup(t, open);
  const sounds = [];
  toaster.configure({ sound: (type) => sounds.push(type) });
  const ready = register();
  assert.equal(mount.mock.callCount(), 1);
  assert.equal(open.mock.callCount(), 2);
  for (const call of open.mock.calls) assert.deepEqual(call.arguments[1], { active: false });
  const handle = messages()[0].id;
  await Promise.resolve();
  t.mock.timers.tick(1000);
  await ready;
  assert.equal(messages().length, 1);
  assert.equal(messages()[0].id, handle);
  assert.equal(messages()[0].type, 'info');
  assert.equal(messages()[0].progress, 0);
  assert.equal(messages()[0].meta, '剩余 5 秒');
  t.mock.timers.tick(2500);
  assert.equal(messages()[0].progress, 0.5);
  assert.equal(messages()[0].meta, '剩余 3 秒');
  t.mock.timers.tick(1500);
  assert.equal(closePortal.mock.callCount(), 1);
  assert.equal(closeStudent.mock.callCount(), 0);
  assert.equal(messages()[0].meta, '剩余 1 秒');
  t.mock.timers.tick(1000);
  assert.equal(closeStudent.mock.callCount(), 1);
  assert.equal(messages()[0].progress, 1);
  assert.equal(messages()[0].meta, undefined);
  assert.deepEqual(sounds, ['loading', 'info']);
  t.mock.timers.tick(300);
  assert.equal(messages()[0].phase, 'closing');
  finishDismissal(t);
  assert.deepEqual(messages(), []);
});

test('tools identify the unavailable site and still close the other tab', async (t) => {
  const close = t.mock.fn();
  const { register, messages } = setup(t, async (url) => {
    if (url.includes('portal.')) throw new Error('blocked');
    return { close };
  });
  await register();
  assert.equal(messages()[0].type, 'warning');
  assert.equal(messages()[0].title, '未能确认信息门户已打开');
  assert.equal(messages()[0].progress, undefined);
  t.mock.timers.tick(5000);
  assert.equal(close.mock.callCount(), 1);
  assert.equal(messages()[0].type, 'warning');
});

test('tools skip the countdown when neither tab can be confirmed', async (t) => {
  const { register, messages } = setup(t, () => ({}));
  await register();
  assert.equal(messages()[0].title, '未能确认信息门户和学工系统已打开');
  assert.equal(messages()[0].progress, undefined);
  assert.equal(messages()[0].duration, 6000);
});

test('dismissing the countdown does not affect later notifications or tab cleanup', async (t) => {
  const close = t.mock.fn();
  const { register, toaster, messages } = setup(t, () => ({ close }));
  await register();
  t.mock.timers.tick(1000);
  toaster.dismiss(messages()[0].id);
  toaster.info('已复制教师工号', { duration: 0 });
  finishDismissal(t);
  t.mock.timers.tick(4000);
  assert.equal(close.mock.callCount(), 2);
  assert.equal(messages().length, 1);
  assert.equal(messages()[0].title, '已复制教师工号');
  assert.equal(messages()[0].progress, undefined);
});

test('leaving the page ends the countdown without cancelling tab cleanup', async (t) => {
  const close = t.mock.fn();
  const { register, window, messages } = setup(t, () => ({ close }));
  await register();
  t.mock.timers.tick(1000);
  window.dispatchEvent(new Event('pagehide'));
  assert.equal(messages()[0].phase, 'closing');
  finishDismissal(t);
  assert.deepEqual(messages(), []);
  t.mock.timers.tick(4000);
  assert.equal(close.mock.callCount(), 2);
});
