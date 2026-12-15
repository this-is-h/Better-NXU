import test from 'node:test';
import assert from 'node:assert/strict';
import { TIMING, toast as ding } from '@yusufceng1z/ding';
import { buildWebVpnUrl, parseWebVpnContext, WEBVPN_BASE } from '../src/utils/webvpn-url.js';
import { DEFAULT_JWGL_BACKUP_IP } from '../src/utils/jwgl-backup.js';
import { PORTAL_CARDS } from '../src/sites/portal/components/portal-cards.js';

document.createElement = () => ({});
const { effectScope } = await import('vue');
const { useCourseGrab } = await import('../src/sites/webvpn/components/home/use-course-grab.js');
const ips = ['202.201.128.38', '202.201.128.39', '202.201.128.232', '202.201.128.234', '202.201.128.235'];

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  t.after(() => {
    ding.dismiss(undefined, { immediate: true });
    t.mock.timers.tick(TIMING.exit);
  });
  const scope = effectScope();
  t.after(() => scope.stop());
  const calls = [];
  t.mock.method(window, 'fetch', (url, options) => {
    const { promise, resolve, reject } = Promise.withResolvers();
    calls.push({ url, options, resolve, reject });
    return promise;
  });
  const picker = scope.run(useCourseGrab);
  return { picker, calls, scope };
}

function checkCards(picker, ip) {
  const links = picker.cards.value.map((card) => card.href);
  const campus = [8080, 8081, 8082, 8083].map((port) => `http://${ip}:${port}`);
  assert.equal(picker.selectedIp.value, ip);
  assert.deepEqual(links.slice(0, 4), campus);
  assert.deepEqual(
    links.slice(4),
    campus.map((url) => buildWebVpnUrl(`${url}/index.action`))
  );
}

test('首页和门户先显示默认 IP，五个 WebVPN 入口并行检测，首个成功响应切换全部卡片', async (t) => {
  const { picker, calls } = setup(t);
  checkCards(picker, DEFAULT_JWGL_BACKUP_IP);
  const portal = PORTAL_CARDS.find((group) => group.id === 'betternxu-h-jwgl');
  assert.deepEqual(
    portal.items.slice(1).map((item) => item.url),
    picker.cards.value.slice(0, 4).map((card) => card.href)
  );

  const pending = picker.detect();
  await picker.detect();
  assert.equal(ding.getState().toasts.length, 0);
  assert.equal(picker.status.value, 'checking');
  assert.deepEqual(calls.map(({ url }) => parseWebVpnContext(url).realHost).sort(), [...ips].sort());
  for (const { url, options } of calls) {
    assert.match(url, /^https:\/\/webvpn\.nxu\.edu\.cn\/http-8080\/[a-f0-9]+\/index\.action$/);
    assert.equal(options.cache, 'no-store');
    assert.equal(options.mode, 'same-origin');
    assert.equal(options.redirect, 'follow');
  }
  const winner = calls.find(({ url }) => parseWebVpnContext(url).realHost === '202.201.128.234');
  winner.resolve({ ok: true, url: winner.url.replace('index.action', 'login.action') });
  await pending;
  assert.equal(picker.status.value, 'available');
  assert.equal(ding.getState().toasts.length, 0);
  checkCards(picker, '202.201.128.234');
  assert.ok(calls.every((call) => call === winner || call.options.signal.aborted));
});

test('失败页、认证页、其他主机、HTTP 错误和网络错误均保留默认卡片', async (t) => {
  const { picker, calls } = setup(t);
  const pending = picker.detect();
  calls[0].resolve({ ok: true, url: WEBVPN_BASE + '/wengine-vpn/failed?reason=timeout' });
  calls[1].resolve({ ok: true, url: buildWebVpnUrl('https://ids.nxu.edu.cn/authserver/login') });
  calls[2].resolve({ ok: true, url: calls[1].url });
  calls[3].resolve({ ok: false, url: calls[3].url });
  calls[4].reject(new TypeError('网络错误'));
  await pending;
  checkCards(picker, DEFAULT_JWGL_BACKUP_IP);
  assert.equal(picker.status.value, 'failed');
  assert.equal(ding.getState().toasts.length, 0);
});

test('手动选择立即取消检测，迟到的响应无法修改当前 IP，再次检测可以切换', async (t) => {
  const { picker, calls } = setup(t);
  const pending = picker.detect();
  picker.selectIp('202.201.128.235');
  assert.ok(calls.every(({ options }) => options.signal.aborted));
  calls[0].resolve({ ok: true, url: calls[0].url });
  await pending;
  assert.equal(picker.status.value, 'manual');
  checkCards(picker, '202.201.128.235');
  for (const ip of ips) {
    picker.selectIp(ip);
    checkCards(picker, ip);
  }
  picker.selectIp('unknown.example');
  checkCards(picker, ips.at(-1));

  const retry = picker.detect();
  const winner = calls.at(-2);
  winner.resolve({ ok: true, url: winner.url });
  await retry;
  assert.equal(picker.status.value, 'available');
  checkCards(picker, parseWebVpnContext(winner.url).realHost);
});

test('超时后沿用上次选择，组件销毁时取消所有请求', async (t) => {
  const { picker, calls, scope } = setup(t);
  picker.selectIp('202.201.128.39');
  const pending = picker.detect();
  t.mock.timers.tick(3000);
  await pending;
  assert.equal(picker.status.value, 'failed');
  checkCards(picker, '202.201.128.39');
  assert.ok(calls.every(({ options }) => options.signal.aborted));

  const retry = picker.detect();
  scope.stop();
  await retry;
  assert.ok(calls.every(({ options }) => options.signal.aborted));
});

function currentToast() {
  const { toasts } = ding.getState();
  assert.equal(toasts.length, 1);
  return toasts[0];
}

test('手动选择、连续切换和再次选择当前 IP 都提示实际使用的地址', (t) => {
  const { picker } = setup(t);
  for (const ip of [ips[0], ips[1], ips[1], ips[3]]) {
    picker.selectIp(ip);
    checkCards(picker, ip);
    const notice = currentToast();
    assert.ok(notice.title.includes('抢课 IP') && notice.title.includes(ip));
    assert.ok(notice.duration > 0);
  }
  picker.selectIp('unknown.example');
  assert.ok(currentToast().title.includes(ips[3]));
  t.mock.timers.tick(TIMING.openDelay);
  t.mock.timers.tick(currentToast().duration);
  assert.equal(currentToast().phase, 'closing');
  picker.selectIp(ips[3]);
  assert.equal(currentToast().phase, 'open');
  assert.ok(currentToast().title.includes(ips[3]));
});

test('重新检测在同一条提示中显示进度和成功结果，检测失败时显示保留的 IP', async (t) => {
  const { picker, calls } = setup(t);
  const pending = picker.detect({ notify: true });
  const loading = currentToast();
  assert.equal(loading.type, 'loading');
  assert.match(loading.title, /正在检测.*抢课 IP/);
  const winner = calls.at(-1);
  winner.resolve({ ok: true, url: winner.url });
  await pending;
  const success = currentToast();
  assert.equal(success.id, loading.id);
  assert.equal(success.type, 'success');
  assert.ok(success.title.includes(picker.selectedIp.value));
  assert.ok(success.duration > 0);

  const retry = picker.detect({ notify: true });
  const retryId = currentToast().id;
  t.mock.timers.tick(3000);
  await retry;
  const warning = currentToast();
  assert.equal(warning.id, retryId);
  assert.equal(warning.type, 'warning');
  assert.match(warning.title, /检测失败.*继续使用/);
  assert.ok(warning.title.includes(parseWebVpnContext(winner.url).realHost));
  assert.ok(warning.duration > 0);
});

test('重新检测时手动切换会取代进度提示，组件卸载后清理提示', async (t) => {
  const { picker, calls, scope } = setup(t);
  const pending = picker.detect({ notify: true });
  picker.selectIp(ips[1]);
  calls[0].resolve({ ok: true, url: calls[0].url });
  await pending;
  const notice = currentToast();
  assert.ok(notice.title.includes(ips[1]));
  assert.ok(notice.duration > 0);
  assert.ok(['enter', 'open'].includes(notice.phase));

  const retry = picker.detect({ notify: true });
  assert.equal(currentToast().type, 'loading');
  scope.stop();
  await retry;
  t.mock.timers.tick(TIMING.closing);
  t.mock.timers.tick(TIMING.exit);
  assert.equal(ding.getState().toasts.length, 0);
});
