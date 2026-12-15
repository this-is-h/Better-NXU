import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'vite';

process.env.NODE_ENV = 'production';
await mkdir('.cache', { recursive: true });
const staging = await mkdtemp('.cache/build-');
try {
  await build({ mode: 'production', build: { outDir: staging } });
  execFileSync(process.execPath, ['scripts/verify-meta.mjs', staging], { stdio: 'inherit' });
  await mkdir('dist', { recursive: true });
  for (const name of ['better-nxu.meta.js', 'better-nxu.user.js']) {
    await rename(join(staging, name), join('dist', name));
  }
} finally {
  await rm(staging, { recursive: true, force: true });
}
