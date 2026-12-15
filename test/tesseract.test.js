import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as flush } from 'node:timers/promises';
const calls = [];
const pageWindow = {
  Blob,
  URL,
  Tesseract: {
    createWorker: async (...args) => {
      calls.push(args);
      return { terminate() {} };
    },
  },
};
document.head = {};
document[globalThis.__MONKEY_WINDOW_KEY__] = {
  GM: { xmlHttpRequest: () => assert.fail('unexpected download') },
  unsafeWindow: pageWindow,
  GM_getResourceText: () => 'fixture runtime',
  GM_addElement: () => ({ remove() {} }),
};
const { createOcrWorker } = await import('../src/libraries/tesseract.js');
const { createLoginOcrWorker, createLocalOcrWorker } = await import('../src/libraries/tesseract-local.js');

test('OCR keeps worker and core on v7 and lets the runtime select SIMD support', async () => {
  await createOcrWorker();
  const [language, oem, options] = calls[0];
  assert.equal(language, 'eng');
  assert.equal(oem, 1);
  assert.equal(options.workerPath, 'https://unpkg.com/tesseract.js@7.0.0/dist/worker.min.js');
  assert.equal(options.corePath, 'https://unpkg.com/tesseract.js-core@7.0.0');
  assert.equal(options.langPath, 'https://unpkg.com/@tesseract.js-data/eng@1.0.0/4.0.0_best_int');
  await createOcrWorker('eng', 1, { corePath: 'https://fixture.example/core/', logger: () => {} });
  assert.equal(calls[1][2].corePath, 'https://fixture.example/core/');
  assert.equal(typeof calls[1][2].logger, 'function');
});

test('login OCR selects one supported core and keeps numeric settings local to attachments', async (t) => {
  const coreFiles = [];
  const parameters = [];
  const options = {
    loadAsset: async ({ url, fallbackUrl, sha384 }) => {
      assert.equal(fallbackUrl, url.replace('unpkg.com/', 'cdn.jsdelivr.net/npm/'));
      assert.equal(Buffer.from(sha384, 'base64').length, 48);
      if (url.endsWith('wasm.js')) coreFiles.push(url.split('/').at(-1));
      return new ArrayBuffer(1);
    },
    createWorker: async (_language, _mode, config) => {
      assert.equal(config.workerBlobURL, false);
      assert.equal(config.cacheMethod, 'none');
      assert.match(config.workerPath, /^blob:/);
      assert.match(config.corePath, /#\.js$/);
      return { setParameters: (values) => parameters.push(values), terminate() {} };
    },
  };
  const { signal } = new AbortController();
  for (const support of [[true], [false, true], [false, false]]) {
    const validate = t.mock.method(WebAssembly, 'validate', () => support.shift());
    const session = await createLoginOcrWorker(signal, options);
    session.dispose();
    validate.mock.restore();
    assert.equal(support.length, 0);
  }
  assert.deepEqual(parameters, []);
  const local = await createLocalOcrWorker(signal, options);
  local.dispose();
  assert.deepEqual(parameters, [{ tessedit_char_whitelist: '0123456789', tessedit_pageseg_mode: '7' }]);
  assert.deepEqual(coreFiles, [
    'tesseract-core-relaxedsimd-lstm.wasm.js',
    'tesseract-core-simd-lstm.wasm.js',
    'tesseract-core-lstm.wasm.js',
    'tesseract-core-lstm.wasm.js',
  ]);
});

test('login timeouts release active and late workers and stop progress updates', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const stage of ['initialize', 'recognize']) {
    const pending = Promise.withResolvers();
    const terminated = t.mock.fn();
    const worker = { terminate: terminated, recognize: () => pending.promise };
    const logger = t.mock.fn();
    let log;
    const task = createLoginOcrWorker(new AbortController().signal, {
      loadAsset: async () => new ArrayBuffer(1),
      logger,
      createWorker: async (_language, _mode, options) => {
        log = options.logger;
        return stage === 'initialize' ? pending.promise : worker;
      },
    });
    await flush();
    if (stage === 'initialize') {
      const rejected = assert.rejects(task, /组件加载超时/);
      t.mock.timers.tick(45000);
      await rejected;
      pending.resolve(worker);
    } else {
      const session = await task;
      const rejected = assert.rejects(session.recognize({}), /识别超时/);
      t.mock.timers.tick(30000);
      await rejected;
      session.dispose();
      pending.resolve({});
    }
    await flush();
    log({ status: 'initializing api', progress: 1 });
    assert.equal(logger.mock.callCount(), 0);
    assert.equal(terminated.mock.callCount(), 1);
  }
});
