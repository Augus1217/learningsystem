// 會考／學測預設日期推算的迴歸測試
// 執行：node --test tests/exam_dates.test.mjs
import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const {
  defaultBigExam,
  schoolYearStart,
  thirdWeekendOfMay,
  gsatDates,
  advanceGrade,
} = require('../src/exam-dates.js');

const NOW = new Date('2026-11-24T12:00:00');

test('國二：117 會考（2028 五月第三個週末）', () => {
  const r = defaultBigExam('國二', NOW);
  assert.equal(r.kind, 'cap');
  assert.equal(r.label, '國中教育會考');
  assert.equal(r.name, '117 會考');
  assert.deepEqual(r.dates, ['2028-05-20', '2028-05-21']);
});

test('國三：116 會考（2027/5/15-16）', () => {
  const r = defaultBigExam('國三', NOW);
  assert.equal(r.name, '116 會考');
  assert.deepEqual(r.dates, ['2027-05-15', '2027-05-16']);
});

test('國一：118 會考（2029/5/19-20）', () => {
  const r = defaultBigExam('國一', NOW);
  assert.equal(r.name, '118 會考');
  assert.deepEqual(r.dates, ['2029-05-19', '2029-05-20']);
});

test('高三：116 學測（2027/1/15-17）', () => {
  const r = defaultBigExam('高三', NOW);
  assert.equal(r.kind, 'gsat');
  assert.equal(r.label, '大學學測');
  assert.equal(r.name, '116 學測');
  assert.deepEqual(r.dates, ['2027-01-15', '2027-01-16', '2027-01-17']);
});

test('高二：117 學測（2028/1/14-16，避開 1/26 春節）', () => {
  const r = defaultBigExam('高二', NOW);
  assert.equal(r.name, '117 學測');
  assert.deepEqual(r.dates, ['2028-01-14', '2028-01-15', '2028-01-16']);
});

test('高一：118 學測（2029/1/19-21）', () => {
  const r = defaultBigExam('高一', NOW);
  assert.equal(r.name, '118 學測');
  assert.deepEqual(r.dates, ['2029-01-19', '2029-01-20', '2029-01-21']);
});

test('沒有年級時不推算', () => {
  assert.equal(defaultBigExam(null, NOW), null);
  assert.equal(defaultBigExam('', NOW), null);
});

test('第三個週末計算', () => {
  assert.deepEqual(thirdWeekendOfMay(2028), ['2028-05-20', '2028-05-21']);
});

test('學測遇到 2023 春節（1/22）往前一週', () => {
  assert.deepEqual(gsatDates(2023), ['2023-01-13', '2023-01-14', '2023-01-15']);
});

test('一月仍算前一個學年度', () => {
  assert.equal(schoolYearStart(new Date('2027-01-10T12:00:00')), 2026);
  const r = defaultBigExam('國二', new Date('2027-01-10T12:00:00'));
  assert.equal(r.name, '117 會考');
  assert.deepEqual(r.dates, ['2028-05-20', '2028-05-21']);
});

test('升年級：國二 → 國三（同為國中，考試類型不變）', () => {
  const r = advanceGrade('國二', 2025, 2026);
  assert.equal(r.grade, '國三');
  assert.equal(r.advanced, true);
  assert.equal(r.kindChanged, false);
});

test('升年級：國二 → 高二（跨國中／高中，考試類型改變）', () => {
  const r = advanceGrade('國二', 2025, 2028);
  assert.equal(r.grade, '高二');
  assert.equal(r.advanced, true);
  assert.equal(r.kindChanged, true);
});

test('升年級：高三不再往上，但學年度仍會更新', () => {
  const r = advanceGrade('高三', 2025, 2027);
  assert.equal(r.grade, '高三');
  assert.equal(r.advanced, false);
  assert.equal(r.steps, 2);
});

test('升年級：沒有年級或沒有學年度記錄時不動', () => {
  assert.equal(advanceGrade(null, 2025, 2026).advanced, false);
  assert.equal(advanceGrade('國二', 0, 2026).advanced, false);
});
