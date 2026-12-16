import { installNotification, toast } from '../../../libraries/notification.js';
import { MyConsole } from '../../../utils/console.js';
import { waitForLoginControl } from '../auth/wait-for-login-control.js';
import { register as registerAuth } from './auth.page.js';

const console = MyConsole('[sysaq.login]');

export async function register() {
  installNotification();
  console('进入实验室安全教育平台登录页');

  const { control, pathname, timedOut, redirectedToAuth } = await waitForLoginControl('login');
  if (window.location.pathname !== pathname) return;
  if (redirectedToAuth) return registerAuth();
  if (timedOut) console('未找到“点击登录”按钮，停止自动跳转，请手动登录', '', 'warn');
  if (!control) return;

  toast('info', '正在前往实验室安全教育平台登录页…', 3);
  console('识别到"点击登录"按钮，自动跳转认证页');
  const url = new URL(window.location.href);
  url.pathname = url.pathname.replace(/(?:\/lab-platform)?\/?$/, '/lab-platform/login');
  window.location.href = url.toString();
}
