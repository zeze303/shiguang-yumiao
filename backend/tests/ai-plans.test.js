const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
process.env.SUPABASE_URL = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';
process.env.WX_CONTENT_SECURITY = 'false';
const db = require('../services/database');
const companion = require('../services/companionAI');
const ai = require('../services/ai');
const security = require('../services/contentSecurity');
function stub(t, object, key, value) {
  const original = object[key]; object[key] = value;
  t.after(() => { object[key] = original; });
}
async function storage(t) {
  const file = path.join(__dirname, '..', 'data', `plans-test-${crypto.randomUUID()}.json`);
  db.setLocalFileForTests(file);
  t.after(() => fs.rm(file, { force: true }));
}
test('plan generation reuses safe suggest activities, persists AI-labelled tasks without saving suggestions', async t => {
  await storage(t);
  stub(t, db, 'listRecords', async () => []);
  stub(t, db, 'listCompanionLogs', async () => [{ id: 'log', content: '张小明分享画作', createdAt: '2026-10-01' }]);
  stub(t, db, 'listAiSuggestions', async () => []);
  stub(t, db, 'createAiSuggestion', async () => assert.fail('plan must not alter suggestion history'));
  stub(t, ai, 'summarizeRecords', async context => {
    assert.equal(JSON.stringify(context).includes('张小明'), false);
    return ['分享画作', '愿意一起活动'];
  });
  let calls = 0;
  stub(t, ai, 'generateSuggest', async () => {
    calls++;
    return { status: '尊重孩子的表达', openers: ['聊聊', '看看'], activities: ['一起画画', '散步', '折纸'], cautions: ['尊重意愿', '不追问'] };
  });
  const reviewed = [];
  security.setChecker(async ({ content }) => { reviewed.push(content); return { allowed: true }; });
  t.after(() => security.resetChecker());
  const plan = await companion.generatePlan({ id: 's', name: '张小明' }, { id: 'v' });
  assert.equal(calls, 1);
  assert.equal(plan.status, 'active');
  assert.equal(plan.studentId, 's'); assert.equal(plan.volunteerId, 'v');
  assert.match(plan.period, /^\d{4}-\d{2}$/);
  assert.equal(plan.items.length, 3);
  assert.equal(new Set(plan.items.map(item => item.id)).size, 3);
  for (const item of plan.items) {
    assert.match(item.text, /AI/); assert.ok(item.goal); assert.equal(item.minutes, 5);
    assert.equal(item.done, false); assert.equal(item.done_at, null);
  }
  assert.ok(reviewed.some(text => text.includes('done_at') && text.includes('AI')));
  assert.deepEqual(await db.getPlan(plan.id), plan);
  assert.equal(JSON.stringify(plan).includes('张小明'), false);
});
test('plan rejects failed final content review without persisting', async t => {
  await storage(t);
  stub(t, db, 'listRecords', async () => []);
  stub(t, db, 'listCompanionLogs', async () => []);
  security.setChecker(async ({ content }) => ({ allowed: !content.includes('done_at') }));
  t.after(() => security.resetChecker());
  await assert.rejects(companion.generatePlan({ id: 's' }, { id: 'v' }), { status: 422 });
  assert.deepEqual(await db.listPlans({ studentId: 's' }), []);
});
test('plan fallback rejects private model output and retains human guidance for risk clues', async t => {
  await storage(t);
  stub(t, db, 'listRecords', async () => []);
  stub(t, db, 'listCompanionLogs', async () => [{ id: 'l', content: '持续低落', createdAt: '2026-10-01' }]);
  stub(t, db, 'listAiSuggestions', async () => []);
  stub(t, ai, 'summarizeRecords', async () => ['记录有需要留意的线索', '尊重意愿']);
  stub(t, ai, 'generateSuggest', async () => ({ status: '陪伴', openers: [], activities: ['找张小明一起画画'], cautions: [] }));
  security.setChecker(async () => ({ allowed: true })); t.after(() => security.resetChecker());
  const plan = await companion.generatePlan({ id: 's', name: '张小明' }, { id: 'v' });
  assert.equal(JSON.stringify(plan).includes('张小明'), false);
  assert.equal(plan.items.length, 3);
  assert.ok(plan.items.every(item => item.goal.includes('监护人或老师')));
});
test('plan database limits newest ten, preserves task content, timestamps and concurrent partial updates', async t => {
  await storage(t);
  let plan;
  for (let i = 0; i < 12; i++) plan = await db.createPlan({ studentId: 's', volunteerId: 'v', period: '2026-10', createdAt: `2026-10-${String(i + 1).padStart(2, '0')}T00:00:00Z`, items: [{ id: 'a', text: 'AI 生成：画画', goal: '分享', minutes: 5, done: false, done_at: null }, { id: 'b', text: 'AI 生成：折纸', goal: '合作', minutes: 5, done: false, done_at: null }] });
  const rows = await db.listPlans({ studentId: 's' });
  assert.equal(rows.length, 10); assert.equal(rows[0].id, plan.id);
  assert.deepEqual(await db.listPlans({ studentId: 'other' }), []);
  await Promise.all([db.updatePlanItems(plan.id, [{ id: 'a', done: true }]), db.updatePlanItems(plan.id, [{ id: 'b', done: true }])]);
  const checked = await db.getPlan(plan.id);
  assert.ok(checked.items.every(item => item.done && Number.isFinite(Date.parse(item.done_at))));
  const repeated = await db.updatePlanItems(plan.id, [{ id: 'a', done: true }]);
  assert.equal(repeated.items[0].done_at, checked.items[0].done_at);
  const undone = await db.updatePlanItems(plan.id, [{ id: 'a', done: false }]);
  assert.equal(undone.items[0].done_at, null); assert.equal(undone.items[1].done, true);
  assert.equal(undone.items[0].text, plan.items[0].text);
  await assert.rejects(db.updatePlanItems(plan.id, [{ id: 'missing', done: true }]), { status: 400 });
  assert.deepEqual(await db.getPlan(plan.id), undone);
  assert.equal(await db.getPlan('missing'), null);
});
test('plan HTTP generation/list/check enforce relation, validate input, reuse idempotency and allow admin', async t => {
  await storage(t);
  let role = 'volunteer', related = true, calls = 0;
  stub(t, db, 'findSession', async () => ({ volunteerId: 'v', expiresAt: '2099-01-01' }));
  stub(t, db, 'findVolunteerById', async () => ({ id: 'v', role, status: 'active' }));
  stub(t, db, 'hasRelation', async (v, s) => related && s === 's');
  stub(t, db, 'findStudent', async id => ({ id, name: '张小明' }));
  stub(t, companion, 'generatePlan', async () => {
    calls++;
    return db.createPlan({ studentId: 's', volunteerId: 'v', period: '2026-10', items: [{ id: 'a', text: 'AI 生成：画画', goal: '表达', minutes: 5, done: false, done_at: null }] });
  });
  const server = require('../server').createApp().listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const call = async (route, method = 'GET', body, key) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/app${route}`, { method, headers: { Authorization: `Bearer ${'1'.repeat(64)}`, 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: res.status, body: await res.json() };
  };
  const key = crypto.randomUUID();
  assert.equal((await call('/plans', 'POST', {})).status, 400);
  assert.equal((await call('/plans', 'POST', { studentId: 's' })).status, 400);
  const generated = await call('/plans', 'POST', { studentId: 's' }, key);
  assert.equal(generated.status, 200);
  const plan = generated.body.data;
  assert.deepEqual((await call('/plans', 'POST', { studentId: 's' }, key)).body.data, plan);
  assert.equal(calls, 1);
  assert.equal((await call('/ai/suggest', 'POST', { studentId: 's' }, key)).status, 409);
  assert.deepEqual((await call('/plans?student_id=s')).body.data, [plan]);
  assert.equal((await call('/plans')).status, 400);
  const route = `/plans/${plan.id}`;
  assert.equal((await call(route, 'PATCH', { items: [{ id: 'a', done: true }] })).body.data.items[0].done, true);
  assert.equal((await call('/plans?student_id=s')).body.data[0].items[0].done, true);
  assert.equal((await call('/plans', 'POST', { studentId: 's' }, key)).body.data.items[0].done, true);
  assert.equal(calls, 1);
  for (const items of [[], null, [{ id: 'a', done: 'yes' }], [{ id: 'a', done: false, text: '覆盖' }], [{ id: 'a', done: true }, { id: 'a', done: false }], [{ id: 'missing', done: true }]]) {
    assert.equal((await call(route, 'PATCH', { items })).status, 400);
  }
  assert.equal((await call(`/plans/${crypto.randomUUID()}`, 'PATCH', { items: [{ id: 'a', done: true }] })).status, 404);
  related = false;
  assert.equal((await call('/plans', 'POST', { studentId: 's' }, key)).status, 403);
  assert.equal((await call('/plans?student_id=s')).status, 403);
  assert.equal((await call(route, 'PATCH', { items: [{ id: 'a', done: false }] })).status, 403);
  assert.equal(calls, 1);
  role = 'admin';
  assert.equal((await call('/plans?student_id=s')).status, 200);
  assert.equal((await call(route, 'PATCH', { items: [{ id: 'a', done: false }] })).status, 200);
  assert.equal((await call('/plans', 'POST', { studentId: 's' }, crypto.randomUUID())).status, 200);
  role = 'guest';
  assert.equal((await call('/plans?student_id=s')).status, 403);
});
