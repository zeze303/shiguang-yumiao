const assert = require('assert');
const api = require('../utils/api');
const ui = require('../utils/page');
let definition;
global.Page = value => { definition = value; };
require('../pages/profile-edit/index');
const app = { globalData: { session: { token: 'test' }, revision: 0 } };
global.getApp = () => app;
let toast = '', returned = 0, payload;
global.wx = {
  showToast: value => { toast = value.title; },
  navigateBack: () => { returned++; }
};
ui.guard = async page => {
  page.setData({ profile: { name: '原称呼', org: '原组织' }, role: 'volunteer' });
  return true;
};
const page = () => ({
  ...definition, data: { ...definition.data },
  setData(value) { Object.assign(this.data, value); }
});
async function main() {
  const p = page();
  await p.load();
  assert.equal(p.data.nameCount, 3);
  assert.equal(p.data.orgCount, 3);
  api.updateProfile = async value => {
    payload = value;
    return { id: '1', ...value, avatar: '', role: 'volunteer' };
  };
  p.data.name = '   ';
  await p.save();
  assert(p.data.nameError);
  assert.equal(payload, undefined);
  p.data.name = '字'.repeat(21);
  await p.save();
  assert(p.data.nameError);
  p.data.name = ' 新称呼 ';
  p.data.org = '字'.repeat(31);
  await p.save();
  assert(p.data.orgError);
  p.clearOrg();
  assert.equal(p.data.orgCount, 0);
  await p.save();
  assert.deepEqual(payload, { name: '新称呼', org: '' });
  assert.equal(app.globalData.profile.name, '新称呼');
  assert.equal(app.globalData.session.profile.org, '');
  assert.equal(app.globalData.revision, 1);
  assert.equal(toast, '资料已保存');
  assert.equal(returned, 1);
  let release, calls = 0;
  api.updateProfile = () => { calls++; return new Promise(resolve => { release = resolve; }); };
  const pending = p.save();
  await Promise.resolve();
  await p.save();
  assert.equal(calls, 1);
  assert(p.data.saving);
  release({ name: '新称呼', org: '' });
  await pending;
  assert(!p.data.saving);
  api.updateProfile = async () => { throw new Error('网络连接中断'); };
  await p.save();
  assert.equal(p.data.saveError, '网络连接中断');
  assert.equal(p.data.name, ' 新称呼 ');
  assert.equal(p.data.org, '');
  assert(!p.data.saving);
  api.updateProfile = async () => { throw new Error('所属组织无效'); };
  await p.save();
  assert.equal(p.data.orgError, '所属组织无效');

  const config = require('../config');
  config.useMock = false;
  config.baseURL = 'https://example.test/api/app';
  wx.getStorageSync = () => 'test';
  wx.request = options => {
    assert.equal(options.method, 'PATCH');
    assert.equal(options.url, 'https://example.test/api/app/profile');
    assert.deepEqual(options.data, { name: '新称呼', org: '' });
    options.success({ statusCode: 200, data: { success: true, data: { name: '新称呼', org: '' } } });
  };
  delete require.cache[require.resolve('../utils/api')];
  await require('../utils/api').updateProfile({ name: '新称呼', org: '' });

  global.Page = value => { definition = value; };
  require('../pages/profile/index');
  const profileApi = require('../utils/api');
  profileApi.students = async () => [1, 2];
  profileApi.adminStudents = async () => [{ is_paired: true }, { is_paired: true }, { is_paired: false }];
  profileApi.logs = async () => [1, 2, 3];
  profileApi.inviteCodes = async () => [1, 2, 3, 4];
  profileApi.poems = async () => [1];
  for (const role of ['admin', 'volunteer']) {
    ui.guard = async p => { p.setData({ role, profile: { name: '测试' } }); return true; };
    const p = page();
    await p.load();
    assert.deepEqual(p.data.counts, role === 'admin' ? [2, 3, 4] : [2, 3, 1]);
    assert.equal(p.data.menus[0].id, 'edit');
  }
  console.log('PASS: 资料初始化、空格/字数校验、组织清空、保存回写与返回、重复提交、失败保留输入、PATCH契约、双角色统计');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
