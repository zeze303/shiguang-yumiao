const api = require('../../utils/api');
const ui = require('../../utils/page');
Page({
  data: {
    status: 'loading', error: '', name: '', org: '',
    orgOptions: ['心迹成诗项目组', '不填写'], orgIndex: 0,
    nameCount: 0, orgCount: 0, nameError: '', orgError: '', saveError: '', saving: false
  },
  onLoad() {
    this.load();
  },
  async load() {
    this.setData({ status: 'loading', error: '' });
    if (!(await ui.guard(this))) return;
    const profile = this.data.profile || {};
    const name = profile.name || '';
    const orgOptions = ['心迹成诗项目组', '不填写'];
    const org = profile.org || orgOptions[0];
    // “不填写”是清空选项；同名历史组织也保留为独立选项。
    let orgIndex = org === orgOptions[0] ? 0 : -1;
    if (orgIndex < 0) orgIndex = orgOptions.push(org) - 1;
    this.setData({ status: 'ready', name, org, orgOptions, orgIndex, nameCount: Array.from(name).length, orgCount: Array.from(org).length });
  },
  input(e) {
    const field = e.currentTarget.dataset.field;
    if (this.data.saving || field !== 'name') return;
    const value = e.detail.value;
    this.setData({ [field]: value, [field + 'Count']: Array.from(value).length, [field + 'Error']: '', saveError: '' });
  },
  changeOrg(e) {
    if (this.data.saving) return;
    const orgIndex = Number(e.detail.value);
    if (!Number.isInteger(orgIndex) || orgIndex < 0 || orgIndex >= this.data.orgOptions.length) return;
    const org = orgIndex === 1 ? '' : this.data.orgOptions[orgIndex];
    this.setData({ orgIndex, org, orgCount: Array.from(org).length, orgError: '', saveError: '' });
  },
  clearOrg() {
    this.changeOrg({ detail: { value: 1 } });
  },
  async save() {
    if (this.data.saving || this.data.status !== 'ready') return;
    const name = this.data.name.trim();
    const org = this.data.org;
    const nameError = !name ? '请填写称呼，不能只输入空格' : Array.from(name).length > 20 ? '称呼最多 20 字' : '';
    const orgError = Array.from(org).length > 30 ? '所属组织最多 30 字' : '';
    this.setData({ nameError, orgError, saveError: '' });
    if (nameError || orgError) return;
    this.setData({ saving: true });
    try {
      if (!(await ui.guard(this))) return;
      const profile = await api.updateProfile({ name, org });
      const app = getApp();
      app.globalData.profile = profile;
      app.globalData.session = { ...app.globalData.session, profile };
      app.globalData.revision++;
      wx.showToast({ title: '资料已保存', icon: 'success' });
      wx.navigateBack({
        fail: () => wx.switchTab({ url: '/pages/profile/index' })
      });
    } catch (e) {
      if (ui.authError(this, e)) return;
      // 请求层只暴露 message/code：可识别的字段错误就地显示，其余放在表单末尾。
      const message = ui.errorMessage(e);
      if (/称呼|姓名|name/i.test(message)) this.setData({ nameError: message });
      else if (/组织|org/i.test(message)) this.setData({ orgError: message });
      else this.setData({ saveError: message });
    } finally {
      this.setData({ saving: false });
    }
  }
});
