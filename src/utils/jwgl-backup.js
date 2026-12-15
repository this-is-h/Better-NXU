import { JWGL_BACKUP_IPS, buildWebVpnUrl } from './webvpn-url.js';

export const DEFAULT_JWGL_BACKUP_IP = '202.201.128.38';
export const JWGL_BACKUP_PORTS = Object.freeze(['8080', '8081', '8082', '8083']);

export function isJwglBackup(host, port) {
  return host === '202.201.128.234' || (JWGL_BACKUP_IPS.includes(host) && JWGL_BACKUP_PORTS.includes(port));
}

export function jwglBackupUrl(ip, port) {
  return `http://${ip}:${port}`;
}

export function jwglBackupVpnUrl(ip, port) {
  return buildWebVpnUrl(`${jwglBackupUrl(ip, port)}/index.action`);
}
