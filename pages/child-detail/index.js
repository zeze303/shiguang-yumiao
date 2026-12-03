const api = require('../../utils/api');
const ui = require('../../utils/page');
const charts = require('../../utils/charts');
const idempotency = require('../../utils/idempotency');
const cache = require('../../utils/cache');
const TTL = 60000;

Page({
  data: {
    status: 'loading',
    student: null,
    records: [],
    logs: [],
    poems: [],
    dimension: 0,
    advice: null,
    trend: null,
    trendStatus: 'loading',
    trendError: '',
    risk: null,
    plan: null,
    planStatus: 'loading',
    planError: '',
    planBusy: false,
    planDone: 0,
    planTotal: 0,
    planProgress: 0,
    aiBusy: false,
    aiError: '',
    recordsError: '',
    logsError: '',
    poemsError: '',
    pointNote: '点击节点查看周期分数 · 0–100 分'
  },
  lastLoadAt: 0,
  onLoad(q) {
    this.id = q.id;
  },
  async onShow() {
    if (!(await ui.guard(this))) return;
    const key = this.cacheKey();
    const cached = key ? cache.get(key) : null;
    if (cached) this.applyCached(cached);
    if (cached && Date.now() - this.lastLoadAt < TTL) {
      this.refreshSections();
      return;
    }
    this.load(false);
  },
  cacheKey() {
    return this.id ? 'child:' + this.id : '';
  },
  onUnload() {
    this.unloaded = true;
  },
  load(force) {
    if (!force && this.inflight) return this.inflight;
    this.inflight = this.doLoad(force).finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  },
  async doLoad(force) {
    if (!(await ui.guard(this))) return;
    this.epoch = getApp().globalData.sessionEpoch;
    this.accountKey = (getApp().globalData.profile || {}).id;
    if (!this.id) {
      this.setData({ status: 'empty', error: '请从结对或孩子列表选择档案。' });
      return;
    }
    if (!force && this.cacheKey() && cache.get(this.cacheKey()) && this.data.student && Date.now() - this.lastLoadAt < TTL) return;
    try {
      const student = await api.student(this.id);
      this.lastLoadAt = Date.now();
      this.setData({ student, status: 'ready', error: '' });
      charts.draw(this);
      await Promise.all([this.loadRecords(), this.loadLogs(), this.loadPoems(), this.loadAdvice(), this.loadTrend(force), this.loadPlans()]);
      this.saveCache();
    } catch (e) {
      if (ui.authError(this, e)) return;
      if (this.data.student) {
        this.setData({ error: ui.errorMessage(e) });
        return;
      }
      this.setData({
        status: 'error',
        student: null,
        records: [],
        logs: [],
        poems: [],
        advice: null,
        error: ui.errorMessage(e)
      });
    }
  },
  applyCached(data) {
    this.setData({
      student: data.student,
      records: data.records,
      logs: data.logs,
      poems: data.poems,
      status: 'ready',
      error: '',
      recordsError: '',
      logsError: '',
      poemsError: ''
    });
    this.setData({ trendText: this.values(data.records, this.data.dimension) });
    charts.draw(this);
  },
  refreshSections() {
    Promise.all([this.loadRecords(), this.loadLogs(), this.loadPoems(), this.loadTrend(), this.loadPlans()]).then(() => this.saveCache());
  },
  saveCache() {
    const key = this.cacheKey();
    if (!key || !this.data.student || this.unloaded) return;
    const app = getApp();
    if (this.epoch !== app.globalData.sessionEpoch) return;
    if (this.accountKey !== (app.globalData.profile || {}).id) return;
    cache.set(
      key,
      {
        student: this.data.student,
        records: this.data.records,
        logs: this.data.logs,
        poems: this.data.poems
      },
      TTL
    );
  },
  async loadRecords() {
    try {
      const records = (await api.records(this.id))
        .sort((a, b) => a.period.localeCompare(b.period))
        .slice(-4);
      this.setData({
        records,
        recordsError: '',
        trendText: this.values(records, this.data.dimension)
      });
      charts.draw(this);
    } catch (e) {
      if (ui.authError(this, e)) return;
      this.setData({ recordsError: ui.errorMessage(e) });
    }
  },
  async loadLogs() {
    try {
      const logs = (await api.logs(this.id)).map((l) => ({
        ...l,
        date: (l.created_at || '').slice(0, 10),
        excerpt: l.content.slice(0, 60)
      }));
      this.setData({ logs, logsError: '' });
      this.updateRisk();
    } catch (e) {
      if (ui.authError(this, e)) return;
      this.setData({ logsError: ui.errorMessage(e) });
    }
  },
  async loadPoems() {
    try {
      this.setData({ poems: await api.poems(this.id), poemsError: '' });
    } catch (e) {
      if (ui.authError(this, e)) return;
      this.setData({ poemsError: ui.errorMessage(e) });
    }
  },
  async loadAdvice() {
    if (this.data.aiBusy) return;
    this.setData({ aiBusy: true });
    try {
      const advice = await api.suggest(
        this.id,
        idempotency.operation(this, 'suggestOperation', { studentId: this.id })
      );
      this.suggestOperation = null;
      idempotency.clear(this, 'suggestOperation');
      this.setData({ advice, aiError: '' });
      this.updateRisk();
    } catch (e) {
      if (ui.authError(this, e)) return;
      this.setData({ aiError: ui.errorMessage(e) });
    } finally {
      this.setData({ aiBusy: false });
    }
  },
  updateRisk() {
    const risks = [this.data.trend && this.data.trend.risk, this.data.advice && this.data.advice.risk,
      ...this.data.logs.map(log => log.risk)].filter(Boolean);
    this.setData({ risk: risks.find(risk => risk.level === 'critical') ||
      risks.find(risk => risk.level === 'attention') || null });
  },
  async loadTrend(force) {
    if (!this.id || this.trendBusy) return;
    const key = 'trend:' + this.id, cached = force ? null : cache.get(key);
    if (cached) {
      this.setData({ trend: cached, trendStatus: 'ready', trendError: '' });
      this.updateRisk();
      return;
    }
    this.trendBusy = true;
    this.setData({ trendStatus: 'loading', trendError: '', trend: null });
    try {
      const trend = await api.trend(this.id,
        idempotency.operation(this, 'trendOperation', { studentId: this.id }));
      idempotency.clear(this, 'trendOperation');
      if (this.unloaded) return;
      cache.set(key, trend, TTL);
      this.setData({ trend, trendStatus: 'ready' });
      this.updateRisk();
    } catch (e) {
      if (ui.authError(this, e) || this.unloaded) return;
      const empty = e.status === 422 && e.code === 'NO_TREND_DATA';
      if (empty) idempotency.clear(this, 'trendOperation');
      this.setData({ trend: null, trendStatus: empty ? 'empty' : 'error',
        trendError: empty ? '需要至少两期观察记录' : ui.errorMessage(e) });
      this.updateRisk();
    } finally {
      this.trendBusy = false;
    }
  },
  applyPlan(plan) {
    const items = plan && Array.isArray(plan.items) ? plan.items : [];
    const done = items.filter(item => item.done).length;
    this.setData({ plan: items.length ? plan : null, planStatus: items.length ? 'ready' : 'empty',
      planDone: done, planTotal: items.length, planProgress: items.length ? Math.round(done / items.length * 100) : 0 });
  },
  async loadPlans() {
    if (!this.id || this.plansLoading || this.data.planBusy) return;
    this.plansLoading = true;
    this.setData({ planStatus: 'loading', planError: '' });
    try {
      const plans = await api.plans(this.id);
      if (!this.unloaded) this.applyPlan(plans[0] || null);
    } catch (e) {
      if (ui.authError(this, e) || this.unloaded) return;
      this.setData({ planStatus: 'error', planError: ui.errorMessage(e) });
    } finally {
      this.plansLoading = false;
    }
  },
  async togglePlan(e) {
    if (!this.data.plan || this.data.planBusy || this.plansLoading) return;
    const previous = this.data.plan, selected = e.detail.value;
    const items = previous.items.map(item => ({ ...item, done: selected.includes(String(item.id)) }));
    const changes = items.filter((item, index) => item.done !== previous.items[index].done)
      .map(item => ({ id: item.id, done: item.done }));
    if (!changes.length) return;
    this.applyPlan({ ...previous, items });
    this.setData({ planBusy: true, planError: '' });
    try {
      const plan = await api.updatePlan(previous.id, changes);
      if (!this.unloaded) this.applyPlan(plan);
    } catch (e) {
      if (ui.authError(this, e) || this.unloaded) return;
      this.applyPlan(previous);
      this.setData({ planError: ui.errorMessage(e) + '，勾选已回滚，请重试。' });
    } finally {
      if (!this.unloaded) this.setData({ planBusy: false });
    }
  },
  values(records, dimension) {
    return records
      .map(
        (r) =>
          r.period +
          ' · ' +
          (['psychology', 'aesthetic', 'finance', 'behavior'].map((k) => r[k])[dimension] === null
            ? '暂无观察'
            : ['psychology', 'aesthetic', 'finance', 'behavior'].map((k) => r[k])[dimension] ===
                undefined
              ? '暂无观察'
              : ['psychology', 'aesthetic', 'finance', 'behavior'].map((k) => r[k])[dimension] +
                ' 分')
      )
      .join(' · ');
  },
  dim(e) {
    const dimension = +e.currentTarget.dataset.i;
    this.setData({
      dimension,
      trendText: this.values(this.data.records, dimension),
      pointNote: '点击节点查看周期分数 · 0–100 分'
    });
    charts.draw(this);
  },
  point(e) {
    const touch = e.changedTouches && e.changedTouches[0];
    if (!touch) return;
    const index = charts.hit(this, touch.x, touch.y);
    if (index !== null) {
      const record = this.data.records[index],
        value = record[['psychology', 'aesthetic', 'finance', 'behavior'][this.data.dimension]];
      this.setData({
        pointNote:
          record.period +
          ' · ' +
          this.data.student.dimensions[this.data.dimension].label +
          ' ' +
          value +
          ' 分'
      });
    }
  },
  advice() {
    ui.navigate('advice', { id: this.id });
  },
  log() {
    if (['volunteer', 'admin'].includes(this.data.role)) ui.navigate('log-create', { id: this.id });
  },
  poem() {
    if (this.data.poems.length)
      ui.navigate('poem-detail', { id: this.data.poems[0].id, studentId: this.id });
    else ui.navigate('poem-generate', { id: this.id });
  },
  logDetail(e) {
    ui.navigate('log-detail', { id: e.currentTarget.dataset.id, studentId: this.id });
  },
  contact() {
    ui.info(
      '跟进联系人',
      '结对志愿者：' +
        (this.data.student.volunteer_name || '待分配') +
        '。请通过组织已授权渠道跟进，当前接口没有电话号码。'
    );
  },
  back() {
    wx.navigateBack({
      fail: () => {
        const role = getApp().globalData.role;
        (role === 'admin' ? wx.reLaunch : wx.switchTab)({ url: ui.home(role) });
      }
    });
  },
  async onPullDownRefresh() {
    await this.load(true);
    wx.stopPullDownRefresh();
  }
});
