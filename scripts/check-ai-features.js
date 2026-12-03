const assert = require('assert');
module.exports = async function checkAiFeatures() {
  const api = require('../utils/api'), config = require('../config'), ui = require('../utils/page');
  const cache = require('../utils/cache');
  const fs = require('fs'), path = require('path');
  const originalToast = wx.showToast;
  wx.showToast = () => {};
  const saved = { ...config }, request = wx.request, guard = ui.guard, authError = ui.authError;
  const makePage = name => {
    let definition;
    global.Page = value => { definition = value; };
    const file = require.resolve('../pages/' + name + '/index');
    delete require.cache[file]; require(file);
    return { ...definition, id: 'ai-test', data: JSON.parse(JSON.stringify(definition.data)), setData(value) { Object.assign(this.data, value); } };
  };
  try {
    config.useMock = false; config.baseURL = 'https://example.test/api/app';
    ui.guard = async () => true; ui.authError = () => false;
    const calls = []; let response = {}, failure;
    wx.request = options => {
      calls.push(options);
      if (failure) options.success({ statusCode: failure.status, data: { success: false, code: failure.code, message: '测试错误' } });
      else options.success({ statusCode: 200, data: { success: true, data: response } });
    };
    assert.equal(typeof api.trend, 'function', '趋势 API 应存在');
    await api.trend('ai-test', 'trend-key');
    assert(calls[0].url.endsWith('/ai/trend')); assert.equal(calls[0].method, 'POST');
    assert.deepEqual(calls[0].data, { studentId: 'ai-test' }); assert.equal(calls[0].header['Idempotency-Key'], 'trend-key');
    await api.createPlan('ai-test', 'plan-key'); assert.equal(calls[1].header['Idempotency-Key'], 'plan-key');
    response = []; await api.plans('ai-test'); assert.deepEqual(calls[2].data, { student_id: 'ai-test' });
    response = { id: 'p/1', items: [] }; await api.updatePlan('p/1', [{ id: 'a', done: true }]);
    assert(calls[3].url.endsWith('/plans/p%2F1')); assert.equal(calls[3].method, 'PATCH');
    assert.deepEqual(calls[3].data, { items: [{ id: 'a', done: true }] });
    const sources = Array.from({ length: 7 }, (_, id) => ({ id, period: '2026-10', excerpt: '观察线索' }));
    let component;
    global.Component = value => { component = value; };
    const componentFile = require.resolve('../components/ai-sources/index');
    delete require.cache[componentFile]; require(componentFile);
    const sourceView = { data: {}, setData(value) { Object.assign(this.data, value); } };
    component.observers.sources.call(sourceView, sources); assert.equal(sourceView.data.entries.length, 5);
    component.methods.toggle.call(sourceView); assert.equal(sourceView.data.expanded, true);
    component.observers.sources.call(sourceView, []); assert.equal(sourceView.data.entries.length, 0); assert.equal(sourceView.data.expanded, false);
    for (const [page, binding] of [['advice', 'suggestion.sources'], ['poem-detail', 'poem.sources'], ['child-detail', 'trend.sources']]) {
      assert(fs.readFileSync(path.join(__dirname, '../pages', page, 'index.wxml'), 'utf8').includes('sources="{{' + binding + '}}"'));
    }
    const riskMarkup = fs.readFileSync(path.join(__dirname, '../components/risk-card/index.wxml'), 'utf8');
    for (const text of ['attention', 'critical', 'AI 仅提示线索，不作诊断', '请尽快联系监护人/老师']) assert(riskMarkup.includes(text));
    const child = makePage('child-detail'); cache.clear();
    response = { summary: '变化', highlights: ['主动分享'], concerns: [], suggestions: ['一起画画'], sources: [], risk: { level: 'attention' } };
    await child.loadTrend(); assert.equal(child.data.trendStatus, 'ready');
    const count = calls.length; await child.loadTrend(); assert.equal(calls.length, count, '60s缓存命中不重复生成');
    const now = Date.now; Date.now = () => now() + 60001;
    try { await child.loadTrend(); assert.equal(calls.length, count + 1, '缓存过期重新生成'); } finally { Date.now = now; }
    cache.invalidate('trend:ai-test'); failure = { status: 422, code: 'NO_TREND_DATA' };
    await child.loadTrend(); assert.equal(child.data.trendStatus, 'empty'); assert.equal(child.data.trendError, '需要至少两期观察记录');
    failure = { status: 503 }; await child.loadTrend(); assert.equal(child.data.trendStatus, 'error');
    failure = null; response = []; await child.loadPlans(); assert.equal(child.data.planStatus, 'empty');
    const plan = { id: 'plan', items: [{ id: 'a', text: '画画', done: false }, { id: 'b', text: '散步', done: true }] };
    response = [plan]; await child.loadPlans(); assert.equal(child.data.planDone, 1); assert.equal(child.data.planTotal, 2);
    failure = { status: 503 }; await child.togglePlan({ detail: { value: ['a', 'b'] } });
    assert.equal(child.data.plan.items[0].done, false, '失败回滚'); assert.equal(child.data.planDone, 1); assert(child.data.planError);
    failure = null; response = { ...plan, items: plan.items.map(item => ({ ...item, done: true })) };
    await child.togglePlan({ detail: { value: ['a', 'b'] } }); assert.equal(child.data.planDone, 2);
    const advice = makePage('advice'), keys = [];
    wx.request = options => { keys.push(options.header['Idempotency-Key']); options.fail({ errMsg: 'network error' }); };
    await advice.addPlan(); await advice.addPlan(); assert.equal(keys[0], keys[1], '计划失败重试复用幂等键');
    wx.request = options => { keys.push(options.header['Idempotency-Key']); options.success({ statusCode: 200, data: { success: true, data: plan } }); };
    await advice.addPlan(); assert.equal(keys[1], keys[2]); assert.equal(advice.data.planAdded, true);
    await advice.addPlan(); assert.equal(keys.length, 3, '成功后不重复提交');
    response = { id: 'log-risk', studentId: 'ai-test', risk: { level: 'critical' } };
    wx.request = options => options.success({ statusCode: 200, data: { success: true, data: response } });
    await api.createLog({ studentId: 'ai-test', type: '活动', content: '观察记录' });
    response = [{ id: 'log-risk', studentId: 'ai-test' }]; assert.equal((await api.logs('ai-test'))[0].risk.level, 'critical');
    ui.clearPage(child, '失效'); assert.equal(child.data.plan, null); assert.equal(child.data.trend, null);
    console.log('PASS: 趋势/计划接口契约、60s缓存、趋势四态、计划空态/勾选/失败回滚、幂等重试、风险保留、会话清理');
  } finally { Object.assign(config, saved); wx.request = request; wx.showToast = originalToast; ui.guard = guard; ui.authError = authError; cache.clear(); }
};
if (require.main === module) {
  const store = {};
  global.wx = { getStorageSync: k => store[k], setStorageSync: (k, v) => { store[k] = v; }, removeStorageSync: k => { delete store[k]; } };
  global.getApp = () => ({ globalData: { sessionEpoch: 0, profile: { id: 'v' } } });
  module.exports().catch(error => { console.error(error); process.exitCode = 1; });
}
