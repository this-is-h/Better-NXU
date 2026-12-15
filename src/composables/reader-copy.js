import { installNotification, toast } from '../libraries/notification.js';
import { canCopyText, writeClipboardText } from '../utils/clipboard.js';
import { MyConsole } from '../utils/console.js';

const console = MyConsole('[reader.copy]');
const installations = new WeakMap();

/** 知网与万方共用的复制生命周期；不读取 HTML，不记录正文。 */
export function installReaderCopy(doc = document) {
  const existing = installations.get(doc);
  if (existing) return existing;
  installNotification();
  const style = doc.createElement('style');
  style.textContent = 'h1.Chapter { user-select: text !important; -webkit-user-select: text !important; }';
  (doc.head || doc.documentElement).appendChild(style);
  const copy = async (event) => {
    // 自动拖动使用合成 mouseup；不能将旧选区误写到剪贴板。
    if (!event.isTrusted || event.button !== 0) return;
    const selection = doc.defaultView.getSelection();
    if (!selection?.rangeCount) return;
    const text = selection.toString();
    if (!text.trim()) return;
    if (!(await writeClipboardText(text))) {
      console('自动复制失败', undefined, 'warn');
      toast('warning', '自动复制失败，请使用浏览器复制功能', 3);
    }
  };
  const onPageHide = (event) => {
    if (!event.persisted) cleanup();
  };
  const cleanup = () => {
    doc.removeEventListener('mouseup', copy, true);
    doc.defaultView.removeEventListener('pagehide', onPageHide);
    style.remove();
    installations.delete(doc);
  };
  installations.set(doc, cleanup);
  doc.defaultView.addEventListener('pagehide', onPageHide);
  if (canCopyText) {
    doc.addEventListener('mouseup', copy, true);
    toast('info', '选中文字后会自动复制到剪贴板', 3);
  } else {
    toast('warning', '自动复制不可用，请选中文字后手动复制', 4);
  }
  return cleanup;
}
