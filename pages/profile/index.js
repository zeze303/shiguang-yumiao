const api = require('../../utils/api');
const ui = require('../../utils/page');
Page({
  data: { status: 'loading', error: '', counts: [0, 0, 0], menus: [] },
  onShow() {
    this.load();
  },
  async load() {
    if (!(await ui.guard(this))) return;
    try {
      if (['volunteer', 'admin'].includes(this.data.role)) {
        const [s, l, p] = await Promise.all([
          this.data.role === 'admin' ? api.adminStudents() : api.students(),
          api.logs(),
          this.data.role === 'admin' ? api.inviteCodes() : api.poems()
        ]);
        const pairedCount = this.data.role === 'admin'
          ? s.filter((student) => student.is_paired === true).length
          : s.length;
        this.setData({ counts: [pairedCount, l.length, p.length] });
      }
      this.setData({
        status: this.data.profile ? 'ready' : 'empty',
        error: '',
        initial: (Array.from(String((this.data.profile && this.data.profile.name) || '苗').replace(/[*＊\s]/g, ''))[0]) || '苗',
        menus:
          this.data.role === 'admin'
            ? [
                { id: 'edit', icon: 'user', text: '编辑资料' },
                { id: 'overview', icon: 'grid', text: '管理总览' },
                { id: 'students', icon: 'sprout', text: '孩子管理' },
                { id: 'volunteers', icon: 'users', text: '志愿者管理' },
                { id: 'invites', icon: 'shield', text: '邀请码管理' }
              ]
            : [
                { id: 'edit', icon: 'user', text: '编辑资料' },
                { id: 'pairing', icon: 'link', text: '结对管理' },
                { id: 'logs', icon: 'pencil', text: '我的陪伴记录' }
              ],
        helpMenus: [
          { id: 'redeem', icon: 'shield', text: '邀请码认证' },
          { id: 'privacy', icon: 'shield', text: '隐私与信息保护' },
          { id: 'help', icon: 'help', text: '使用帮助与反馈' },
          { id: 'about', icon: 'sprout', text: '关于拾光育苗' }
        ]
      });
    } catch (e) {
      if (ui.authError(this, e)) return;
      this.setData({ status: 'error', error: ui.errorMessage(e) });
    }
  },
  menu(e) {
    const name = e.currentTarget.dataset.id;
    if (name === 'edit') {
      ui.navigate('profile-edit');
      return;
    }
    if (name === 'invites') {
      ui.navigate('invite-codes');
      return;
    }
    if (name === 'redeem') {
      ui.navigate('redeem');
      return;
    }
    if (['overview', 'students'].includes(name)) {
      ui.navigate(name);
      return;
    }
    if (name === 'pairing') {
      ui.navigate('pairing');
      return;
    }
    if (['logs', 'volunteers'].includes(name)) {
      (name === 'volunteers' ? wx.reLaunch : wx.switchTab)({ url: '/pages/' + name + '/index' });
      return;
    }
    const copy = {
      privacy:
        '仅在结对授权范围读取孩子档案。分享卡默认匿名，陪伴记录仅提交文字，不进入公开分享。正式发布前需接入完整隐私协议和未成年人授权流程。',
      help: '从我的结对进入档案，查看建议，再记录陪伴。反馈渠道待组织提供。',
      about: '心迹成诗的志愿者陪伴助手。成长有迹，心自成诗。当前阶段使用虚构示例数据。',
      assign: '管理端结对分配在下一阶段实现，当前不会修改关系。',
      alerts: '预警汇总完整流程在下一阶段实现，请在总览查看占位提醒。'
    };
    ui.info(e.currentTarget.dataset.title, copy[name]);
  },
  async login() {
    if (this.data.loginBusy) return;
    this.setData({ loginBusy: true });
    try {
      const session = await getApp().ensureSession();
      if (session.role === 'guest') {
        ui.enter('guest');
        return;
      }
      await this.load();
    } catch (e) {
      this.setData({ status: 'error', error: ui.errorMessage(e) });
    } finally {
      this.setData({ loginBusy: false });
    }
  },
  logout() {
    if (this.data.logoutBusy) return;
    wx.showModal({
      title: '退出登录',
      content: '将撤销服务器会话并清除本机登录凭证和草稿。',
      confirmText: '退出登录',
      success: async (r) => {
        if (!r.confirm) return;
        this.setData({ logoutBusy: true });
        const confirmed = await getApp().logout();
        wx.showToast({
          title: confirmed ? '已退出登录' : '本机已退出，服务器会话撤销未确认',
          icon: 'none',
          duration: 3000
        });
      }
    });
  }
});
