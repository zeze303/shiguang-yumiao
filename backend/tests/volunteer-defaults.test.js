const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

process.env.SUPABASE_URL = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';
const db = require('../services/database');

test('volunteer registration defaults', async t => {
  const temporary = await fs.mkdtemp(path.join(__dirname, '..', 'data-test-volunteer-defaults-'));
  const file = path.join(temporary, 'db.json');
  db.setLocalFileForTests(file);
  t.after(() => fs.rm(temporary, { recursive: true, force: true }));

  await t.test('new accounts receive a readable three-digit nickname and default organization', async () => {
    const volunteer = await db.findOrCreateVolunteer('first');
    assert.equal(volunteer.name, '志愿者001');
    assert.match(volunteer.name, /^志愿者\d{3}$/);
    assert.equal(volunteer.org, '心迹成诗项目组');
    assert.equal((await db.findVolunteerById(volunteer.id)).name, volunteer.name);
  });

  await t.test('consecutive registrations receive distinct sequential nicknames', async () => {
    const second = await db.findOrCreateVolunteer('second');
    const third = await db.findOrCreateVolunteer('third');
    assert.equal(second.name, '志愿者002');
    assert.equal(third.name, '志愿者003');
  });

  await t.test('existing accounts retain their nickname and organization, including empty values', async () => {
    const first = await db.findVolunteerByOpenid('first');
    for (const profile of [{ name: '自定义称呼', org: '原组织' }, { name: '', org: '' }]) {
      const updated = await db.updateVolunteerProfile(first.id, profile);
      assert.deepEqual(await db.findOrCreateVolunteer('first'), updated);
    }
  });

  await t.test('registration skips nicknames already used by an existing profile', async () => {
    const first = await db.findVolunteerByOpenid('first');
    const second = await db.findVolunteerByOpenid('second');
    await db.updateVolunteerProfile(first.id, { name: '志愿者004' });
    await db.updateVolunteerProfile(second.id, { name: '志愿者005' });
    assert.equal((await db.findOrCreateVolunteer('collision')).name, '志愿者006');
  });

  await t.test('simultaneous registrations have distinct names and repeated logins return one account', async () => {
    const volunteers = await Promise.all(Array.from({ length: 12 }, (_, i) => db.findOrCreateVolunteer(`parallel-${i}`)));
    assert.equal(new Set(volunteers.map(row => row.name)).size, 12);
    const all = await db.listVolunteers();
    assert.equal(new Set(all.map(row => row.name)).size, all.length);
    const repeated = await Promise.all(Array.from({ length: 5 }, () => db.findOrCreateVolunteer('same-account')));
    assert.equal(new Set(repeated.map(row => row.id)).size, 1);
    assert.equal((await db.listVolunteers()).length, all.length + 1);
  });

  await t.test('sequence expands beyond three digits instead of wrapping', async () => {
    await fs.writeFile(file, JSON.stringify({ app_volunteers: Array.from({ length: 999 }, (_, i) => ({
      id: `seed-${i}`, openid: `seed-${i}`, name: `原昵称${i}`
    })) }));
    assert.equal((await db.findOrCreateVolunteer('thousandth')).name, '志愿者1000');
  });
});
