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
  return response.ok && isWebVpnRealHost(target, ip) && target.port === '8080';
}

export function useCourseGrab() {
  const selectedIp = shallowRef(DEFAULT_JWGL_BACKUP_IP);
  const status = shallowRef('checking');
  const ipStatuses = shallowRef({});
  const activeCheck = shallowRef(null);
  const checking = computed(() => activeCheck.value !== null);
  const cards = computed(() => [
    ...JWGL_BACKUP_PORTS.map((port) => ({
      href: jwglBackupUrl(selectedIp.value, port),
      content: `校园网直连 · ${port}`,
    })),
    ...JWGL_BACKUP_PORTS.map((port) => ({
      href: jwglBackupVpnUrl(selectedIp.value, port),
      content: `WebVPN · ${port}`,
    })),
  ]);

  onScopeDispose(() => {
    activeCheck.value?.abort();
    removeToastHandle(courseIpToast.id);
  });

  async function detect({ notify = false } = {}) {
    if (activeCheck.value) return;
    const controller = new AbortController();
    const { signal } = controller;
    activeCheck.value = controller;
    status.value = 'checking';
    ipStatuses.value = Object.fromEntries(JWGL_BACKUP_IPS.map((ip) => [ip, 'checking']));
    const progress = notify ? toast('loading', '正在检测抢课 IP…', 0, courseIpToast) : null;
    try {
      await Promise.all(
        JWGL_BACKUP_IPS.map(async (ip) => {
          const available = await checkIp(ip, signal).catch(() => false);
          if (signal.aborted) return;
          ipStatuses.value = { ...ipStatuses.value, [ip]: available ? 'available' : 'unavailable' };
          if (available && status.value === 'checking') {
            selectedIp.value = ip;
            status.value = 'available';
          }
        })
      );
    } finally {
      activeCheck.value = null;
    }
    if (signal.aborted || status.value === 'manual') return;
    if (status.value === 'checking') status.value = 'failed';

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
    selectedIp.value = ip;
    status.value = 'manual';
    if (ipStatuses.value[ip] === 'unavailable') {
      toast('warning', `已选择抢课 IP ${ip}，连通性检测未通过`, 5, courseIpToast);
    } else {
      toast('success', `已选择抢课 IP ${ip}`, 3, courseIpToast);
    }
  }

  return { selectedIp, status, checking, ipStatuses, cards, detect, selectIp };
}
