const test = require('node:test');
const assert = require('node:assert/strict');
const { buildData, missingRows, verifyData } = require('../scripts/seed-demo-data');
const scoring = require('../services/scoring');

test('demo corpus satisfies scores, sources, narrative and plan constraints', () => {
  const data = buildData();
  assert.equal(data.students.length, 34);
  assert.equal(data.growth_records.length, 136);
  assert.equal(data.app_companion_logs.length, 102);
  assert.equal(data.app_growth_poems.length, 34);
  assert.equal(data.app_ai_plans.length, 10);
  assert.equal(new Set(data.app_companion_logs.map(r => r.content)).size, 102);
  for (const log of data.app_companion_logs) {
    assert.ok([...log.content].length >= 40 && [...log.content].length <= 90, log.content);
    assert.match(log.created_at, /^2026-0[6-9]/);
    assert.doesNotMatch(log.content, /示例|测试/);
  }
  assert.ok(data.app_companion_logs.filter(r => r.content.includes('需留意')).length / 102 >= .15);
  for (const student of data.students) {
    const rows = data.growth_records.filter(r => r.student_id === student.id);
    for (const row of rows) {
      assert.deepEqual(scoring.calcFromSubscores(row.subscores), Object.fromEntries(Object.keys(scoring.SCOPE).map(d => [d, row[d]])));
      for (const d of Object.keys(scoring.SCOPE)) assert.ok(row[d] >= 55 && row[d] <= 88);
    }
    assert.ok(rows[3].total_score > rows[0].total_score);
    assert.ok(Object.keys(scoring.SCOPE).some(d => rows[2][d] < rows[1][d]));
    assert.ok(rows.every(r => Math.max(...Object.keys(scoring.SCOPE).map(d => r[d])) - Math.min(...Object.keys(scoring.SCOPE).map(d => r[d])) >= 8));
  }
  for (const poem of data.app_growth_poems) {
    assert.ok(poem.content.split('\n').length >= 4 && poem.content.split('\n').length <= 6);
    assert.ok(poem.cover_url);
    assert.ok(poem.sources.every(s => [...s.excerpt].length <= 40));
    assert.ok(poem.sources.some(s => data.app_companion_logs.some(l => l.id === s.id && l.student_id === poem.student_id)));
  }
  for (const plan of data.app_ai_plans) {
    assert.equal(plan.items.length, 3);
    assert.ok(plan.items.some(i => i.done) && plan.items.some(i => !i.done));
  }
  assert.ok(verifyData(data.students, data).every(r => r.ok));
});

test('natural keys preserve existing data and rerun inserts nothing', () => {
  const data = buildData();
  for (const table of ['growth_records', 'app_companion_logs', 'app_growth_poems', 'app_ai_plans']) {
    const original = structuredClone(data[table][0]);
    original.id = 'existing-real-row';
    if (table === 'growth_records') original.psychology = 42;
    if (table === 'app_growth_poems') original.content = '保留原诗';
    const snapshot = structuredClone(original);
    const pending = missingRows(table, data[table], [original]);
    assert.equal(pending.length, data[table].length - 1);
    assert.deepEqual(original, snapshot);
    assert.equal(missingRows(table, data[table], [original, ...pending]).length, 0);
  }
});
