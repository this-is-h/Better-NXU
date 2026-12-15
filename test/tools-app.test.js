import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileScript, parse } from 'vue/compiler-sfc';
import * as schedule from '../src/schedule/index.js';
import * as scheduleView from '../src/sites/webvpn/components/tools/schedule-view.js';

const originalDocument = globalThis.document;
const originalWindow = globalThis.window;
globalThis.document = undefined;
globalThis.window = undefined;
const vue = await import('vue');
globalThis.document = originalDocument;
globalThis.window = originalWindow;

let backend;
const { descriptor } = parse(
  readFileSync(new URL('../src/sites/webvpn/components/tools/ToolsApp.vue', import.meta.url), 'utf8')
);
const compiled = compileScript(descriptor, { id: 'tools-app-regression', genDefaultAs: 'ToolsApp' });
const imports = Object.values(compiled.imports);
const modules = {
  vue: { ...vue, onUnmounted() {} },
  vant: new Proxy(
    { showConfirmDialog: async () => 'confirm' },
    { get: (target, key) => target[key] || {}, has: () => true }
  ),
  '../../../../schedule/index.js': schedule,
  './schedule-view.js': scheduleView,
  '../../../../crypto/index.js': {
    storageKey: 'Schedule.encryptionKeyPair',
    maxEnvelopeBytes: 7 * 1024 * 1024,
    generateKeyPair: async () => ({}),
  },
  '../../../../utils/file.js': { closeCurrentTab() {}, downloadTextFile() {} },
  '../../../../utils/snapdom.js': { downloadSnapdomImage() {} },
  '#gm': { GM_openInTab() {}, unsafeWindow: globalThis },
  '../../../../utils/clipboard.js': {
    writeClipboardText: async () => backend.copySucceeded,
  },
  '../../../../utils/console.js': { MyConsole: () => () => {} },
  '../../../../config/gm-store.js': {
    getGMValue: (key) => backend.values.get(key),
    setGMValue: async (key, value) => backend.values.set(key, value),
  },
  '../../../../libraries/notification.js': {
    toast: (type, message, duration, options) =>
      backend.messages.push({ type, message, duration, ...options }),
    toastPromise: async (task) => task(),
    removeToastHandle() {},
  },
  '../../../../composables/use-schedule-export.js': { prepareScheduleExport: async () => ({}) },
  './use-teacher-search.js': {
    useTeacherSearch: () => ({
      teachers: vue.ref([]),
      loading: vue.ref(false),
      finished: vue.ref(true),
      error: vue.ref(''),
      cancelled: vue.ref(false),
      search: async () => {},
      loadMore: async () => {},
      retry: async () => {},
      cancel() {},
    }),
  },
  './ics-id.js': { getIcsId: async () => '', getStudentOwner: async () => ({}) },
  './schedule-file.js': {
    parseScheduleFileContent: async (text) => {
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error('文件不是有效的 JSON');
      }
      return schedule.normalize(data);
    },
  },
  './schedule-export.js': {
    personalScheduleFilename: () => 'schedule.json',
    prepareCurrentScheduleExport: async () => ({}),
    prepareCurrentScheduleImageExport: async () => ({}),
    selectImageExportName: async () => '',
  },
};
const originalAddEventListener = document.addEventListener;
const originalRemoveEventListener = document.removeEventListener;
document.addEventListener = () => {};
document.removeEventListener = () => {};
const component = new Function(
  ...imports.map((item) => item.local),
  compiled.content.replace(/^import[\s\S]*?from\s+(['"])[^'"]+\1;?\r?\n/gm, '') + '\nreturn ToolsApp;'
)(
  ...imports.map((item) => {
    assert.ok(item.imported in modules[item.source], `Missing test adapter for ${item.local}`);
    return modules[item.source][item.imported];
  })
);

function createSchedule(name, week, periods = [1]) {
  return schedule.normalize({
    schemaVersion: '2.0',
    owner: { id: name, name },
    courses: [
      {
        id: `course-${name}`,
        name: `${name}课程`,
        schedules: [{ id: `schedule-${name}`, weekday: 1, periods, room: '教学楼' }],
      },
    ],
    lessons: [
      {
        id: `lesson-${name}`,
        courseId: `course-${name}`,
        scheduleId: `schedule-${name}`,
        week,
        weekday: 1,
        periods,
      },
    ],
  });
}

function setup(t) {
  backend = { values: new Map(), messages: [], copySucceeded: true };
  const scope = vue.effectScope();
  t.after(() => scope.stop());
  const model = scope.run(() => component.setup({}, { expose() {} }));
  return model;
}

function file(name, content, overrides = {}) {
  return {
    name,
    size: Buffer.byteLength(content),
    type: 'application/json',
    lastModified: 1,
    async text() {
      return content;
    },
    ...overrides,
  };
}

test.after(() => {
  document.addEventListener = originalAddEventListener;
  document.removeEventListener = originalRemoveEventListener;
});

test('invalid personal uploads keep the loaded schedule and week selection', async (t) => {
  const model = setup(t);
  const existing = createSchedule('现有成员', 3);
  model.setPersonalSchedule(existing, 'upload');
  model.selectedCourseWeek.value = 2;

  await model.handlePersonalUpload({ file: file('invalid.json', '{') });

  assert.equal(model.personalSchedule.value.owner.name, '现有成员');
  assert.equal(model.personalSource.value, 'upload');
  assert.equal(model.selectedCourseWeek.value, 2);
  assert.deepEqual(
    model.personalStats.value.weekly.map((item) => item.hours),
    [0, 0, 1]
  );
  assert.match(model.personalError.value, /不是有效的 JSON/);
  assert.match(backend.messages.at(-1).description, /原课表.*JSON/);

  const replacement = createSchedule('新成员', 1);
  await model.handlePersonalUpload({ file: file('valid.json', JSON.stringify(replacement)) });
  assert.equal(model.personalSchedule.value.owner.name, '新成员');
  assert.equal(model.personalSource.value, 'upload');
  assert.equal(model.selectedCourseWeek.value, 0);
  assert.deepEqual(
    model.personalStats.value.weekly.map((item) => item.hours),
    [1]
  );
});

test('multi-schedule imports preserve same-name entries when a replacement is invalid', async (t) => {
  const model = setup(t);
  const existing = createSchedule('已有成员', 1);
  await model.handleFileSelect({ target: { files: [file('member.json', JSON.stringify(existing))] } });
  const previousEntry = model.uploadedFiles['member.json'];
  await model.handleFileSelect({ target: { files: [file('member.json', '{')] } });
  assert.equal(model.uploadedFiles['member.json'], previousEntry);
  assert.equal(backend.messages.at(-1).type, 'error');
  assert.match(backend.messages.at(-1).description, /member.json.*JSON/);
  backend.messages.length = 0;
  const replacement = createSchedule('新增成员', 2);

  await model.handleFileSelect({
    target: {
      files: [
        file('member.json', '{'),
        file('new-member.json', JSON.stringify(replacement)),
        file('member.json', JSON.stringify(createSchedule('第二个有效成员', 3))),
        file('member.json', '{}'),
      ],
    },
  });

  assert.equal(
    model.multiSchedule.value['周一'][0].items[0].text,
    '新增成员（第1节：1周完全空闲；第2节：全学期完全空闲）'
  );
  assert.equal(
    model.multiSchedule.value['周一'][0].items[1].text,
    '第二个有效成员（第1节：1-2周完全空闲；第2节：全学期完全空闲）'
  );
  assert.notEqual(model.uploadedFiles['member.json'], previousEntry);
  assert.equal(model.multiSchedule.value['周一'][0].summary.text, '2/2 人存在空闲或可协调时段');
  assert.deepEqual(
    model.fileList.value.map(({ filename }) => filename),
    ['new-member.json', 'member.json']
  );
  assert.equal(backend.messages.length, 1);
  assert.equal(backend.messages[0].type, 'warning');
  assert.equal(backend.messages[0].message, '已导入 2 份课表，2 个文件未导入');
  assert.match(backend.messages[0].description, /member.json.*JSON/);
});

test('batch import reports file type and size failures together', async (t) => {
  const model = setup(t);
  const files = [file('wrong.csv', ''), file('large.json', '', { size: 8 * 1024 * 1024 })];
  await model.handleFileSelect({ target: { files } });
  assert.equal(backend.messages.length, 1);
  assert.equal(backend.messages[0].type, 'error');
  assert.match(backend.messages[0].description, /wrong.csv.*JSON.*large.json.*7 MB/);
  assert.equal(model.multiScheduleLoading.value, false);
});

test('copy results distinguish clipboard failure and avoid including copied values in notices', async (t) => {
  const model = setup(t);
  model.scheduleKeyPair.value = { publicKey: 'sample-text', privateKey: 'other-sample' };
  for (const copied of [true, false]) {
    backend.copySucceeded = copied;
    await model.teacherClick({ number: 'sample-number' });
    await model.copyScheduleKey('public');
    await model.copyScheduleKey('private');
    assert.equal(backend.messages.length, 3);
    assert.ok(backend.messages.every(({ type }) => type === (copied ? 'success' : 'warning')));
    assert.doesNotMatch(JSON.stringify(backend.messages), /sample/);
    backend.messages.length = 0;
  }
});

test('a member removed during a pending import stays removed', async (t) => {
  const model = setup(t);
  const existing = createSchedule('成员甲', 1);
  await model.handleFileSelect({ target: { files: [file('member.json', JSON.stringify(existing))] } });
  let resolveContent;
  const pendingFile = file('member.json', JSON.stringify(createSchedule('成员乙', 2)), {
    text: () => new Promise((resolve) => (resolveContent = resolve)),
  });

  const pendingImport = model.handleFileSelect({ target: { files: [pendingFile] } });
  await Promise.resolve();
  model.removeFile('member.json', { stopPropagation() {} });
  resolveContent(JSON.stringify(createSchedule('成员乙', 2)));
  await pendingImport;

  assert.equal(model.uploadedFiles['member.json'], undefined);
  assert.deepEqual(model.fileList.value, []);
  assert.equal(model.multiSchedule.value['周一'][0].summary.status, 'empty');
  assert.equal(backend.messages.filter(({ type }) => type === 'success').length, 1);
});

test('the multi-schedule table and Excel export include busy members in the same totals', async (t) => {
  const model = setup(t);
  const busy = createSchedule('成员甲', 1, [1, 2]);
  await model.handleFileSelect({ target: { files: [file('busy.json', JSON.stringify(busy))] } });
  assert.deepEqual(model.multiSchedule.value['周一'][0], {
    items: [],
    summary: { status: 'none', text: '无人空闲' },
  });
  const partial = createSchedule('成员乙', 1);
  await model.handleFileSelect({ target: { files: [file('partial.JSON', JSON.stringify(partial))] } });
  const cell = model.multiSchedule.value['周一'][0];
  assert.equal(cell.items.length, 1);
  assert.equal(cell.summary.text, '1/2 人存在空闲或可协调时段');
  assert.equal(model.multiSchedule.value['周二'][0].summary.status, 'free');
  let rows;
  const originalXlsx = window.XLSX;
  t.after(() => {
    if (originalXlsx === undefined) delete window.XLSX;
    else window.XLSX = originalXlsx;
  });
  window.XLSX = {
    utils: {
      book_new: () => ({}),
      aoa_to_sheet(data) {
        rows = data;
        return {};
      },
      book_append_sheet() {},
    },
    writeFile() {},
  };
  model.exportToExcel();
  assert.equal(rows[1][1], `${cell.items[0].text}\n${cell.summary.text}`);
  assert.equal(rows.length, 6);
  model.removeFile('busy.json', { stopPropagation() {} });
  assert.equal(model.multiSchedule.value['周一'][0].summary.text, '1/1 人存在空闲或可协调时段');
});
