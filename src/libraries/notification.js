import { mountToaster, toast as dingToast } from '@yusufceng1z/ding';
import { GM, GM_addStyle } from '#gm';
import { getGMValue } from '../config/gm-store.js';

const TOAST_CONFIG = {
  position: 'top-center',
  theme: 'system',
  sound: true,
  volume: 0.5,
};
const TOAST_STYLE = `
.tst-viewport .tst[data-type=success] { --fill: #15803d; --on: #fff; --c: #fff; }
.tst-viewport .tst[data-type=error] { --fill: #dc2626; --on: #fff; --c: #fff; }
.tst-viewport .tst[data-type=warning] { --fill: #b45309; --on: #fff; --c: #fff; }
.tst-viewport .tst[data-type=info] { --fill: #1d4ed8; --on: #fff; --c: #fff; }
.tst-viewport .tst[data-type=loading] { --fill: #374151; --on: #fff; --c: #fff; }
`;

let unmount;
let viewport;
let styleInstalled = false;

export function installNotification() {
  if (!document.body) return;
  if (viewport?.isConnected) return;
  dingToast.configure({ ...TOAST_CONFIG, sound: getGMValue('Script.toastSound') });
  unmount?.();
  if (!styleInstalled) {
    GM_addStyle?.(TOAST_STYLE);
    styleInstalled = true;
  }
  unmount = mountToaster({
    position: TOAST_CONFIG.position,
    theme: TOAST_CONFIG.theme,
    labels: { region: '通知', dismiss: '关闭通知' },
  });
  viewport = [...document.querySelectorAll('.tst-viewport')].at(-1);
}

export function setToastSound(enabled) {
  dingToast.configure({ sound: enabled });
}

export async function betterNXUVersionClick() {
  try {
    const response = await GM.xmlHttpRequest({
      method: 'GET',
      url: 'https://v1.hitokoto.cn/',
      timeout: 10000,
    });
    if (response.status === 429) {
      toast('info', '一言请求过于频繁，请稍后再试', 3);
      return;
    }
    if (response.status !== 200) throw new Error('一言请求失败');
    const { hitokoto, from } = JSON.parse(response.responseText);
    if (!hitokoto?.trim()) throw new Error('一言内容为空');
    toast('info', hitokoto, 5, { description: from || '' });
  } catch {
    toast('warning', '一言暂时不可用，请稍后重试', 3);
  }
}

/** duration 沿用调用方的秒数；options 使用 Ding 原生选项。 */
export function toast(type, message, duration = type === 'loading' ? 0 : 5, options = {}) {
  installNotification();
  return dingToast.show(type, String(message ?? ''), { ...options, duration: duration * 1000 });
}

/** patch 使用 Ding 原生格式，duration 的单位为毫秒。 */
export function updateToastHandle(handle, patch) {
  if (handle) dingToast.update(handle, patch);
}

export function removeToastHandle(handle) {
  if (handle) dingToast.dismiss(handle);
}

export function toastPromise(task, messages) {
  installNotification();
  return dingToast.promise(task, messages);
}
