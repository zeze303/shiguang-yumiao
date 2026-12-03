const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.SUPABASE_URL = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';
process.env.WX_CONTENT_SECURITY = 'false';
process.env.DEEPSEEK_API_KEY = 'mock';
const db = require('../services/database');
const ai = require('../services/ai');
const companion = require('../services/companionAI');
const security = require('../services/contentSecurity');
const output = { summary: '本期更愿意分享作品。', highlights: ['美育分有所变化'], concerns: [], suggestions: ['一起看看作品'] };
function stub(t, object, key, value) {
  const original = object[key]; object[key] = value;
  t.after(() => { object[key] = original; });
}
const record = (id, period, score, commentOverall = '') => ({ id, period, psychology: score, aesthetic: score, finance: score, behavior: score, commentOverall });

test('risk rules distinguish levels, repeated clues and harmless text', () => {
  const { detectRisk } = require('../services/risk');
  for (const text of ['想自杀', '想伤害自己', '被殴打', '遭受家暴']) assert.equal(detectRisk(text).level, 'critical', text);
  for (const text of ['持续低落', '没人关心', '父母离异', '反复提到离别']) assert.equal(detectRisk(text).level, 'attention', text);
  assert.equal(detectRisk('持续低落，持续低落，持续低落').level, 'critical');
  for (const text of ['', null, '今天一起画画，孩子很开心']) {
    assert.deepEqual(detectRisk(text), { level: 'none', hits: [], advice: '建议关注并与监护人/老师沟通' });
  }
  const risk = detectRisk('需要留意：持续低落');
  assert.ok(risk.hits.length);
  assert.equal(/监测|评估|诊断/.test(JSON.stringify(risk)), false);
});

test('trend selects adjacent distinct periods, bounds own logs, sanitizes sources and persists once', async t => {
  let records = [record('old', '2026-08', 50), record('new', '2026-10', 70, '张小明画画，电话13812345678'), record('prior', '2026-09', 60), record('duplicate', '2026年10月', 80)];
  records[1].createdAt = '2026-11-02'; records[3].createdAt = '2026-11-01';
  stub(t, db, 'listRecords', async () => records);
  stub(t, db, 'listCompanionLogs', async filters => {
    assert.deepEqual(filters, { studentId: 's', volunteerId: 'v' });
    return [
      { id: 'outside', content: '不应出现在上下文', createdAt: '2026-08-31T15:59:59Z' },
      { id: 'inside', content: '张小明持续低落，13812345678，' + '字'.repeat(1600) + '被殴打', createdAt: '2026-09-01T00:00:00Z', type: '探访' },
      { id: 'after', content: '下期素材', createdAt: '2026-10-31T16:00:00Z' }
    ];
  });
  security.setChecker(async () => ({ allowed: true })); t.after(() => security.resetChecker());
  let calls = 0, stored;
  stub(t, ai, 'generateTrend', async context => {
    calls++;
    assert.deepEqual(context.periods.map(item => item.period), ['2026-09', '2026-10']);
    assert.equal(context.periods[1].scores.psychology, 70);
    assert.equal(JSON.stringify(context).includes('不应出现在上下文'), false);
    assert.equal(JSON.stringify(context).includes('下期素材'), false);
    assert.equal(JSON.stringify(context).includes('13812345678'), false);
    assert.ok(context.recentLogs.length);
    return { ...output };
  });
  stub(t, db, 'createAiSuggestion', async value => { stored = value; return value; });
  const result = await companion.generateTrend({ id: 's', name: '张小明' }, { id: 'v' });
  assert.equal(calls, 1);
  assert.equal(stored.kind, 'trend');
  assert.deepEqual(stored.content, result);
  assert.equal(result.risk.level, 'critical');
  assert.ok(result.sources.some(source => source.id === 'inside' && source.type === 'log'));
  assert.ok(result.sources.some(source => source.id === 'new' && source.type === 'record'));
  for (const source of result.sources) {
    assert.deepEqual(Object.keys(source).sort(), ['excerpt', 'id', 'period', 'type']);
    assert.ok([...source.excerpt].length <= 40);
    assert.equal(/张小明|13812345678/.test(JSON.stringify(source)), false);
  }
  records = [record('one', '2026-10', 70), record('same', '2026年10月', 60)];
  await assert.rejects(companion.generateTrend({ id: 's' }, { id: 'v' }), { code: 'NO_TREND_DATA', status: 422 });
  records = [record('one', '2026-10', null), record('two', '2026-09', 60)];
  await assert.rejects(companion.generateTrend({ id: 's' }, { id: 'v' }), { code: 'NO_TREND_DATA' });
  assert.equal(calls, 1);
});

test('sources enrich suggest and poem including fallbacks without extra model calls', async t => {
  stub(t, db, 'listRecords', async () => [record('r', '2026-10', 60, '张小明完成了画作')]);
  stub(t, db, 'listCompanionLogs', async () => Array.from({ length: 8 }, (_, i) => ({ id: `l${i}`, content: '分享了一件小事', createdAt: `2026-10-${10 + i}` })));
  stub(t, db, 'listAiSuggestions', async () => []);
  stub(t, db, 'createAiSuggestion', async value => { assert.ok(value.content.sources.length <= 5); return value; });
  let poemStored;
  stub(t, db, 'createGrowthPoem', async value => { poemStored = value; return { ...value, id: 'p' }; });
  stub(t, require('../services/images'), 'enqueueCover', () => {});
  stub(t, ai, 'summarizeRecords', async () => ['分享小事', '一起画画']);
  let suggests = 0, poems = 0;
  stub(t, ai, 'generateSuggest', async () => { suggests++; return { status: '倾听孩子', openers: ['聊聊', '画画'], activities: ['画画', '散步', '折纸'], cautions: ['倾听', '尊重'] }; });
  stub(t, ai, 'generatePoem', async () => { poems++; return { title: '成长', content: '诗文' }; });
  security.setChecker(async () => ({ allowed: true })); t.after(() => security.resetChecker());
  const student = { id: 's', name: '张小明' }, volunteer = { id: 'v' };
  const suggested = await companion.generateSuggest(student, volunteer);
  assert.equal(suggested.sources.length, 5);
  assert.equal(suggested.risk.level, 'none');
  const poem = await companion.generatePoem(student, volunteer, '2026-10');
  assert.equal(poem.sources.length, 5); assert.deepEqual(poemStored.sources, poem.sources);
  assert.equal(suggests, 1); assert.equal(poems, 1);
  security.setChecker(async ({ content }) => ({ allowed: !content.includes('倾听孩子') && !content.includes('诗文') }));
  assert.equal((await companion.generateSuggest(student, volunteer)).sources.length, 5);
  assert.equal((await companion.generatePoem(student, volunteer, '2026-10')).sources.length, 5);
  await new Promise(resolve => setImmediate(resolve));
});

test('trend wrapper requires fixed JSON shape and passes safety instructions to provider', async t => {
  let value = output;
  stub(t, global, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body);
    assert.match(body.messages[0].content, /乡村留守儿童帮扶志愿者助手/);
    assert.match(body.messages[0].content, /家庭隐私/);
    assert.match(body.messages[1].content, /2026-10/);
    return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(value) } }] }) };
  });
  assert.deepEqual(await ai.generateTrend({ periods: [{ period: '2026-10', scores: {} }] }), output);
  for (const invalid of [{ ...output, summary: '' }, { ...output, concerns: '无' }, { ...output, suggestions: [42] }, { ...output, extra: '不允许' }]) {
    value = invalid;
    await assert.rejects(ai.generateTrend({ periods: [{ period: '2026-10' }] }), /结构无效/);
  }
});

test('trend HTTP uses aiUsage idempotency and preserves domain errors; logs return original persisted risk', async t => {
  stub(t, db, 'findSession', async () => ({ volunteerId: 'v', expiresAt: '2099-01-01' }));
  stub(t, db, 'findVolunteerById', async () => ({ id: 'v', role: 'volunteer', status: 'active' }));
  stub(t, db, 'hasRelation', async (v, s) => s === 's');
  stub(t, db, 'findStudent', async id => ({ id }));
  let attempts = 0;
  stub(t, companion, 'generateTrend', async () => { attempts++; return output; });
  stub(t, db, 'createCompanionLog', async () => ({ id: 'l', content: '持续低落', type: '探访' }));
  const server = require('../server').createApp().listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const call = async (route, body, key = require('node:crypto').randomUUID()) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/app${route}`, { method: 'POST', headers: { Authorization: `Bearer ${'1'.repeat(64)}`, 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const key = require('node:crypto').randomUUID();
  assert.equal((await call('/ai/trend', { studentId: 's' }, key)).status, 200);
  assert.deepEqual((await call('/ai/trend', { studentId: 's' }, key)).body.data, output);
  assert.equal(attempts, 1);
  assert.equal((await call('/ai/trend', { studentId: 'other' })).status, 403);
  assert.equal((await call('/ai/trend', {})).status, 400);
  companion.generateTrend = async () => { throw Object.assign(new Error('需要至少两期观察'), { status: 422, code: 'NO_TREND_DATA' }); };
  const empty = await call('/ai/trend', { studentId: 's' });
  assert.equal(empty.status, 422); assert.equal(empty.body.code, 'NO_TREND_DATA');
  const log = await call('/companion-logs', { studentId: 's', type: '探访', content: '孩子很开心' });
  assert.equal(log.body.data.risk.level, 'attention');
});
