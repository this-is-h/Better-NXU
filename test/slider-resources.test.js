import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const gm = {};
document[globalThis.__MONKEY_WINDOW_KEY__] = { GM: gm };
const { fetchSliderAsset, SLIDER_ASSETS } = await import('../src/libraries/slider-resources.js');
const bytes = new TextEncoder().encode('static test asset').buffer;
const asset = {
  url: 'https://cdn.jsdelivr.net/npm/example@1.0.0/test.js',
  sha384: createHash('sha384').update(new Uint8Array(bytes)).digest('base64'),
};
const mirrored = { ...asset, fallbackUrl: 'https://unpkg.com/example@1.0.0/test.js' };
const response = { status: 200, response: bytes, responseHeaders: 'Content-Type: application/javascript' };
const signal = () => new AbortController().signal;

test('slider resources pin all runtime files and the model to versions and SHA384', () => {
  assert.deepEqual(Object.keys(SLIDER_ASSETS), ['runtime', 'module', 'wasm', 'model']);
  assert.deepEqual(
    Object.fromEntries(['runtime', 'module', 'wasm'].map((name) => [name, SLIDER_ASSETS[name].sha384])),
    {
      runtime: 'tNxIwEqSlcdvKtUte98AsccPbDKM958LBXB/+3BLS42TTihXHKTWgdqPqXI/lot8',
      module: 'L9olMNCg9w3FaNhr+m7EAeeiUpM5zy2Nlh6APnoogtFXjsL4ZZZRXlYhSVJc1r3j',
      wasm: 'bQJgW/bZhNOlc9KU45Zu0dyd0EFfNpkOZjfHyH/90dkZQSBBGkFTsAJaabSyYA4Z',
    }
  );
  for (const name of ['runtime', 'module', 'wasm']) {
    assert.ok(SLIDER_ASSETS[name].url.includes('onnxruntime-web@1.31.1/dist/'));
  }
  assert.ok(SLIDER_ASSETS.runtime.url.endsWith('/ort.wasm.min.js'));
  for (const descriptor of Object.values(SLIDER_ASSETS)) {
    assert.match(descriptor.url, /^https:\/\/cdn\.jsdelivr\.net\/npm\/[^/]+@\d+\.\d+\.\d+\//);
    assert.equal(descriptor.fallbackUrl, descriptor.url.replace('cdn.jsdelivr.net/npm/', 'unpkg.com/'));
    assert.equal(Buffer.from(descriptor.sha384, 'base64').length, 48);
  }
});

test('the pinned model matches the installed npm package and recovers from a corrupt primary copy', async () => {
  const { model } = SLIDER_ASSETS;
  const modelPath = new URL(
    '../model/slider.onnx.q8.onnx',
    import.meta.resolve('captcha-recognizer-js/src/core.js')
  );
  const original = await readFile(modelPath);
  const requests = [];
  gm.xmlHttpRequest = async (options) => {
    requests.push(options);
    const copy = original.buffer.slice(original.byteOffset, original.byteOffset + original.length);
    if (options.url === model.url) new Uint8Array(copy)[0] ^= 1;
    return { status: 200, response: copy };
  };
  const result = await fetchSliderAsset(model, signal());
  assert.ok(original.equals(new Uint8Array(result)));
  assert.deepEqual(
    requests.map(({ url }) => url),
    [model.url, model.fallbackUrl]
  );
  assert.ok(requests.every((options) => options.anonymous && options.responseType === 'arraybuffer'));
});

test('GM downloads original CDN bytes anonymously without using page fetch', async (t) => {
  t.mock.method(globalThis, 'fetch', () => {
    throw new Error('page fetch must not be used');
  });
  gm.xmlHttpRequest = async (options) => {
    assert.deepEqual(options, {
      method: 'GET',
      url: asset.url,
      responseType: 'arraybuffer',
      anonymous: true,
      timeout: 60000,
    });
    return response;
  };
  assert.equal(await fetchSliderAsset(asset, signal()), bytes);
});

test('HTML login responses, HTTP failures and invalid binary responses are rejected', async () => {
  for (const [overrides, expected] of [
    [{ status: 403 }, /HTTP 403/],
    [{ responseHeaders: 'Content-Type: text/html; charset=utf-8' }, /HTML/],
    [{ response: '<html>login</html>' }, /二进制/],
    [{ response: new ArrayBuffer(0) }, /二进制/],
  ]) {
    gm.xmlHttpRequest = async () => ({ ...response, ...overrides });
    await assert.rejects(fetchSliderAsset(asset, signal()), expected);
  }
});

test('tampered bytes fail integrity even if the response claims JavaScript', async () => {
  gm.xmlHttpRequest = async () => ({
    ...response,
    response: new TextEncoder().encode('<html>login</html>').buffer,
  });
  await assert.rejects(fetchSliderAsset(asset, signal()), /完整性校验失败/);
});

test('only verified fallback bytes are accepted after a network, HTTP, HTML or binary failure', async () => {
  for (const failure of [
    () => Promise.reject(new Error('network timeout')),
    () => ({ status: 503 }),
    () => ({ ...response, responseHeaders: 'Content-Type: text/html' }),
    () => ({ ...response, response: new ArrayBuffer(0) }),
  ]) {
    const requests = [];
    gm.xmlHttpRequest = async ({ url }) => {
      requests.push(url);
      return url === asset.url ? failure() : response;
    };
    assert.equal(await fetchSliderAsset(mirrored, signal()), bytes);
    assert.deepEqual(requests, [mirrored.url, mirrored.fallbackUrl]);
  }
});

test('two corrupt copies stop loading and identify the failed file', async () => {
  const requests = [];
  gm.xmlHttpRequest = async ({ url }) => {
    requests.push(url);
    return { ...response, response: new ArrayBuffer(bytes.byteLength) };
  };
  await assert.rejects(fetchSliderAsset(mirrored, signal()), /完整性校验失败.*test\.js/);
  assert.deepEqual(requests, [mirrored.url, mirrored.fallbackUrl]);
});

test('cancellation aborts the background request even when it never settles', async () => {
  const controller = new AbortController();
  let aborted = 0;
  const requests = [];
  gm.xmlHttpRequest = ({ url }) => {
    requests.push(url);
    return Object.assign(new Promise(() => {}), { abort: () => aborted++ });
  };
  const pending = fetchSliderAsset(mirrored, controller.signal);
  controller.abort(new Error('cancel test'));
  await assert.rejects(pending, /cancel test/);
  assert.equal(aborted, 1);
  assert.deepEqual(requests, [mirrored.url]);
});

test('missing GM API, rejected downloads and pre-cancelled work fail promptly', async () => {
  gm.xmlHttpRequest = undefined;
  await assert.rejects(fetchSliderAsset(asset, signal()), /不可用/);
  gm.xmlHttpRequest = async () => {
    throw new Error('network timeout');
  };
  await assert.rejects(fetchSliderAsset(asset, signal()), /network timeout/);
  const controller = new AbortController();
  controller.abort(new Error('already cancelled'));
  await assert.rejects(fetchSliderAsset(asset, controller.signal), /already cancelled/);
});
