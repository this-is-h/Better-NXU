/** 固定资源通过 ScriptCat 后台请求，避免 WebVPN 改写外链；不发送页面凭证或验证码。 */
import { fetchVerifiedAsset, loadVerifiedAssets } from './verified-assets.js';

const ORT_BASE = 'onnxruntime-web@1.31.1/dist/';

function npmAsset(path, sha384) {
  return {
    url: `https://cdn.jsdelivr.net/npm/${path}`,
    fallbackUrl: `https://unpkg.com/${path}`,
    sha384,
  };
}

export const SLIDER_ASSETS = {
  runtime: npmAsset(
    `${ORT_BASE}ort.wasm.min.js`,
    'tNxIwEqSlcdvKtUte98AsccPbDKM958LBXB/+3BLS42TTihXHKTWgdqPqXI/lot8'
  ),
  module: npmAsset(
    `${ORT_BASE}ort-wasm-simd-threaded.mjs`,
    'L9olMNCg9w3FaNhr+m7EAeeiUpM5zy2Nlh6APnoogtFXjsL4ZZZRXlYhSVJc1r3j'
  ),
  wasm: npmAsset(
    `${ORT_BASE}ort-wasm-simd-threaded.wasm`,
    'bQJgW/bZhNOlc9KU45Zu0dyd0EFfNpkOZjfHyH/90dkZQSBBGkFTsAJaabSyYA4Z'
  ),
  model: npmAsset(
    'captcha-recognizer-js@1.0.4/model/slider.onnx.q8.onnx',
    '6bKNnUGtWRYJcsM4Mvh3wqs0Dapp+uJhJJqScnfAw6LQwpgbJB24w9oasthHB26N'
  ),
};

export function fetchSliderAsset(asset, signal, report) {
  return fetchVerifiedAsset(asset, '滑块资源', signal, report);
}

export function loadSliderAssets(signal, onProgress) {
  return loadVerifiedAssets(SLIDER_ASSETS, signal, {
    group: 'slider',
    label: '滑块识别',
    loadAsset: fetchSliderAsset,
    onProgress,
  });
}
