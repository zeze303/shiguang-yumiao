const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
process.env.SUPABASE_URL = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';

test('companion log history returns rule-based risk for the latest 20 accessible records without provider calls', async t => {
  const db = require('../services/database');
  const { createApp } = require('../server');
  const dir = await fs.mkdtemp(path.join(__dirname, '..', 'data-test-'));
  const file = path.join(dir, 'db.json');
  db.setLocalFileForTests(file);
  const contents = ['孩子今天开心地画画', '最近持续低落', '提到想伤害自己', '持续低落，持续低落，持续低落'];
  const logs = Array.from({ length: 23 }, (_, index) => ({
    id: `log-${index}`, student_id: 's1', volunteer_id: 'v', type: '探访',
    content: contents[index] || '一起阅读和画画', images: [],
    created_at: new Date(Date.UTC(2026, 0, 23 - index)).toISOString()
  }));
  await fs.writeFile(file, JSON.stringify({
    app_volunteers: [{ id: 'v', role: 'volunteer', status: 'active' }],
    app_sessions: [{ token: '1'.repeat(64), volunteer_id: 'v', expires_at: '2099-01-01' }],
    growth_students: [{ id: 's1', name: '孩子' }],
    app_relations: [{ id: 'r', volunteer_id: 'v', student_id: 's1' }],
    app_companion_logs: [...logs].reverse().concat([
      { ...logs[0], id: 'other-volunteer', volunteer_id: 'other' },
      { ...logs[0], id: 'other-student', student_id: 's2' }
    ])
  }));
  const originalFetch = global.fetch;
  let providerCalls = 0;
  global.fetch = async () => { providerCalls++; throw new Error('Provider calls are forbidden for log history'); };
  const server = createApp().listen(0, '127.0.0.1');
  t.after(async () => {
    global.fetch = originalFetch;
    await new Promise(resolve => server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true });
  });
  await new Promise(resolve => server.once('listening', resolve));
  for (const query of ['', '?student_id=s1']) {
    const response = await originalFetch(`http://127.0.0.1:${server.address().port}/api/app/companion-logs${query}`, {
      headers: { Authorization: `Bearer ${'1'.repeat(64)}` }
    });
    assert.equal(response.status, 200);
    const { success, data } = await response.json();
    assert.equal(success, true);
    assert.deepEqual(data[0].risk, { level: 'none', hits: [], advice: '建议关注并与监护人/老师沟通' });
    assert.deepEqual(data[1].risk, { level: 'attention', hits: ['需要留意的持续情绪线索'], advice: '建议关注并与监护人/老师沟通' });
    assert.deepEqual(data[2].risk, { level: 'critical', hits: ['需要留意的自身安全线索'], advice: '建议关注并与监护人/老师沟通' });
    assert.equal(data[3].risk.level, 'critical');
    assert.equal(data.length, 20);
    assert.deepEqual(data.map(log => log.id), logs.slice(0, 20).map(log => log.id));
    for (const log of data) {
      assert.deepEqual(Object.keys(log.risk).sort(), ['advice', 'hits', 'level']);
      const { risk, ...originalFields } = log;
      assert.deepEqual(originalFields, db.toCamel(logs.find(row => row.id === log.id)));
    }
  }
  assert.equal(providerCalls, 0);
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')).app_companion_logs, [...logs].reverse().concat([
    { ...logs[0], id: 'other-volunteer', volunteer_id: 'other' },
    { ...logs[0], id: 'other-student', student_id: 's2' }
  ]));
});
