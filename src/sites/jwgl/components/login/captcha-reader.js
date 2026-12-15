import { createLoginOcrWorker } from '../../../../libraries/tesseract-local.js';
import {
  OCR_EMPTY_RESULT,
  OCR_ENGINE_UNAVAILABLE,
  scheduleOperationError,
} from '../../../../utils/errors.js';
import { toast, removeToastHandle, updateToastHandle } from '../../../../libraries/notification.js';
import { MyConsole } from '../../../../utils/console.js';
import { createOcrProgress } from '../../../../utils/ocr-progress.js';

const console = MyConsole('[OCR]');

export async function readJwglCaptcha(progressToast) {
  const url = new URL('captcha/image.action', window.location.href).href;
  let worker;
  const ownsToast = !progressToast;
  progressToast ??= toast('loading', '正在准备验证码识别…', 0);
  const controller = new AbortController();
  const onPageHide = () => controller.abort();
  window.addEventListener?.('pagehide', onPageHide, { once: true });
  try {
    const progress = createOcrProgress((patch) => updateToastHandle(progressToast, patch));
    worker = await createLoginOcrWorker(controller.signal, progress);
    updateToastHandle(progressToast, { title: '正在加载验证码图片', progress: null, meta: null });
    const result = await worker.recognize(url);
    controller.signal.throwIfAborted();
    const code = (result?.data?.text || '').replace(/\s+/g, '');
    if (!code) throw scheduleOperationError(OCR_EMPTY_RESULT, '验证码识别结果为空');
    console('验证码识别完成', undefined, 'info');
    return code;
  } catch (error) {
    controller.signal.throwIfAborted();
    if (worker && error?.name === 'AbortError') throw new Error('读取验证码图片时请求中断', { cause: error });
    if (worker || error?.code === OCR_ENGINE_UNAVAILABLE) throw error;
    const failure = scheduleOperationError(OCR_ENGINE_UNAVAILABLE, error?.message || '识别组件加载失败');
    failure.resourceDetail = error?.resourceDetail;
    throw failure;
  } finally {
    window.removeEventListener?.('pagehide', onPageHide);
    if (ownsToast) removeToastHandle(progressToast);
    worker?.dispose();
  }
}
