import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { USER_CONFIG_BLOCK, USER_CONFIG_SAFE_DEFAULTS } from '../src/config/user-config.js';
import { THIRD_PARTY_NOTICE } from './third-party-notices.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = resolve(root, process.argv[2] ?? 'dist');
const metaPath = resolve(distDir, 'better-nxu.meta.js');
const userPath = resolve(distDir, 'better-nxu.user.js');
const packageJson = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
const [meta, user, distFiles] = await Promise.all([
  readFile(metaPath, 'utf8'),
  readFile(userPath, 'utf8'),
  readdir(distDir),
]);

function valuesFrom(source, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...source.matchAll(new RegExp(`^// @${escaped}\\s+(.+)$`, 'gm'))].map((match) => match[1].trim());
}

function values(key) {
  return valuesFrom(meta, key);
}

function one(key) {
  const found = values(key);
  assert.equal(found.length, 1, `expected exactly one @${key}`);
  return found[0];
}

const expectedMatches = [
  '*://webvpn.nxu.edu.cn/*',
  '*://sslvpn.nxu.edu.cn/*',
  '*://jsfzyjxzlxt.nxu.edu.cn/*',
  '*://jwgl.nxu.edu.cn/*',
  '*://portal.nxu.edu.cn/*',
  '*://sysaq.nxu.edu.cn/*',
  '*://202.201.128.38/*',
  '*://202.201.128.39/*',
  '*://202.201.128.232/*',
  '*://202.201.128.234/*',
  '*://202.201.128.235/*',
  '*://tuanwei.nxu.edu.cn/*',
  '*://ids.nxu.edu.cn/*',
  '*://open.weixin.qq.com/*',
  '*://zylib.nxu.edu.cn/*',
  '*://kns.cnki.net/reader/read*',
  '*://kns.cnki.net/reader/xml*',
  '*://kns.cnki.net/xmlRead/trialRead*',
  '*://www.cnki.net/reader/read*',
  '*://www.cnki.net/reader/xml*',
  '*://www.cnki.net/xmlRead/trialRead*',
  '*://f.wanfangdata.com.cn/online/pc/periodical_html*',
];
const expectedGrants = [
  'CAT_userConfig',
  'GM.setValue',
  'GM.setValues',
  'GM.xmlHttpRequest',
  'GM_addElement',
  'GM_addStyle',
  'GM_download',
  'GM_getResourceText',
  'GM_getValue',
  'GM_info',
  'GM_openInTab',
  'GM_setClipboard',
  'GM_setValue',
  'GM_setValues',
  'unsafeWindow',
  'window.close',
];

assert.equal(one('version'), packageJson.version);
assert.equal(one('inject-into'), 'page');
assert.equal(one('run-at'), 'document-idle');
assert.equal(one('storageName'), 'h.nxu');
assert.deepEqual(values('match'), expectedMatches);
assert.deepEqual(values('grant').sort(), expectedGrants.sort());
assert.deepEqual(values('connect'), [
  'webvpn.nxu.edu.cn',
  'portal.nxu.edu.cn',
  'v1.hitokoto.cn',
  'cdn.jsdelivr.net',
  'unpkg.com',
]);

const requires = values('require');
const resources = values('resource');
const resourceMap = Object.fromEntries(resources.map((entry) => entry.split(/\s+/, 2)));
const mutableMarkdownResources = {
  'about-md': 'https://raw.giteeusercontent.com/thisish/Better-NXU/raw/main/README.md',
  'update-md': 'https://raw.giteeusercontent.com/thisish/Better-NXU/raw/main/CHANGELOG.md',
};
assert.equal(requires.length, 6);
assert.equal(resources.length, 7);
assert.doesNotMatch(user, /svg-logo|@fortawesome\/fontawesome-free/);
assert.equal(
  requires[1],
  `https://cdnjs.cloudflare.com/ajax/libs/vue/${packageJson.dependencies.vue}/vue.global.prod.min.js#sha384-J1mN+2m3ygRNgm3GkDDKNG3oAQxm39pj2swSjkB8xDiniidBmqvE9KXUQop+XvDU`
);
assert.ok(resourceMap['vant-css'].includes(`/vant/${packageJson.dependencies.vant}/index.min.css#sha384-`));
assert.match(requires[0], /^data:/);
const configBridge = decodeURIComponent(requires[0].split(',')[1]);
assert.match(configBridge, /CAT_userConfig/);
assert.doesNotMatch(configBridge, /addToast|createToast|removeToast|ToastCss/);
assert.doesNotMatch(meta, /h\.notification\.js/);
assert.equal(user.split(THIRD_PARTY_NOTICE).length, 2, 'userscript must contain one consolidated notice');
assert.ok(user.trimEnd().endsWith(THIRD_PARTY_NOTICE), 'third-party notice must remain at the end');
assert.doesNotMatch(meta, /MIT License|Copyright/, 'metadata must not duplicate runtime notices');
assert.match(requires[2], /\/snapdom\.js#sha384-/);
assert.equal(
  requires[2],
  'https://unpkg.com/@zumer/snapdom@3.10.1/dist/snapdom.js#sha384-dZnnHOfVJ2cfVG2IDntG6ymbXt6Un73O0rlIb5TFEWKboLA9T2oEB/CqE/5RYqgG'
);
assert.equal(
  resourceMap['tesseract-js'],
  'https://unpkg.com/tesseract.js@7.0.0/dist/tesseract.min.js#sha384-2BQ3U3OdKOb0Uczxqr41I9UvZkzr4V9Hv8uSzMMZAlmhsFClvdZX5wi5fDCzG+tM'
);
assert.match(requires[3], /^data:/);
assert.match(requires[4], /\/xlsx\.full\.min\.js#sha384-/);
assert.match(requires[5], /^data:/);
assert.equal(
  resourceMap['dompurify-js'],
  'https://cdnjs.cloudflare.com/ajax/libs/dompurify/3.5.1/purify.min.js#sha384-0wW2WsM7JTc/TTsxe+kNSzU+dvZH64ADzDeTAofsegjyZ0zHFqR13c2PNlRYidAV'
);
assert.equal(
  resourceMap['marked-js'],
  'https://unpkg.com/marked@18.4.1/lib/marked.umd.js#sha384-SJ+I3dJg+sJEce9OVHQmvC9rdBsK1s2PWpTgyRszuNqNkiAqsN0HivO/4vjD7EE9'
);
for (const entry of requires.filter((value) => /^https?:/i.test(value))) {
  assert.match(entry, /#sha384-[A-Za-z0-9+/]+={0,2}$/);
}
for (const entry of resources) {
  const [name] = entry.split(/\s+/, 1);
  if (name in mutableMarkdownResources) {
    assert.equal(resourceMap[name], mutableMarkdownResources[name]);
  } else {
    assert.match(entry, /^\S+\s+https?:\/\/\S+#sha384-[A-Za-z0-9+/]+={0,2}$/);
  }
}
const integrityProtectedEntries = [
  ...requires,
  ...resources.filter((entry) => !(entry.split(/\s+/, 1)[0] in mutableMarkdownResources)),
].filter((value) => /https?:\/\//i.test(value));
for (const entry of integrityProtectedEntries) {
  assert.equal(
    /(?:\/|@)(?:main|latest)(?:\/|$)/i.test(entry),
    false,
    `mutable remote URL is forbidden: ${entry}`
  );
}

assert.deepEqual(resources.map((entry) => entry.split(/\s+/, 1)[0]).sort(), [
  'about-md',
  'dompurify-js',
  'github-markdown-css',
  'marked-js',
  'tesseract-js',
  'update-md',
  'vant-css',
]);
assert.equal(values('grant').includes('GM_addElement'), true);

function getUserConfigBlock(source) {
  return source.match(/\/\* ==UserConfig==[\s\S]*?==\/UserConfig== \*\//)?.[0] ?? '';
}

function getUserConfigKeys(source) {
  const keys = [];
  let group = '';
  for (const line of source.split(/\r?\n/)) {
    const groupMatch = line.match(/^([A-Za-z][A-Za-z0-9]*):$/);
    if (groupMatch) {
      group = groupMatch[1];
      continue;
    }
    const keyMatch = line.match(/^ {4}([A-Za-z][A-Za-z0-9]*):$/);
    if (group && keyMatch) keys.push(`${group}.${keyMatch[1]}`);
  }
  return keys;
}

const expectedUserConfigKeys = [
  'Script.toastSound',
  'WebVPN.username',
  'WebVPN.password',
  'WebVPN.autoLogin',
  'WebVPN.autoReLogin',
  'WebVPN.searchClose',
  'WebVPN.autoClose',
  'WebVPN.courseGrab',
  'WebVPN.customTool',
  'WebVPN.customCard',
  'WebVPN.qualityJson',
  'Jwgl.username',
  'Jwgl.password',
  'Jwgl.autoLogin',
  'Jwgl.courseBeautify',
  'Jwgl.customMenu',
  'TuanWei.autoDownload',
  'TuanWei.autoDownloadClose',
];
assert.deepEqual(USER_CONFIG_SAFE_DEFAULTS, {
  'WebVPN.autoLogin': false,
  'Jwgl.autoLogin': false,
});
for (const [name, source] of [
  ['metadata', meta],
  ['userscript', user],
]) {
  const userConfig = getUserConfigBlock(source);
  assert.equal(userConfig, USER_CONFIG_BLOCK, `${name} must contain the complete UserConfig block`);
  assert.deepEqual(
    getUserConfigKeys(userConfig),
    expectedUserConfigKeys,
    `${name} UserConfig keys must match`
  );
}

for (const key of [
  'name',
  'namespace',
  'version',
  'author',
  'description',
  'match',
  'require',
  'resource',
  'connect',
  'grant',
  'inject-into',
  'run-at',
  'storageName',
]) {
  assert.deepEqual(valuesFrom(user, key), values(key), `meta and userscript @${key} values must match`);
}
assert.deepEqual(distFiles.filter((name) => name.endsWith('.js')).sort(), [
  'better-nxu.meta.js',
  'better-nxu.user.js',
]);
assert.equal(/System\.register|systemjs/i.test(user), false, 'userscript must not rely on SystemJS chunks');
assert.doesNotMatch(user, /__vite-plugin-monkey\.entry\.js|\/@vite\/client|__MONKEY_WINDOW_KEY__/);

console.log(`userscript size: ${Buffer.byteLength(user)} bytes`);
console.log(`gzipped userscript size: ${gzipSync(user).byteLength} bytes`);

console.log(
  `metadata verified: ${values('match').length} matches, ${values('grant').length} grants, ${requires.length} requires, ${resources.length} resources`
);
