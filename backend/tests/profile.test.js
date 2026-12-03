const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

process.env.SUPABASE_URL = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';
const db = require('../services/database');
const { createApp } = require('../server');

test('authenticated profile editing', async t => {
  const temporary = await fs.mkdtemp(path.join(__dirname, '..', 'data-test-profile-'));
  const file = path.join(temporary, 'db.json');
  db.setLocalFileForTests(file);
  await fs.writeFile(file, JSON.stringify({ app_volunteers: [
    { id: 'self', openid: 'private-self', name: '原称呼', org: '原组织', avatar: '', role: 'volunteer', status: 'active' },
    { id: 'other', openid: 'private-other', name: '另一位', org: '其他组织', role: 'volunteer', status: 'active' }
  ] }));
  const session = await db.createSession('self');
  const server = createApp().listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await fs.rm(temporary, { recursive: true, force: true });
  });
  await new Promise(resolve => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/app/profile`;
  const patch = async (body, token = session.token) => {
    const response = await fetch(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
  };

  await t.test('renames self, trims name and returns safe profile', async () => {
    const result = await patch({ name: '  新称呼  ' });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { success: true, data: { id: 'self', name: '新称呼', org: '原组织', avatar: '', role: 'volunteer' } });
    assert.equal((await db.findVolunteerById('self')).name, '新称呼');
    assert.equal((await db.findVolunteerById('other')).name, '另一位');
  });

  await t.test('updates organization without changing name and permits clearing', async () => {
    const updated = await patch({ org: '新组织' });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.data.org, '新组织');
    assert.equal(updated.body.data.name, '新称呼');
    const cleared = await patch({ org: '' });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.data.org, '');
    assert.equal((await db.findVolunteerById('self')).org, '');
  });

  await t.test('accepts exact length limits and simultaneous updates', async () => {
    const result = await patch({ name: '名'.repeat(20), org: '组'.repeat(30) });
    assert.equal(result.status, 200);
    assert.equal(result.body.data.name, '名'.repeat(20));
    assert.equal(result.body.data.org, '组'.repeat(30));
  });

  await t.test('rejects invalid input atomically, including role and identity injection', async () => {
    const before = await db.findVolunteerById('self');
    for (const body of [
      {}, [], null, { name: '' }, { name: ' \t ' }, { name: '名'.repeat(21) },
      { org: '组'.repeat(31) }, { name: null }, { org: null }, { name: 123 }, { org: [] },
      { name: '首\n尾' }, { name: '\n姓名' }, { name: '首\r尾' }, { name: '首\u2028尾' },
      { name: '<b>姓名</b>' }, { role: 'admin' }, { name: '越权', role: 'admin' },
      { name: '越权', id: 'other' }, { org: '越权', openid: 'private-other' },
      { name: '有效', org: '组'.repeat(31) }, { avatar: 'unexpected' }
    ]) {
      const result = await patch(body);
      assert.equal(result.status, 400, JSON.stringify(body));
      assert.equal(result.body.success, false);
      assert.equal(result.body.data, null);
    }
    assert.deepEqual(await db.findVolunteerById('self'), before);
    assert.equal((await db.findVolunteerById('other')).org, '其他组织');
  });

  await t.test('rejects missing and invalid sessions', async () => {
    assert.equal((await patch({ name: '访客' }, null)).status, 401);
    assert.equal((await patch({ name: '访客' }, 'a'.repeat(64))).status, 401);
  });

  await t.test('database update allowlist never changes identity or role', async () => {
    const updated = await db.updateVolunteerProfile('self', { org: '', role: 'admin', id: 'other', openid: 'injected' });
    assert.equal(updated.id, 'self');
    assert.equal(updated.role, 'volunteer');
    assert.equal(updated.openid, 'private-self');
    assert.equal(updated.org, '');
    assert.equal(await db.updateVolunteerProfile('missing', { name: '无账号' }), null);
  });

  await t.test('new accounts receive default organization but existing cleared organization stays empty', async () => {
    const created = await db.findOrCreateVolunteer('new-profile-user');
    assert.equal(created.org, '拾光育苗项目组');
    await db.updateVolunteerProfile(created.id, { org: '' });
    assert.equal((await db.findOrCreateVolunteer('new-profile-user')).org, '');
    const guestSession = await db.createSession(created.id);
    const result = await patch({ name: '游客称呼' }, guestSession.token);
    assert.equal(result.status, 200);
    assert.equal(result.body.data.role, 'guest');
    assert.equal(result.body.data.org, '');
  });

  await t.test('browser preflight permits PATCH', async () => {
    const response = await fetch(url, { method: 'OPTIONS', headers: {
      Origin: 'https://example.test', 'Access-Control-Request-Method': 'PATCH',
      'Access-Control-Request-Headers': 'authorization,content-type'
    } });
    assert.equal(response.status, 204);
    assert.ok(response.headers.get('access-control-allow-methods').split(',').includes('PATCH'));
  });
});
