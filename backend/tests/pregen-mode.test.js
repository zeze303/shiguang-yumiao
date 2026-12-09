const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
process.env.SUPABASE_URL = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';
const db = require('../services/database');
const pregen = require('../services/pregen');

async function storage(t) {
  const file = path.join(__dirname, '..', 'data', `pregen-test-${crypto.randomUUID()}.json`);
  db.setLocalFileForTests(file);
  t.after(() => fs.rm(file, { force: true }));
}

test('体验版令牌：未配置时一律不走 live，令牌匹配才放行', () => {
  const original = process.env.EXPERIENCE_TOKEN;
  const fakeReq = token => ({ get: name => (name.toLowerCase() === 'x-experience-token' ? token : '') });
  delete process.env.EXPERIENCE_TOKEN;
  assert.equal(pregen.isExperience(fakeReq('abc')), false);
  process.env.EXPERIENCE_TOKEN = 'secret-demo';
  assert.equal(pregen.isExperience(fakeReq('secret-demo')), true);
  assert.equal(pregen.isExperience(fakeReq('secret-demo ')), true);
  assert.equal(pregen.isExperience(fakeReq('wrong')), false);
  assert.equal(pregen.isExperience(fakeReq('')), false);
  assert.equal(pregen.isExperience({}), false);
  if (original === undefined) delete process.env.EXPERIENCE_TOKEN; else process.env.EXPERIENCE_TOKEN = original;
});

test('预生成模式默认开启，仅 AI_MODE=live 时关闭', () => {
  const env = process.env.AI_MODE;
  const nodeEnv = process.env.NODE_ENV;
  delete process.env.AI_MODE;
  delete process.env.NODE_ENV;
  assert.equal(pregen.enabled(), false);
  process.env.NODE_ENV = 'production';
  assert.equal(pregen.enabled(), true);
  process.env.AI_MODE = 'live';
  assert.equal(pregen.enabled(), false);
  process.env.AI_MODE = 'pregen';
  process.env.NODE_ENV = 'development';
  assert.equal(pregen.enabled(), true);
  if (env === undefined) delete process.env.AI_MODE; else process.env.AI_MODE = env;
  if (nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = nodeEnv;
});

test('预生成模式取该孩子最近一条建议，不触发模型调用', async t => {
  await storage(t);

  await db.createAiSuggestion({
    studentId: 's1', volunteerId: 'v1', kind: 'suggest',
    content: { openers: ['旧'], activities: ['散步'], cautions: [], sources: [], risk: null },
    createdAt: '2026-10-01T00:00:00.000Z',
  });
  await db.createAiSuggestion({
    studentId: 's1', volunteerId: 'v1', kind: 'trend',
    content: { summary: '最新', highlights: ['a'], sources: [], risk: null },
    createdAt: '2026-10-09T00:00:00.000Z',
  });

  const suggestion = await pregen.latestSuggestion('s1', 'suggest');
  assert.deepEqual(suggestion.openers, ['旧']);
  assert.equal(suggestion.preGenerated, true);

  const trend = await pregen.latestSuggestion('s1', 'trend');
  assert.equal(trend.summary, '最新');

  const missing = await pregen.latestSuggestion('s2', 'suggest');
  assert.equal(missing, null);
});

test('预生成模式取最近一首成长诗与最近一份计划', async t => {
  await storage(t);
  const poem = await db.createGrowthPoem({
    studentId: 's1', createdBy: 'v1', period: '2026-10', title: '旧诗', content: '正文',
  });
  assert.ok(poem.id);
  const latest = await pregen.latestPoem('s1');
  assert.equal(latest.title, '旧诗');
  assert.deepEqual(latest.sources, []);
  assert.equal(latest.preGenerated, true);

  const plan = await pregen.latestPlan('s1');
  assert.equal(plan, null);
});
