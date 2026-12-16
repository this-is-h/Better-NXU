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

test('首个可用 IP 立即切换全部卡片，其余 IP 继续检测并分别更新状态', async (t) => {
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
  assert.equal(picker.checking.value, true);
  assert.deepEqual(Object.values(picker.ipStatuses.value), Array(ips.length).fill('checking'));
  assert.deepEqual(calls.map(({ url }) => parseWebVpnContext(url).realHost).sort(), [...ips].sort());
  for (const { url, options } of calls) {
    assert.match(url, /^https:\/\/webvpn\.nxu\.edu\.cn\/http-8080\/[a-f0-9]+\/index\.action$/);
    assert.equal(options.cache, 'no-store');
    assert.equal(options.mode, 'same-origin');
    assert.equal(options.redirect, 'follow');
  }
  const winnerIp = ips[3];
  const winner = calls.find(({ url }) => parseWebVpnContext(url).realHost === winnerIp);
  winner.resolve({ ok: true, url: winner.url.replace('index.action', 'login.action') });
  await new Promise(setImmediate);
  assert.equal(picker.status.value, 'available');
  assert.equal(picker.checking.value, true);
  assert.equal(picker.ipStatuses.value[winnerIp], 'available');
  assert.equal(picker.ipStatuses.value[ips[0]], 'checking');
  checkCards(picker, winnerIp);

  for (const call of calls.filter((call) => call !== winner)) {
    const ok = parseWebVpnContext(call.url).realHost === ips[0];
    assert.equal(call.options.signal.aborted, false);
    call.resolve({ ok, url: call.url });
  }
  await pending;
  assert.equal(picker.checking.value, false);
  assert.equal(ding.getState().toasts.length, 0);
  checkCards(picker, winnerIp);
  assert.deepEqual(
    ips.map((ip) => picker.ipStatuses.value[ip]),
    ['available', 'unavailable', 'unavailable', 'available', 'unavailable']
  );
});

test('失败页、认证页、端口不匹配、HTTP 错误和网络错误均保留默认卡片', async (t) => {
  const { picker, calls } = setup(t);
  const pending = picker.detect();
  calls[0].resolve({ ok: true, url: WEBVPN_BASE + '/wengine-vpn/failed?reason=timeout' });
  calls[1].resolve({ ok: true, url: buildWebVpnUrl('https://ids.nxu.edu.cn/authserver/login') });
  calls[2].resolve({ ok: true, url: calls[2].url.replace('/http-8080/', '/http-8081/') });
  calls[3].resolve({ ok: false, url: calls[3].url });
  calls[4].reject(new TypeError('网络错误'));
  await pending;
  checkCards(picker, DEFAULT_JWGL_BACKUP_IP);
  assert.equal(picker.status.value, 'failed');
  assert.deepEqual(Object.values(picker.ipStatuses.value), Array(ips.length).fill('unavailable'));
  assert.equal(ding.getState().toasts.length, 0);
});

test('手动选择后继续更新各 IP 状态，下一轮重新检测时恢复自动选择', async (t) => {
  const { picker, calls } = setup(t);
  const pending = picker.detect();
  picker.selectIp('202.201.128.235');
  checkCards(picker, ips[4]);
  assert.equal(picker.checking.value, true);
  for (const [index, call] of calls.entries()) {
    assert.equal(call.options.signal.aborted, false);
    call.resolve({ ok: index === 0, url: call.url });
  }
  await pending;
  assert.equal(picker.status.value, 'manual');
  assert.equal(picker.ipStatuses.value[ips[0]], 'available');
  assert.equal(picker.ipStatuses.value[ips[4]], 'unavailable');
  checkCards(picker, '202.201.128.235');
  for (const ip of ips) {
    picker.selectIp(ip);
    checkCards(picker, ip);
  }
  picker.selectIp('unknown.example');
  checkCards(picker, ips.at(-1));
  assert.equal(currentToast().type, 'warning');
  assert.match(currentToast().title, /连通性检测未通过/);

  const retry = picker.detect();
  assert.deepEqual(Object.values(picker.ipStatuses.value), Array(ips.length).fill('checking'));
  const winner = calls.at(-1);
  for (const call of calls.slice(ips.length)) {
    call.resolve({ ok: call === winner, url: call.url });
  }
  await retry;
  assert.equal(picker.status.value, 'available');
  assert.equal(picker.ipStatuses.value[ips[0]], 'unavailable');
  assert.equal(picker.ipStatuses.value[ips[4]], 'available');
  checkCards(picker, parseWebVpnContext(winner.url).realHost);
});

test('超时后沿用上次选择，组件销毁时取消所有请求', async (t) => {
  const { picker, calls, scope } = setup(t);
  picker.selectIp('202.201.128.39');
  const pending = picker.detect();
  t.mock.timers.tick(3000);
  await pending;
  assert.equal(picker.status.value, 'failed');
  assert.equal(picker.checking.value, false);
  assert.deepEqual(Object.values(picker.ipStatuses.value), Array(ips.length).fill('unavailable'));
  checkCards(picker, '202.201.128.39');
  assert.ok(calls.every(({ options }) => options.signal.aborted));

  const retry = picker.detect();
  scope.stop();
  calls.at(-1).resolve({ ok: true, url: calls.at(-1).url });
  await retry;
  assert.ok(calls.every(({ options }) => options.signal.aborted));
  assert.deepEqual(Object.values(picker.ipStatuses.value), Array(ips.length).fill('checking'));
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
  await new Promise(setImmediate);
  assert.equal(currentToast().type, 'loading');
  for (const call of calls.slice(0, -1)) call.reject(new TypeError('网络错误'));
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

test('重新检测期间手动选择的提示会保留，组件卸载后清理提示', async (t) => {
  const { picker, calls, scope } = setup(t);
  const pending = picker.detect({ notify: true });
  picker.selectIp(ips[1]);
  calls[0].resolve({ ok: true, url: calls[0].url });
  t.mock.timers.tick(3000);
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
