import test from 'node:test';
import assert from 'node:assert/strict';

import { parseScheduleJson, classifyScheduleFileContent } from '../src/crypto/parse.js';
import { parseIcs } from '../src/schedule/index.js';
import { parseCourseDescription, parsePeriodText } from '../src/schedule/ics-parser.js';
import { encryptSchedule, generateKeyPair } from '../src/crypto/index.js';

const ICS_FIXTURE = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//Better NXU Test//CN',
  'X-WR-TIMEZONE:Asia/Shanghai',
  'BEGIN:VEVENT',
  'UID:parse-1',
  'DTSTART;TZID=Asia/Shanghai:20260223T081000',
  'DTEND;TZID=Asia/Shanghai:20260223T094500',
  'SUMMARY:高等数学',
  'LOCATION:文荟楼101',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

test('日历保留体育项目分组，并区分多名教师和省略分组的安排', () => {
  const description = (middle) => parseCourseDescription('14:00/15:35/5-6/' + middle + '/校区甲/场地甲', {});
  const grouped = description('体育一/游泳/甲乙/丙丁');
  assert.deepEqual(grouped.groups, ['游泳']);
  assert.deepEqual(grouped.teachers, ['甲乙', '丙丁']);
  assert.equal(grouped.teacherText, '甲乙、丙丁');
  for (const value of ['高等数学/甲乙/丙丁', '体育一/甲乙/丙丁', '体育一//甲乙/丙丁', '体育一/甲乙、丙丁']) {
    const ungrouped = description(value);
    assert.deepEqual(ungrouped.groups, []);
    assert.deepEqual(ungrouped.teachers, ['甲乙', '丙丁']);
  }
});

test('日历识别带中文标记和空格的节次范围，范围无效时按起止时间计算', () => {
  assert.deepEqual(parsePeriodText('第 5 - 8 节'), [5, 6, 7, 8]);
  assert.deepEqual(parsePeriodText('第1节、第3至4节，4'), [1, 3, 4]);
  assert.deepEqual(parsePeriodText('1 3,5-6'), [1, 3, 5, 6]);
  const calendar = ICS_FIXTURE.replace(
    'SUMMARY:高等数学',
    'DESCRIPTION:08:10/09:45/1-11/高等数学/甲乙/校区甲/教室甲'
  );
  const data = parseIcs(calendar);
  assert.deepEqual(data.lessons[0].periods, [1, 2]);
  assert.equal(data.lessons[0].periodText, '1-2');
  assert.equal(data.courses[0].schedules[0].periodText, '1-2');
});

test('parseScheduleJson round-trips a valid schedule', () => {
  const schedule = parseIcs(ICS_FIXTURE);
  const restored = parseScheduleJson(JSON.stringify(schedule));

  assert.equal(restored.meta.totalCourses, 1);
  assert.equal(restored.courses[0].name, '高等数学');
});

test('parseScheduleJson distinguishes plain and encrypted error codes', () => {
  assert.throws(() => parseScheduleJson('not-json'), /文件不是有效的 JSON/);
  assert.throws(() => parseScheduleJson('not-json', true), /文件已解密，但其中不是有效的课表 JSON/);

  const invalidSchedule = JSON.stringify({
    schemaVersion: '2.0',
    courses: [{ id: 'c1' }],
    lessons: [{ courseId: 'ghost', scheduleId: 'ghost', week: 1, weekday: 1, periods: [1] }],
  });
  assert.throws(() => parseScheduleJson(invalidSchedule), /课表文件无效/);
  assert.throws(() => parseScheduleJson(invalidSchedule, true), /文件已解密，但课表内容无效/);
});

test('classifyScheduleFileContent rejects invalid JSON and oversized content', () => {
  assert.throws(() => classifyScheduleFileContent('{{{'), /文件不是有效的 JSON/);

  const bigText = 'x'.repeat(8 * 1024 * 1024);
  assert.throws(() => classifyScheduleFileContent(bigText), /课表文件不能超过 7 MB/);
});

test('classifyScheduleFileContent classifies plain schedules without size limit hit', () => {
  const schedule = parseIcs(ICS_FIXTURE);
  const result = classifyScheduleFileContent(JSON.stringify(schedule));

  assert.equal(result.kind, 'plain');
});

test(
  'classifyScheduleFileContent flags encrypted envelopes and returns header',
  { timeout: 30_000 },
  async () => {
    const schedule = parseIcs(ICS_FIXTURE);
    const keyPair = await generateKeyPair();
    const envelope = await encryptSchedule(schedule, keyPair.publicKey);

    const result = classifyScheduleFileContent(JSON.stringify(envelope));
    assert.equal(result.kind, 'encrypted');
    assert.ok(result.header);
    assert.ok(result.parsed);
  }
);

test('classifyScheduleFileContent treats non-envelope JSON as plain', () => {
  const result = classifyScheduleFileContent(JSON.stringify({ foo: 'bar' }));

  assert.equal(result.kind, 'plain');
});
