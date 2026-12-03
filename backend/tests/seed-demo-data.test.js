const test = require('node:test');
const assert = require('node:assert/strict');
const { buildData, missingRows, resolvePoemSources, verifyData } = require('../scripts/seed-demo-data');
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
  assert.ok(verifyData(data.students, data).every(r => r.profileOk && r.demoOk));
});

test('source conflicts skip poems without changing existing records', () => {
  for (const table of ['growth_records', 'app_companion_logs']) {
    const demo = buildData();
    const actual = structuredClone(demo);
    const source = demo.app_growth_poems[0].sources.find(s => s.type === (table === 'growth_records' ? 'record' : 'log'));
    const row = actual[table].find(r => r.id === source.id);
    row[table === 'growth_records' ? 'comment_overall' : 'content'] = '不同的真实经历';
    const snapshot = structuredClone(actual);
    const result = resolvePoemSources(demo.app_growth_poems, demo, actual);
    assert.equal(result.poems.length, 33);
    assert.equal(result.conflicts[0].student_id, demo.students[0].id);
    assert.equal(result.conflicts[0].status, 'conflict');
    assert.deepEqual(actual, snapshot);
    assert.equal(demo.app_growth_poems[0].sources.find(s => s.type === source.type).id, source.id);
  }
});

test('identical content reuses actual source IDs and remains idempotent', () => {
  const demo = buildData();
  const actual = structuredClone(demo);
  for (const source of demo.app_growth_poems[0].sources) {
    const table = source.type === 'record' ? 'growth_records' : 'app_companion_logs';
    actual[table].find(r => r.id === source.id).id = `actual-${source.type}`;
  }
  const result = resolvePoemSources(demo.app_growth_poems, demo, actual);
  assert.equal(result.conflicts.length, 0);
  assert.deepEqual(result.poems[0].sources.map(s => s.id), ['actual-log', 'actual-record']);
  assert.equal(missingRows('app_growth_poems', result.poems, actual.app_growth_poems).length, 0);
});

test('verification rejects empty, missing and cross-child poem sources', () => {
  for (const sources of [[], [{ type: 'log', id: 'missing' }], [{ type: 'log', id: buildData().app_companion_logs[3].id }]]) {
    const data = buildData();
    data.app_growth_poems[0].sources = sources;
    const result = verifyData(data.students, data)[0];
    assert.equal(result.profileOk, true);
    assert.equal(result.demoOk, false);
    assert.match(result.demoErrors.join(';'), /来源/);
  }
});

test('verification rejects wrong subscore counts and sums in target periods', () => {
  for (const mutate of [r => r.psychology++, r => delete r.subscores.psychology.emotion, r => { r.subscores.finance.extra = 0; }]) {
    const data = buildData();
    mutate(data.growth_records[0]);
    const result = verifyData(data.students, data)[0];
    assert.equal(result.profileOk, true);
    assert.equal(result.demoOk, false);
    assert.match(result.demoErrors.join(';'), /子指标/);
  }
});

test('verification requires the fixed ten target children to have three-item target-period plans', () => {
  for (const mutate of [d => d.app_ai_plans.shift(), d => d.app_ai_plans[0].items.pop(), d => { d.app_ai_plans[0].period = '2026-08'; }]) {
    const data = buildData();
    mutate(data);
    const result = verifyData(data.students, data)[0];
    assert.equal(result.profileOk, true);
    assert.equal(result.demoOk, false);
    assert.match(result.demoErrors.join(';'), /计划/);
    assert.equal(verifyData(data.students, data)[10].demoOk, true);
  }
});

test('verification accepts database JSON-string subscores and rejects malformed JSON', () => {
  const data = buildData();
  for (const row of data.growth_records) row.subscores = JSON.stringify(row.subscores);
  assert.ok(verifyData(data.students, data).every(r => r.demoOk));
  data.growth_records[0].subscores = '{broken';
  assert.equal(verifyData(data.students, data)[0].demoOk, false);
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
