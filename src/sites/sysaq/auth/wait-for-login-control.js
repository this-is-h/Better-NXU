import { resolveSysaqPage } from '../../../utils/route-guards.js';
import { parseWebVpnContext } from '../../../utils/webvpn-url.js';

const LOGIN_TIMEOUT_MS = 15000;

function controlText(element) {
  return element.textContent.replace(/\s+/g, '');
}

function findControl(selector, label) {
  for (const element of document.querySelectorAll(selector)) {
    if (
      controlText(element).includes(label) &&
      !element.closest('[hidden], [disabled], [aria-disabled="true"]')
    ) {
      return element;
    }
  }
}

export function waitForLoginControl(page) {
  const [selector, label] = page === 'login' ? ['button', '点击登录'] : ['a', '统一身份认证登录'];
  return new Promise((resolve) => {
    let pathname;
    const listeners = new AbortController();
    const observer = new MutationObserver(() => check());
    const timer = setTimeout(() => check(true), LOGIN_TIMEOUT_MS);

    function finish(result) {
      clearTimeout(timer);
      observer.disconnect();
      listeners.abort();
      resolve({ pathname, ...result });
    }

    function cancel() {
      finish({});
    }

    function check(timedOut = false) {
      if (window.location.pathname !== pathname) {
        if (pathname && page === 'auth') return cancel();
        pathname = window.location.pathname;
        const current = resolveSysaqPage(parseWebVpnContext(window.location.href));
        if (page === 'login' && current === 'auth') return finish({ redirectedToAuth: true });
        if (current !== page) return cancel();
      }
      const control = findControl(selector, label);
      if (control) finish({ control });
      else if (timedOut) finish({ timedOut: true });
    }

    function onManualLogin(event) {
      if (!event.isTrusted) return;
      const target = event.target.closest?.('button, a, [role="button"], input:not([type="search"])');
      if (target && (event.type === 'input' || /登录|认证/.test(controlText(target)))) cancel();
    }

    const options = { capture: true, signal: listeners.signal };
    window.addEventListener('pagehide', cancel, options);
    window.navigation?.addEventListener('currententrychange', () => check(), options);
    document.addEventListener('click', onManualLogin, options);
    document.addEventListener('input', onManualLogin, options);
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributeFilter: ['hidden', 'disabled', 'aria-disabled'],
    });
    check();
  });
}
