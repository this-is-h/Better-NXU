import { GM_setClipboard } from '#gm';

export const canCopyText = typeof GM_setClipboard === 'function';

export async function writeClipboardText(text) {
  if (!canCopyText) return false;
  try {
    return (await GM_setClipboard(text)) !== false;
  } catch {
    return false;
  }
}
