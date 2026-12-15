import test from 'node:test';
import assert from 'node:assert/strict';
import { initContext, getContext, _resetContextForTest } from '../src/context.js';
import { isJwglSite } from '../src/utils/route-guards.js';
import { buildWebVpnUrl, JWGL_BACKUP_IPS } from '../src/utils/webvpn-url.js';

test('教务备用地址在直连和 WebVPN 下识别相同的主机与端口', (t) => {
  const originalLocation = globalThis.location;
  t.after(() => {
    globalThis.location = originalLocation;
    _resetContextForTest();
  });
  function matches(url) {
    globalThis.location = new URL(url);
    _resetContextForTest();
    return isJwglSite(initContext());
  }
  for (const ip of JWGL_BACKUP_IPS) {
    for (const port of [8080, 8081, 8082, 8083]) {
      const url = `http://${ip}:${port}/index.action`;
      assert.equal(matches(url), true);
      assert.equal(matches(buildWebVpnUrl(url)), true);
    }
    assert.equal(matches(`http://${ip}.example.com:8080/index.action`), false);
  }
  for (const url of ['http://202.201.128.38:8084/index.action', 'https://portal.nxu.edu.cn/index.action']) {
    assert.equal(matches(url), false);
    assert.equal(matches(buildWebVpnUrl(url)), false);
  }
  assert.equal(matches('https://jwgl.nxu.edu.cn/index.action'), true);
  assert.equal(matches(buildWebVpnUrl('https://jwgl.nxu.edu.cn/index.action')), true);
});

test('context accepts the exact JWGL IP across ports and rejects lookalike hosts', (t) => {
  const originalLocation = globalThis.location;
  t.after(() => {
    globalThis.location = originalLocation;
    _resetContextForTest();
  });
  for (const port of ['', ':80', ':8080', ':8081', ':8082', ':8083']) {
    globalThis.location = new URL(`http://202.201.128.234${port}/index.action`);
    _resetContextForTest();
    assert.equal(initContext().isJwglIp, true);
  }
  for (const host of ['202.201.128.234.example.com', 'prefix202.201.128.234.example.com']) {
    globalThis.location = new URL(`https://${host}/index.action`);
    _resetContextForTest();
    assert.equal(initContext().isJwglIp, false);
  }
});

test('context remains a startup snapshot until explicitly reset for tests', (t) => {
  const originalLocation = globalThis.location;
  t.after(() => {
    globalThis.location = originalLocation;
    _resetContextForTest();
  });
  _resetContextForTest();
  assert.throws(getContext, /尚未初始化/);
  globalThis.location = new URL('https://portal.nxu.edu.cn/index.html#/hall');
  const snapshot = initContext();
  globalThis.location = new URL('https://portal.nxu.edu.cn/another');
  assert.equal(initContext(), snapshot);
  assert.equal(getContext().path, '/index.html');
});
