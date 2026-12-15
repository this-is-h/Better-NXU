const OCR_STATUS_LABELS = {
  'loading tesseract core': '正在初始化文字识别组件',
  'initializing tesseract': '正在准备文字识别',
  'loading language traineddata': '正在读取英文识别数据',
  'initializing api': '正在准备文字识别',
};

export function createOcrProgress(update, recognitionTitle = () => '正在识别验证码') {
  let resourceMeta;
  return {
    onProgress(patch) {
      resourceMeta = patch.meta;
      update(patch);
    },
    logger({ status, progress }) {
      const recognizing = status === 'recognizing text';
      const title = recognizing ? recognitionTitle() : OCR_STATUS_LABELS[status];
      const value = Number(progress);
      if (!title || !Number.isFinite(value)) return;
      const fraction = Math.min(1, Math.max(0, value));
      const percent = `${Math.round(fraction * 100)}%`;
      const meta = !recognizing && resourceMeta ? `${resourceMeta} · ${percent}` : percent;
      update({ title, progress: fraction, meta });
    },
  };
}
