import { GM, unsafeWindow } from '#gm';
import { withAbort } from '../utils/abort.js';

const CACHE_NAME = 'better-nxu-recognition-v1';
const CACHE_TIMEOUT_MS = 1500;

async function matchesDigest(bytes, sha384, signal) {
  const digest = await withAbort(crypto.subtle.digest('SHA-384', bytes), signal);
  signal.throwIfAborted();
  return btoa(String.fromCharCode(...new Uint8Array(digest))) === sha384;
}

async function openCache() {
  try {
    const page = unsafeWindow ?? window;
    if (!page.caches || !page.location?.origin || page.location.origin === 'null') return null;
    const base = new URL('/.better-nxu/', page.location.origin);
    return { cache: await page.caches.open(CACHE_NAME), base };
  } catch {
    return null;
  }
}

async function readCache(pendingCache, path, signal) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), CACHE_TIMEOUT_MS);
  });
  const read = async () => {
    const storage = await pendingCache;
    if (!storage || signal.aborted) return null;
    const { cache, base } = storage;
    const key = new URL(path, base).href;
    try {
      const response = await cache.match(key);
      const bytes = response?.ok ? await response.arrayBuffer() : null;
      return { cache, key, bytes };
    } catch {
      return { cache, key, bytes: null, readFailed: true };
    }
  };
  try {
    return await withAbort(Promise.race([read(), timeout]), signal);
  } finally {
    clearTimeout(timer);
  }
}

async function storeAsset({ cache, key }, bytes) {
  try {
    await cache.put(key, new Response(bytes));
    return true;
  } catch {
    return false;
  }
}

class AssetResponseError extends Error {
  constructor(label, reason) {
    super(`${label}${reason}`);
    this.reason = reason;
  }
}

async function download(url, label, sha384, signal, report) {
  let pending = true;
  const options = {
    method: 'GET',
    url,
    responseType: 'arraybuffer',
    anonymous: true,
    timeout: 60000,
  };
  if (report) {
    options.onprogress = ({ loaded, total }) => {
      if (pending && !signal.aborted && Number.isFinite(loaded) && loaded > 0) {
        report({ loaded, total: Number.isFinite(total) ? total : 0 });
      }
    };
  }
  const request = GM.xmlHttpRequest(options);
  const abort = () => request.abort?.();
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) abort();
  let response;
  try {
    response = await withAbort(request, signal);
  } finally {
    pending = false;
    signal.removeEventListener('abort', abort);
  }
  signal.throwIfAborted();
  if (response.status !== 200) throw new AssetResponseError(label, `下载失败（HTTP ${response.status}）`);
  if (/^content-type:\s*(?:text\/html|application\/xhtml\+xml)/im.test(response.responseHeaders || '')) {
    throw new AssetResponseError(label, '下载失败，收到了 HTML 页面');
  }
  const bytes = response.response;
  if (Object.prototype.toString.call(bytes) !== '[object ArrayBuffer]' || !bytes.byteLength) {
    throw new AssetResponseError(label, '下载失败，未收到有效的二进制文件');
  }
  report?.({ stage: 'verify' });
  if (!(await matchesDigest(bytes, sha384, signal))) throw new AssetResponseError(label, '完整性校验失败');
  return bytes;
}

export async function fetchVerifiedAsset({ url, fallbackUrl, sha384 }, label, signal, report) {
  signal.throwIfAborted();
  if (typeof GM?.xmlHttpRequest !== 'function') throw new Error('GM.xmlHttpRequest 不可用');
  if (!globalThis.crypto?.subtle) throw new Error(`浏览器无法校验${label}`);
  const sources = fallbackUrl ? [url, fallbackUrl] : [url];
  let failure;
  for (const source of sources) {
    report?.({ stage: 'download', fallback: source !== url, loaded: 0, total: 0 });
    signal.throwIfAborted();
    try {
      return await download(source, label, sha384, signal, report);
    } catch (error) {
      signal.throwIfAborted();
      failure = error;
    }
  }
  const filename = url.split('/').pop();
  const error = new Error(`${failure?.message || `${label}下载失败`}（${filename}）`, { cause: failure });
  error.filename = filename;
  const reason = failure instanceof AssetResponseError ? failure.reason : '下载失败，请检查网络连接';
  error.resourceDetail = `${filename} ${reason}`;
  throw error;
}

function assetProgress(names, label, onProgress) {
  const states = new Map(names.map((name) => [name, { name, stage: 'cache', loaded: 0 }]));
  const files = [...states.values()];
  let received = 0;
  let previous;
  let lastReportedAt = -Infinity;
  return (name, change = {}) => {
    if (name) {
      const file = states.get(name);
      if (change.loaded > file.loaded) received += change.loaded - file.loaded;
      Object.assign(file, change);
      if (change.loaded > 0) {
        const now = Date.now();
        if (now - lastReportedAt < 100) return;
        lastReportedAt = now;
      }
    }
    const ready = files.filter((file) => file.stage === 'ready').length;
    const pending = files.filter((file) => file.stage === 'download');
    let title = `正在读取并校验${label}缓存`;
    let meta = `已就绪 ${ready}/${files.length}`;
    let progress = null;
    if (pending.length) {
      const backup = pending.some((file) => file.fallback);
      const model = pending.some((file) => file.name === 'model' || file.name === 'language');
      const resource = model ? (pending.length === 1 ? '模型' : '模型和组件') : '组件';
      title = `正在${backup ? '从备用地址' : ''}下载${label}${resource}`;
      const receivedText = received >= 1e5 ? `已接收 ${(received / 1e6).toFixed(1)} MB` : '';
      if (pending.some((file) => file.cacheUnavailable)) {
        meta = receivedText ? `缓存不可用 · ${receivedText}` : '缓存不可用';
      } else if (receivedText) meta = receivedText;
      const { loaded, total } = pending[0];
      if (pending.length === 1 && total >= loaded && loaded > 0) progress = loaded / total;
    } else if (files.some((file) => file.stage === 'verify')) {
      title = `正在校验${label}资源`;
    } else if (ready === files.length) {
      title = `正在初始化${label}引擎`;
      const cachedCount = files.filter((file) => file.cached).length;
      meta = cachedCount ? `已从缓存读取 ${cachedCount}/${files.length} 项` : null;
      if (cachedCount === files.length) meta = '已使用缓存';
      if (files.some((file) => file.cacheUnavailable)) meta = '缓存不可用';
    }
    if (previous?.title === title && previous.meta === meta && previous.progress === progress) return;
    previous = { title, meta, progress };
    onProgress(previous);
  };
}

export async function loadVerifiedAssets(assets, signal, { group, label, loadAsset, onProgress }) {
  signal.throwIfAborted();
  if (!globalThis.crypto?.subtle) throw new Error(`浏览器无法校验${label}资源`);
  let report = onProgress && assetProgress(Object.keys(assets), label, onProgress);
  report?.();
  const pendingCache = openCache();
  const load = async ([name, asset]) => {
    const cached = await readCache(pendingCache, `${group}/${name}`, signal);
    signal.throwIfAborted();
    if (cached?.bytes?.byteLength && (await matchesDigest(cached.bytes, asset.sha384, signal))) {
      report?.(name, { stage: 'ready', cached: true });
      return [name, cached.bytes];
    }
    const cacheUnavailable = !cached || cached.readFailed;
    const notify = report && ((event) => report?.(name, { ...event, cacheUnavailable }));
    const bytes = await loadAsset(asset, signal, notify);
    signal.throwIfAborted();
    if (cached) {
      void storeAsset(cached, bytes).then((stored) => {
        if (!stored && !signal.aborted) report?.(name, { cacheUnavailable: true });
      });
    }
    report?.(name, { stage: 'ready' });
    return [name, bytes];
  };
  try {
    return Object.fromEntries(await Promise.all(Object.entries(assets).map(load)));
  } finally {
    report = null;
  }
}
