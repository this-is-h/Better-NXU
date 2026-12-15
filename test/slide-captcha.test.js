import test from 'node:test';
import assert from 'node:assert/strict';
import { toast as ding } from '@yusufceng1z/ding';

function installToastStub(calls) {
  ding.show = (type, message, { duration }) => {
    calls.push(['create', type, message, duration]);
    return 'fixture-toast';
  };
  ding.dismiss = (handle) => {
    calls.push(['remove', handle]);
  };
  ding.update = (handle, patch) => calls.push(['update', handle, patch]);
}

const originalDocument = globalThis.document;
const originalWindow = globalThis.window;
const originalCreateToast = ding.show;
const originalRemoveToast = ding.dismiss;
const originalUpdateToast = ding.update;
const lifecycle = new EventTarget();
globalThis.addEventListener = lifecycle.addEventListener.bind(lifecycle);
globalThis.removeEventListener = lifecycle.removeEventListener.bind(lifecycle);

test.afterEach(() => {
  globalThis.document = originalDocument;
  globalThis.window = originalWindow;
  ding.show = originalCreateToast;
  ding.dismiss = originalRemoveToast;
  ding.update = originalUpdateToast;
});

test('isSliderCaptchaPresent detects visible, non-empty sliderDiv', async () => {
  globalThis.document = {
    querySelector: () => ({ offsetParent: {}, innerHTML: '<canvas></canvas>' }),
    querySelectorAll: () => [],
  };
  const { isSliderCaptchaPresent } = await import('../src/sites/ids/auth/slide-captcha.js');
  assert.equal(isSliderCaptchaPresent(), true);
});

test('isSliderCaptchaPresent returns false when slider is hidden or empty', async () => {
  globalThis.document = {
    querySelector: () => ({ offsetParent: null, innerHTML: '' }),
    querySelectorAll: () => [],
  };
  const { isSliderCaptchaPresent } = await import('../src/sites/ids/auth/slide-captcha.js');
  assert.equal(isSliderCaptchaPresent(), false);
});

test('solveIdsSliderCaptcha skips quietly when no slider is present', async () => {
  globalThis.document = {
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const { solveIdsSliderCaptcha } = await import('../src/sites/ids/auth/slide-captcha.js');
  const calls = [];
  installToastStub(calls);
  const result = await solveIdsSliderCaptcha();
  assert.equal(result, false);
  // 未出现滑块：静默跳过，不弹任何 toast。
  assert.deepEqual(calls, []);
});

test('waitForSliderElements resolves when canvas pair and slider are present', async () => {
  globalThis.document = {
    querySelector: (selector) =>
      selector.startsWith('#sliderDiv > div.sliderContainer') ? { tag: 'slider' } : null,
    querySelectorAll: () => [{ tag: 'bg' }, { tag: 'piece' }],
  };
  const { waitForSliderElements } = await import('../src/sites/ids/auth/slide-captcha.js');
  const els = await waitForSliderElements(50);
  assert.equal(els.bgImg.tag, 'bg');
  assert.equal(els.pieceImg.tag, 'piece');
  assert.equal(els.slider.tag, 'slider');
});

test('waitForSliderElements throws after timeout when elements never appear', async () => {
  globalThis.document = {
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const { waitForSliderElements } = await import('../src/sites/ids/auth/slide-captcha.js');
  await assert.rejects(waitForSliderElements(60), /滑块验证码元素等待超时/);
});

test('solveIdsSliderCaptcha surfaces an error toast when elements never appear', async () => {
  // 滑块容器可见，但 canvas/slider 元素始终不出现 → waitForSliderElements 超时抛错进 catch。
  globalThis.document = {
    querySelector: (selector) => {
      if (selector.startsWith('#sliderDiv, #sliderCaptchaDiv')) {
        return { offsetParent: {}, innerHTML: '<canvas></canvas>' };
      }
      return null;
    },
    querySelectorAll: () => [],
  };
  const { solveIdsSliderCaptcha } = await import('../src/sites/ids/auth/slide-captcha.js');
  const calls = [];
  installToastStub(calls);
  const result = await solveIdsSliderCaptcha();
  assert.equal(result, false);
  assertImageFailure(calls);
});

test('solveIdsSliderCaptcha degrades when display canvas has invalid size', async () => {
  // 展示位图 canvas（canvas[1]）width/height 属性无效（0）→ 无法确定展示坐标系，
  // 必须在识别器加载（15MB 模型下载）之前快速失败。
  const pieceCanvas = { tag: 'piece', width: 0, height: 0 };
  globalThis.document = {
    querySelector: (selector) => {
      if (selector.startsWith('#sliderDiv, #sliderCaptchaDiv')) {
        return { offsetParent: {}, innerHTML: '<canvas></canvas>' };
      }
      if (selector.startsWith('#sliderDiv > div.sliderContainer')) return { tag: 'slider' };
      return null;
    },
    querySelectorAll: () => [{ tag: 'bg' }, pieceCanvas],
  };
  const { solveIdsSliderCaptcha } = await import('../src/sites/ids/auth/slide-captcha.js');
  const calls = [];
  installToastStub(calls);
  const result = await solveIdsSliderCaptcha();
  assert.equal(result, false);
  assertImageFailure(calls);
});

function assertImageFailure(calls) {
  assert.deepEqual(calls, [
    ['create', 'loading', '正在等待滑块图片加载…', 0],
    [
      'update',
      'fixture-toast',
      {
        type: 'error',
        title: '滑块图片加载失败，请刷新图片或手动验证',
        description: '',
        meta: null,
        progress: null,
        duration: 5000,
      },
    ],
  ]);
}
