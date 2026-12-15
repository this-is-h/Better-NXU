/** Load integrity-checked OCR resources through ScriptCat, then run Tesseract from local Blob URLs. */
import { GM, unsafeWindow } from '#gm';
import { createOcrWorker } from './tesseract.js';
import { fetchVerifiedAsset, loadVerifiedAssets } from './verified-assets.js';
import { withAbort } from '../utils/abort.js';

const OCR_BASE = 'tesseract.js@7.0.0/dist/worker.min.js';
const OCR_CORE_BASE = 'tesseract.js-core@7.0.0/tesseract-core-';
const OCR_LANGUAGE = '@tesseract.js-data/eng@1.0.0/4.0.0_best_int/eng.traineddata.gz';

function asset(path, sha384) {
  return {
    url: `https://unpkg.com/${path}`,
    fallbackUrl: `https://cdn.jsdelivr.net/npm/${path}`,
    sha384,
  };
}

const OCR_WORKER_ASSET = asset(OCR_BASE, 'iUyp1FxLBc4DYaSwxT1/G6elMdSh3vvQffNSmMiySoXDpk2XfS9ZcM4RjPSiqiw3');
const OCR_LANGUAGE_ASSET = asset(
  OCR_LANGUAGE,
  'JI+fraGAoc5GBGIliuqzHRnP1nJyrukg5ggNSBv/TO+YOVj+6Te6XXQOx7ia10xq'
);
const OCR_CORE_ASSETS = Object.freeze({
  relaxedSimd: asset(
    `${OCR_CORE_BASE}relaxedsimd-lstm.wasm.js`,
    '/8lT8Rpy0sk4iWEyUA0rKewXOiWu/nV0JjVCd2vMw2nlpqBsk1/6GttRwex7g/S8'
  ),
  simd: asset(
    `${OCR_CORE_BASE}simd-lstm.wasm.js`,
    '1PHRxr8cs/w6IDh6HZYHEHS+Li9cfjahWYKnioD1xvjs7wZD20qpwhD2+ZvhDmHU'
  ),
  portable: asset(
    `${OCR_CORE_BASE}lstm.wasm.js`,
    'ljppwjVnA7rpAU/v9enQiR6pXDStaEAYw9I+7ddiEynJcmDNnjHCmcvizBeO3cSA'
  ),
});

export const LOCAL_OCR_ASSETS = Object.freeze({
  worker: OCR_WORKER_ASSET,
  core: OCR_CORE_ASSETS.portable,
  language: OCR_LANGUAGE_ASSET,
});

function supportsSimd(opcode) {
  if (typeof globalThis.WebAssembly?.validate !== 'function') return false;
  const header = [0, 97, 115, 109, 1, 0, 0, 0];
  const types = [1, 6, 1, 0x60, 1, 0x7b, 1, 0x7b];
  const functions = [3, 2, 1, 0];
  const body = [0, 0x20, 0, 0xfd, ...opcode, 0x0b];
  const code = [10, body.length + 2, 1, body.length, ...body];
  return globalThis.WebAssembly.validate(new Uint8Array([...header, ...types, ...functions, ...code]));
}

function selectOcrCoreAsset() {
  if (supportsSimd([0x81, 0x02])) return OCR_CORE_ASSETS.relaxedSimd;
  if (supportsSimd([0x4d])) return OCR_CORE_ASSETS.simd;
  return OCR_CORE_ASSETS.portable;
}

export function fetchOcrAsset(asset, signal, report) {
  return fetchVerifiedAsset(asset, '验证码识别资源', signal, report);
}

export function createLoginOcrWorker(signal, options) {
  const page = unsafeWindow ?? window;
  const local =
    globalThis.crypto?.subtle &&
    typeof GM?.xmlHttpRequest === 'function' &&
    typeof page.Blob === 'function' &&
    typeof page.URL?.createObjectURL === 'function';
  return createLocalOcrWorker(signal, {
    ...options,
    assets: local ? { ...LOCAL_OCR_ASSETS, core: selectOcrCoreAsset() } : null,
    parameters: null,
    initTimeoutMs: 45000,
  });
}

export async function createLocalOcrWorker(
  signal,
  {
    page = unsafeWindow ?? window,
    loadAsset = fetchOcrAsset,
    createWorker = createOcrWorker,
    logger,
    onProgress,
    assets = LOCAL_OCR_ASSETS,
    parameters = {
      tessedit_char_whitelist: '0123456789',
      tessedit_pageseg_mode: '7',
    },
    initTimeoutMs = 90000,
  } = {}
) {
  const controller = new AbortController();
  const cancel = () => controller.abort(signal.reason);
  signal.addEventListener('abort', cancel, { once: true });
  if (signal.aborted) cancel();
  let timer = setTimeout(() => controller.abort(new Error('验证码识别组件加载超时')), initTimeoutMs);
  const urls = [];
  const localUrl = (bytes, type = 'text/javascript') => {
    const blob = new page.Blob([new page.Blob([bytes])], { type });
    const url = page.URL.createObjectURL(blob);
    urls.push(url);
    return typeof page.vpn_rewrite_url === 'function' ? page.vpn_rewrite_url(url) : url;
  };
  let worker;
  let pendingWorker;
  let disposed = false;
  const terminate = (value) =>
    Promise.resolve()
      .then(() => value?.terminate())
      .catch(() => {});
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
    controller.signal.removeEventListener('abort', dispose);
    if (worker) void terminate(worker);
    else if (pendingWorker) void pendingWorker.then(terminate, () => {});
    for (const url of urls) page.URL.revokeObjectURL(url);
  };
  controller.signal.addEventListener('abort', dispose, { once: true });
  try {
    controller.signal.throwIfAborted();
    const options = {
      logger: (message) => {
        if (!disposed && !controller.signal.aborted) logger?.(message);
      },
    };
    if (assets) {
      const files = await loadVerifiedAssets(assets, controller.signal, {
        group: 'ocr',
        label: '验证码识别',
        loadAsset,
        onProgress,
      });
      controller.signal.throwIfAborted();
      options.workerPath = localUrl(files.worker);
      options.workerBlobURL = false;
      options.corePath = `${localUrl(files.core)}#.js`;
      options.langPath = `${localUrl(files.language, 'application/octet-stream')}#`;
      options.cacheMethod = 'none';
    }
    pendingWorker = createWorker('eng', 1, options);
    worker = await withAbort(pendingWorker, controller.signal);
    if (parameters) {
      await withAbort(worker.setParameters(parameters), controller.signal);
    }
    clearTimeout(timer);
    return {
      async recognize(image) {
        controller.signal.throwIfAborted();
        timer = setTimeout(() => controller.abort(new Error('验证码识别超时')), 30000);
        try {
          return await withAbort(worker.recognize(image), controller.signal);
        } finally {
          clearTimeout(timer);
        }
      },
      dispose,
    };
  } catch (error) {
    controller.abort(error);
    dispose();
    throw error;
  }
}
