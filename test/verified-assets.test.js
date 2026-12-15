import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setImmediate as flush } from 'node:timers/promises';

const gm = {};
const page = {};
document[globalThis.__MONKEY_WINDOW_KEY__] = { GM: gm, unsafeWindow: page };
const { loadVerifiedAssets, fetchVerifiedAsset } = await import('../src/libraries/verified-assets.js');
const bytes = (text) => new TextEncoder().encode(text).buffer;
const response = (text) => ({ status: 200, response: bytes(text) });

function asset(filename) {
  return {
    url: `https://assets.example/${filename}`,
    fallbackUrl: `https://mirror.example/${filename}`,
    sha384: createHash('sha384').update(filename).digest('base64'),
  };
}

const assets = { model: asset('sample.bin'), core: asset('sample.js') };

function setup() {
  const requests = [];
  const stored = new Map();
  const progress = [];
  const controller = new AbortController();
  const cache = {
    match: async (url) => stored.get(url)?.clone(),
    put: async (url, value) => stored.set(url, value),
  };
  page.location = { origin: 'https://site.example' };
  page.caches = { open: async () => cache };
  gm.xmlHttpRequest = async ({ url }) => {
    requests.push(url);
    return response(url.split('/').at(-1));
  };
  const load = (files = assets) =>
    loadVerifiedAssets(files, controller.signal, {
      group: 'demo',
      label: '文字识别',
      loadAsset: (file, signal, report) => fetchVerifiedAsset(file, '资源', signal, report),
      onProgress: (patch) => progress.push(patch),
    });
  return { load, requests, stored, progress, controller, cache };
}

test('verified cache survives buffer transfer, revalidates each file and isolates origins', async () => {
  const { load, requests, stored, progress } = setup();
  const first = await load();
  assert.equal(requests.length, 2);
  assert.equal(stored.size, 2);
  assert.ok(progress.some(({ title }) => title.includes('模型和组件')));
  assert.ok(progress.some(({ title }) => title.includes('校验文字识别资源')));
  structuredClone(first.model, { transfer: [first.model] });
  assert.equal(first.model.byteLength, 0);
  progress.length = requests.length = 0;
  const again = await load();
  assert.deepEqual(again.model, bytes('sample.bin'));
  assert.deepEqual(requests, []);
  assert.equal(progress.at(-1).meta, '已使用缓存');
  assert.ok(progress.every(({ title }) => !title.includes('下载')));

  stored.set('https://site.example/.better-nxu/demo/model', new Response('corrupt'));
  assert.deepEqual(await load(), again);
  assert.deepEqual(requests, [assets.model.url]);
  assert.equal(progress.at(-1).meta, '已从缓存读取 1/2 项');
  requests.length = 0;
  const updated = { ...assets, core: asset('next.js') };
  assert.deepEqual((await load(updated)).core, bytes('next.js'));
  await load(updated);
  assert.deepEqual(requests, [updated.core.url]);
  assert.equal(stored.size, 2);

  page.location.origin = 'https://other.example';
  await load(updated);
  assert.equal(stored.size, 4);
});

test('unavailable storage, read errors and quota failures allow verified downloads', async () => {
  for (const failure of ['disabled', 'open', 'read', 'write']) {
    const { load, cache, requests, progress } = setup();
    const fail = () => Promise.reject(new Error(failure));
    if (failure === 'disabled') delete page.caches;
    if (failure === 'open') page.caches.open = fail;
    if (failure === 'read') cache.match = fail;
    if (failure === 'write') cache.put = fail;
    const result = await load();
    assert.deepEqual(result.model, bytes('sample.bin'));
    assert.equal(requests.length, 2);
    assert.notEqual(progress.at(-1).meta, '已使用缓存');
    assert.equal(progress.at(-1).meta, '缓存不可用');
  }
});

test('a stalled cache lookup times out or cancels without starting late downloads', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const cancel of [false, true]) {
    const { load, cache, requests, progress, controller } = setup();
    const lookup = Promise.withResolvers();
    cache.match = () => lookup.promise;
    const task = load();
    await flush();
    assert.equal(requests.length, 0);
    if (cancel) {
      controller.abort();
      await assert.rejects(task, { name: 'AbortError' });
    } else {
      t.mock.timers.tick(1500);
      await task;
    }
    const count = progress.length;
    lookup.resolve(null);
    await flush();
    assert.equal(progress.length, count);
    assert.equal(requests.length, cancel ? 0 : 2);
  }
});

test('only a verified copy is stored and delayed progress cannot replace a completed task', async () => {
  const { load, stored, progress } = setup();
  const files = { model: assets.model };
  let allowMirror = false;
  let onprogress;
  gm.xmlHttpRequest = async (options) => {
    onprogress = options.onprogress;
    onprogress({ loaded: 500000, total: 1000000 });
    onprogress({ loaded: 600000, total: 0 });
    return response(allowMirror && options.url === assets.model.fallbackUrl ? 'sample.bin' : 'invalid');
  };
  await assert.rejects(load(files), { filename: 'sample.bin', resourceDetail: 'sample.bin 完整性校验失败' });
  assert.equal(stored.size, 0);
  assert.ok(progress.some(({ title }) => title.includes('备用地址')));
  assert.ok(progress.some(({ progress, meta }) => progress === 0.5 && meta === '已接收 0.5 MB'));
  allowMirror = true;
  await load(files);
  assert.equal(stored.size, 1);
  const count = progress.length;
  onprogress({ loaded: 1000000, total: 1000000 });
  assert.equal(progress.length, count);
  assert.equal(progress.at(-1).progress, null);
});
