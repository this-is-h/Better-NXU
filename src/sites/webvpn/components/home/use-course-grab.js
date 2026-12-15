import { computed, onScopeDispose, shallowRef } from 'vue';
import { unsafeWindow } from '#gm';
import { removeToastHandle, toast, updateToastHandle } from '../../../../libraries/notification.js';
import { fetchWithTimeout } from '../../../../utils/fetch.js';
import {
  DEFAULT_JWGL_BACKUP_IP,
  JWGL_BACKUP_PORTS,
  jwglBackupUrl,
  jwglBackupVpnUrl,
} from '../../../../utils/jwgl-backup.js';
import { JWGL_BACKUP_IPS, isWebVpnRealHost, parseWebVpnContext } from '../../../../utils/webvpn-url.js';

const pageWindow = unsafeWindow ?? window;
const courseIpToast = { id: 'better-nxu-course-ip' };

async function checkIp(ip, signal) {
  const url = jwglBackupVpnUrl(ip, '8080');
  const response = await fetchWithTimeout(
    pageWindow.fetch.bind(pageWindow),
    url,
    { mode: 'same-origin', cache: 'no-store', redirect: 'follow' },
    { signal, timeoutMs: 3000 }
  );
  response.body?.cancel().catch(() => {});
  const target = parseWebVpnContext(response.url);
  if (!response.ok || !isWebVpnRealHost(target, ip) || target.port !== '8080') {
    throw new Error('教务备用入口不可用');
  }
  return ip;
}

export function useCourseGrab() {
  const selectedIp = shallowRef(DEFAULT_JWGL_BACKUP_IP);
  const status = shallowRef('checking');
  const cards = computed(() => [
    ...JWGL_BACKUP_PORTS.map((port) => ({
      href: jwglBackupUrl(selectedIp.value, port),
      content: '仅校园网可用',
    })),
    ...JWGL_BACKUP_PORTS.map((port) => ({
      href: jwglBackupVpnUrl(selectedIp.value, port),
      content: '校外可用',
    })),
  ]);

  let activeCheck;
  onScopeDispose(() => {
    activeCheck?.abort();
    removeToastHandle(courseIpToast.id);
  });

  async function detect({ notify = false } = {}) {
    if (activeCheck) return;
    const controller = new AbortController();
    activeCheck = controller;
    status.value = 'checking';
    const progress = notify ? toast('loading', '正在检测抢课 IP…', 0, courseIpToast) : null;
    try {
      const ip = await Promise.any(JWGL_BACKUP_IPS.map((host) => checkIp(host, controller.signal)));
      if (controller.signal.aborted) return;
      selectedIp.value = ip;
      status.value = 'available';
    } catch {
      if (controller.signal.aborted) return;
      status.value = 'failed';
    } finally {
      controller.abort();
      activeCheck = null;
    }
    if (progress) {
      const available = status.value === 'available';
      updateToastHandle(progress, {
        type: available ? 'success' : 'warning',
        title: available
          ? `已自动选择抢课 IP ${selectedIp.value}`
          : `抢课 IP 检测失败，继续使用 ${selectedIp.value}`,
        duration: available ? 3000 : 5000,
      });
    }
  }

  function selectIp(ip) {
    if (!JWGL_BACKUP_IPS.includes(ip)) return;
    activeCheck?.abort();
    selectedIp.value = ip;
    status.value = 'manual';
    toast('success', `已选择抢课 IP ${ip}`, 3, courseIpToast);
  }

  return { selectedIp, status, cards, detect, selectIp };
}
