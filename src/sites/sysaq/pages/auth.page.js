import { installNotification, toast } from '../../../libraries/notification.js';
import { simulateClick } from '../../../utils/dom.js';
import { MyConsole } from '../../../utils/console.js';
import { waitForLoginControl } from '../auth/wait-for-login-control.js';

const console = MyConsole('[sysaq.auth]');

export async function register() {
  installNotification();
  console('进入实验室安全教育平台认证页');

  const { control, pathname, timedOut } = await waitForLoginControl('auth');
  if (window.location.pathname !== pathname) return;
  if (timedOut) console('未找到“统一身份认证登录”链接，停止自动认证，请手动登录', '', 'warn');
  if (!control) return;

  toast('info', '正在前往统一身份认证页…', 3);
  console('识别到"统一身份认证登录"链接，自动点击');
  simulateClick(control);
}
