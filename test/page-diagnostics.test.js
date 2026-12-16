import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { readFileSync } from 'node:fs';
import { waitForLoginControl } from '../src/sites/sysaq/auth/wait-for-login-control.js';
import { buildWebVpnUrl } from '../src/utils/webvpn-url.js';

function loadPage(path, dependencies) {
  const source = readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
  const logs = [];
  const imports = {
    MyConsole: () => (message, detail, level) => logs.push({ message, detail, level }),
    ...dependencies,
  };
  const register = new Function(
    ...Object.keys(imports),
    source
      .replace(/^import[\s\S]*?from\s+(['"])[^'"]+\1;?\r?\n/gm, '')
      .replace('export async function register', 'async function register') + '\nreturn register;'
  )(...Object.values(imports));
  return { register, logs };
}

function laboratoryPage(t, name, webvpn = true) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const original = { window, document, MutationObserver: globalThis.MutationObserver };
  const entry = name === 'login';
  const direct = 'https://sysaq.nxu.edu.cn/lab-platform/' + (entry ? '' : 'login') + '?from=portal#top';
  const href = webvpn ? buildWebVpnUrl(direct) : direct;
  const view = Object.assign(new EventTarget(), { location: new URL(href), navigation: new EventTarget() });
  const controls = [{ textContent: '帮助' }];
  const links = [];
  const doc = Object.assign(new EventTarget(), {
    documentElement: {},
    querySelectorAll: (selector) => (selector === 'a' && entry ? links : controls),
  });
  Object.assign(globalThis, { window: view, document: doc });
  t.after(() => Object.assign(globalThis, original));
  let observer;
  globalThis.MutationObserver = class {
    constructor(callback) {
      this.callback = callback;
    }
    observe(root, options) {
      assert.equal(root, document.documentElement);
      assert.ok(options.subtree && options.childList && options.characterData);
      observer = this;
    }
    disconnect() {
      observer = null;
    }
  };
  const clicks = [];
  const toast = t.mock.fn();
  const dependencies = {
    waitForLoginControl,
    installNotification: () => {},
    toast,
    simulateClick: (element) => clicks.push(element),
  };
  const auth = loadPage('sites/sysaq/pages/auth.page.js', dependencies);
  const page = entry
    ? loadPage('sites/sysaq/pages/login.page.js', {
        ...dependencies,
        registerAuth: auth.register,
      })
    : auth;
  t.after(() => {
    assert.ok(!observer);
    assert.equal(getEventListeners(view, 'pagehide').length, 0);
    assert.equal(getEventListeners(view.navigation, 'currententrychange').length, 0);
    assert.equal(getEventListeners(doc, 'input').length, 0);
    assert.equal(getEventListeners(doc, 'click').length, 0);
  });
  return { ...page, href, controls, links, clicks, toast, changed: () => observer?.callback() };
}

for (const name of ['login', 'auth']) {
  const label = name === 'login' ? '点击登录' : '统一身份认证登录';

  test('实验室平台直连页面立即处理已就绪的' + label, async (t) => {
    const page = laboratoryPage(t, name, false);
    const control = { textContent: label, closest: () => null };
    page.controls.push(control);
    await page.register();
    assert.equal(page.toast.mock.callCount(), 1);
    if (name === 'login') assert.equal(window.location.pathname, '/lab-platform/login');
    else assert.deepEqual(page.clicks, [control]);
  });

  test('实验室平台 WebVPN 等待' + label + '插入、显示文字并启用，只操作一次', async (t) => {
    const page = laboratoryPage(t, name);
    const task = page.register();
    const control = { textContent: '', closest: () => control };
    page.controls.push(control);
    page.changed();
    control.textContent = [...label].join(' ');
    page.changed();
    await new Promise(setImmediate);
    assert.equal(page.toast.mock.callCount(), 0);
    assert.equal(window.location.href, page.href);
    assert.equal(page.clicks.length, 0);
    control.closest = () => null;
    page.changed();
    await task;
    page.changed();
    t.mock.timers.tick(15000);
    assert.equal(page.toast.mock.callCount(), 1);
    assert.ok(!page.logs.some(({ level }) => level === 'warn'));
    if (name === 'login') assert.equal(window.location.href, page.href.replace('/?from', '/login?from'));
    else assert.deepEqual(page.clicks, [control]);
  });

  test('实验室平台等待' + label + '满 15 秒后才提示手动登录', async (t) => {
    const page = laboratoryPage(t, name);
    const task = page.register();
    t.mock.timers.tick(14999);
    assert.ok(!page.logs.some(({ level }) => level === 'warn'));
    t.mock.timers.tick(1);
    await task;
    const warnings = page.logs.filter(({ level }) => level === 'warn');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0].message, /未找到.*停止.*手动登录/);
    assert.equal(page.toast.mock.callCount(), 0);
    assert.equal(page.clicks.length, 0);
    assert.equal(window.location.href, page.href);
  });
}

for (const webvpn of [false, true]) {
  const source = webvpn ? 'WebVPN' : '直连';
  test('实验室平台' + source + '首页直接显示登录按钮时进入平台认证页', async (t) => {
    const page = laboratoryPage(t, 'login', webvpn);
    window.location.href = page.href.replace('/lab-platform/', '/');
    page.controls.push({ textContent: '点击登录', closest: () => null });
    await page.register();
    assert.equal(window.location.href, page.href.replace('/?from', '/login?from'));
    assert.equal(page.toast.mock.callCount(), 1);
  });

  test('实验室平台' + source + '首页切换到入口页后继续等待登录按钮', async (t) => {
    const page = laboratoryPage(t, 'login', webvpn);
    window.location.href = page.href.replace('/lab-platform/', '/');
    const task = page.register();
    window.location.href = page.href;
    page.changed();
    page.controls.push({ textContent: '点击登录', closest: () => null });
    page.changed();
    await task;
    assert.equal(window.location.href, page.href.replace('/?from', '/login?from'));
  });
}

test('实验室平台首页在同一文档进入认证页时只点击一次统一认证链接', async (t) => {
  const page = laboratoryPage(t, 'login');
  window.location.href = page.href.replace('/lab-platform/', '/');
  const task = page.register();
  window.location.href = page.href.replace('/?from', '/login?from');
  window.navigation.dispatchEvent(new Event('currententrychange'));
  await new Promise(setImmediate);
  const link = { textContent: '统一身份认证登录', closest: () => null };
  page.links.push(link);
  page.changed();
  await task;
  assert.deepEqual(page.clicks, [link]);
  assert.equal(page.toast.mock.callCount(), 1);
});

test('实验室平台首页切换到其他代理站点时停止等待', async (t) => {
  const page = laboratoryPage(t, 'login');
  window.location.href = page.href.replace('/lab-platform/', '/');
  const task = page.register();
  const destination = buildWebVpnUrl('https://portal.nxu.edu.cn/lab-platform/');
  window.location.href = destination;
  page.controls.push({ textContent: '点击登录', closest: () => null });
  page.changed();
  await task;
  assert.equal(window.location.href, destination);
  assert.equal(page.toast.mock.callCount(), 0);
});

test('实验室平台登录按钮出现后立即切换路径时保留新地址', async (t) => {
  const page = laboratoryPage(t, 'login');
  const task = page.register();
  page.controls.push({ textContent: '点击登录', closest: () => null });
  page.changed();
  window.location.pathname += 'other';
  const destination = window.location.href;
  await task;
  assert.equal(window.location.href, destination);
  assert.equal(page.toast.mock.callCount(), 0);
});

for (const action of ['pagehide', 'navigation', 'click', 'input']) {
  test('实验室平台等待期间停止自动认证 ' + action, async (t) => {
    const page = laboratoryPage(t, 'auth');
    const task = page.register();
    if (action === 'pagehide') window.dispatchEvent(new Event('pagehide'));
    else if (action === 'navigation') window.location.pathname += '/other';
    else {
      const target = { closest: () => ({ textContent: action === 'click' ? '手动登录' : '' }) };
      getEventListeners(document, action)[0]({ type: action, isTrusted: true, target });
    }
    page.controls.push({ textContent: '统一身份认证登录', closest: () => null });
    page.changed();
    t.mock.timers.tick(15000);
    await task;
    assert.equal(page.clicks.length, 0);
    assert.equal(page.toast.mock.callCount(), 0);
    assert.ok(!page.logs.some(({ level }) => level === 'warn'));
  });
}

test('disabled automatic actions explain the setting and preserve manual operation', async () => {
  for (const [path, setting, extra] of [
    [
      'sites/webvpn/pages/failed.page.js',
      'WebVPN.autoClose',
      { closeCurrentTab: () => assert.fail('must not close') },
    ],
    [
      'sites/ids/pages/re-auth.page.js',
      'WebVPN.autoReLogin',
      {
        grantedUnsafeWindow: {},
        window: {},
        getContext: () => ({}),
        isTrustedIdsContext: () => true,
        installNotification: () => {},
        toast: () => assert.fail('must not authenticate'),
      },
    ],
    ['sites/jwgl/pages/home.page.js', 'Jwgl.customMenu', {}],
  ]) {
    const page = loadPage(path, { getGMValue: () => (setting === 'Jwgl.customMenu' ? [] : false), ...extra });
    await page.register();
    assert.ok(page.logs.some(({ message, level }) => level === 'info' && message.includes(setting)));
    assert.ok(!page.logs.some(({ level }) => level === 'error'));
  }
});
