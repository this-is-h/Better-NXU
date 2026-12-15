import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import vm from 'node:vm';

async function runUserscript(source) {
  const location = new URL('https://webvpn.nxu.edu.cn/wengine-vpn/failed');
  const document = {
    body: { innerHTML: '' },
    createElement: () => ({ append() {} }),
    addEventListener() {},
  };
  const window = { document, location, addEventListener() {} };
  window.top = window;
  const messages = [];
  const errors = [];
  const reads = [];
  const context = vm.createContext({
    window,
    document,
    location,
    navigator: { userAgent: 'node' },
    URL,
    URLSearchParams,
    TextDecoder,
    TextEncoder,
    console: {
      log() {},
      info: (...args) => messages.push(args.at(-1)),
      error: (...args) => errors.push(args.at(-1)),
    },
  });
  const vue = await readFile('node_modules/vue/dist/vue.global.prod.js', 'utf8');
  vm.runInContext(vue, context);
  const run = vm.compileFunction(source, ['GM_info', 'GM_getValue', 'GM_addStyle', 'unsafeWindow'], {
    parsingContext: context,
  });
  run(
    { script: { version: 'test-version' }, scriptHandler: 'ScriptCat' },
    (name, fallback) => {
      reads.push([name, fallback]);
      return false;
    },
    () => {},
    window
  );
  await new Promise(setImmediate);
  assert.deepEqual(errors, []);
  assert.deepEqual(reads, [['WebVPN.autoClose', false]]);
  assert.match(messages.join('\n'), /test-version/);
  assert.match(messages.join('\n'), /页面入口执行结束/);
  assert.equal(window.GM_getValue, undefined);
}

function waitForOutput(child, pattern) {
  return new Promise((resolve, reject) => {
    let log = '';
    const timer = setTimeout(fail, 30000);
    function cleanup() {
      clearTimeout(timer);
      child.off('exit', fail);
      child.stdout.off('data', onData);
      child.stderr.off('data', onData);
    }
    function fail() {
      cleanup();
      reject(new Error('未收到构建结果\n' + log));
    }
    function onData(chunk) {
      log += chunk;
      const match = log.match(pattern);
      if (match) {
        cleanup();
        resolve(match[0]);
      }
    }
    child.once('exit', fail);
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
  });
}

test('开发安装脚本、元数据和发布构建一致，并从脚本局部作用域读取 GM 配置', async (t) => {
  await mkdir('.cache', { recursive: true });
  const cwd = await mkdtemp('.cache/dev-test-');
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (const path of ['src', 'scripts', 'vite.config.js', 'package.json', 'THIRD_PARTY_NOTICES.md']) {
    await cp(path, join(cwd, path), { recursive: true });
  }
  await promisify(execFile)(process.execPath, ['--run', 'build'], { cwd });
  const user = await readFile(join(cwd, 'dist/better-nxu.user.js'));
  const meta = await readFile(join(cwd, 'dist/better-nxu.meta.js'));

  const component = join(cwd, 'src/sites/webvpn/components/home/CourseGrabCard.vue');
  const source = await readFile(component, 'utf8');
  await writeFile(component, source.replace(/\r?\n/g, source.includes('\r\n') ? '\n' : '\r\n'));
  const { scripts } = JSON.parse(await readFile(join(cwd, 'package.json'), 'utf8'));
  const [command, ...args] = scripts.dev.split(' ');
  assert.equal(command, 'node');
  const dev = spawn(process.execPath, [...args, '--port', '0'], { cwd });
  try {
    await checkDev(t, dev, cwd, user, meta);
  } finally {
    if (dev.kill()) await once(dev, 'exit');
  }
});

async function checkDev(t, dev, cwd, user, meta) {
  const ready = /http:\/\/127\.0\.0\.1:\d+\/__vite-plugin-monkey\.install\.user\.js/;
  const url = await waitForOutput(dev, ready);
  for (const [path, expected] of [
    ['?origin=local', user],
    ['/better-nxu.user.js', user],
    ['/better-nxu.meta.js', meta],
  ]) {
    const response = await fetch(new URL(path, url));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(expected), path);
  }
  assert.equal((await fetch(new URL('/src/main.js', url))).status, 404);
  await runUserscript(user.toString());

  await t.test('校验失败时暂停安装，修复配置后自动提供新脚本', async () => {
    const manifestPath = join(cwd, 'package.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    const failed = waitForOutput(dev, /构建失败，等待文件修改后重试/);
    await writeFile(manifestPath, JSON.stringify({ ...manifest, version: '0.0.0' }));
    await failed;
    assert.equal((await fetch(url)).status, 503);
    assert.ok((await readFile(join(cwd, 'dist/better-nxu.user.js'))).equals(user));

    const config = join(cwd, 'vite.config.js');
    const original = await readFile(config, 'utf8');
    const recovered = waitForOutput(dev, ready);
    await writeFile(config, original.replace(/author: '[^']*'/, "author: 'Test Author'"));
    await writeFile(manifestPath, JSON.stringify(manifest));
    await recovered;
    const response = await fetch(url);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /^\/\/ @author\s+Test Author$/m);
  });
}
