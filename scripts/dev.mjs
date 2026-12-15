import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { watch } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: { 'no-serve': { type: 'boolean' }, port: { type: 'string' } },
});
const installPath = '/__vite-plugin-monkey.install.user.js';
const routes = new Map([
  [installPath, 'better-nxu.user.js'],
  ['/better-nxu.user.js', 'better-nxu.user.js'],
  ['/better-nxu.meta.js', 'better-nxu.meta.js'],
]);
let files;
let timer;
let building = false;
let dirty = false;
let installUrl;

if (!values['no-serve']) {
  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    const name = routes.get(request.url.split('?')[0]);
    if (!name || !['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(404).end();
    } else if (!files) {
      response
        .writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' })
        .end('请查看终端中的构建状态。');
    } else {
      response.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' }).end(files[name]);
    }
  });
  try {
    server.listen(Number(values.port ?? 5173), '127.0.0.1');
    await once(server, 'listening');
  } catch (error) {
    if (error.code !== 'EADDRINUSE' || values.port !== undefined) throw error;
    console.log('5173 端口已占用，自动选择可用端口。');
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
  }
  installUrl = 'http://127.0.0.1:' + server.address().port + installPath;
  console.log('首次使用请停用旧的 server:Better NXU，从安装地址更新 Better NXU。');
}
console.log('将 dist/better-nxu.user.js 同步到 ScriptCat 后，请刷新目标页面。');

async function readScripts() {
  const [user, meta] = await Promise.all([
    readFile('dist/better-nxu.user.js'),
    readFile('dist/better-nxu.meta.js'),
  ]);
  return { 'better-nxu.user.js': user, 'better-nxu.meta.js': meta };
}

async function rebuild() {
  if (building) return;
  building = true;
  do {
    dirty = false;
    clearTimeout(timer);
    try {
      const child = spawn(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' });
      const [code] = await once(child, 'exit');
      if (code !== 0) {
        console.error('构建失败，等待文件修改后重试。');
        continue;
      }
      const result = installUrl ? await readScripts() : undefined;
      if (dirty) continue;
      files = result;
      console.log('已更新 dist/better-nxu.user.js');
      if (installUrl) console.log('ScriptCat 安装地址', installUrl);
    } catch (error) {
      console.error(error);
    }
  } while (dirty);
  building = false;
}

function scheduleBuild() {
  files = undefined;
  dirty = true;
  clearTimeout(timer);
  timer = setTimeout(rebuild, 120);
}

const inputs = new Set(['vite.config.js', 'package.json', 'pnpm-lock.yaml', 'THIRD_PARTY_NOTICES.md']);
watch('.', (_, name) => {
  if (!name || inputs.has(name) || name.startsWith('.env')) scheduleBuild();
});
for (const directory of ['src', 'scripts']) {
  watch(directory, { recursive: true }, scheduleBuild);
}
await rebuild();
