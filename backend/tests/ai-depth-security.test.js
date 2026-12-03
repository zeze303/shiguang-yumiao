const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.SUPABASE_URL = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';
process.env.WX_CONTENT_SECURITY = 'false';
const db = require('../services/database');
const ai = require('../services/ai');
const service = require('../services/companionAI');
const security = require('../services/contentSecurity');

test('trend blocks private, rejected and forbidden wording before persistence; no-material scores still work', async t => {
  const originals = [];
  const replace = (obj, key, value) => { originals.push([obj, key, obj[key]]); obj[key] = value; };
  t.after(() => { for (const [obj, key, value] of originals.reverse()) obj[key] = value; security.resetChecker(); });
  const records = ['2026-09', '2026-10'].map((period, i) => ({ id: `r${i}`, period, psychology: 60, aesthetic: 60, finance: 60, behavior: 60 }));
  replace(db, 'listRecords', async () => records);
  replace(db, 'listCompanionLogs', async () => []);
  let calls = 0, writes = 0;
  let value = { summary: '两期分数相同，需要更多观察记录。', highlights: [], concerns: [], suggestions: [] };
  replace(ai, 'generateTrend', async () => { calls++; return { ...value }; });
  replace(db, 'createAiSuggestion', async () => { writes++; });
  security.setChecker(async () => ({ allowed: true }));
  const student = { id: 's', name: '张小明' }, volunteer = { id: 'v' };
  const result = await service.generateTrend(student, volunteer);
  assert.deepEqual(result.sources, []);
  assert.equal(records.length, 2, 'context assembly must not mutate database results');
  for (const summary of ['张小明完成了作品', '监测变化', '评估结果', '诊断结果', '联系13812345678']) {
    value = { ...value, summary };
    await assert.rejects(service.generateTrend(student, volunteer), { status: 422 });
  }
  assert.equal(writes, 1);
  value = { ...value, summary: '应被审核拒绝' };
  security.setChecker(async ({ content }) => ({ allowed: !content.includes('应被审核拒绝') }));
  await assert.rejects(service.generateTrend(student, volunteer), { status: 422 });
  assert.equal(writes, 1);
  security.setChecker(async () => ({ allowed: false }));
  const before = calls;
  await assert.rejects(service.generateTrend(student, volunteer), { status: 422 });
  assert.equal(calls, before, 'rejected input must not reach model');
});

test('attention clues do not escalate across separate logs; empty suggestion has empty sources', async t => {
  const originals = [];
  const replace = (obj, key, value) => { originals.push([obj, key, obj[key]]); obj[key] = value; };
  t.after(() => { for (const [obj, key, value] of originals.reverse()) obj[key] = value; security.resetChecker(); });
  replace(db, 'listRecords', async () => []);
  let logs = [];
  replace(db, 'listCompanionLogs', async () => logs);
  security.setChecker(async () => ({ allowed: true }));
  const empty = await service.generateSuggest({ id: 's' }, { id: 'v' });
  assert.deepEqual(empty.sources, []);
  assert.equal(empty.risk.level, 'none');
  logs = [1, 2, 3].map(i => ({ id: `l${i}`, content: '持续低落' }));
  replace(ai, 'summarizeRecords', async () => ['记录了表达', '可以继续倾听']);
  replace(db, 'listAiSuggestions', async () => []);
  replace(ai, 'generateSuggest', async () => ({ status: '倾听', openers: ['聊聊', '看看'], activities: ['画画', '折纸', '散步'], cautions: ['尊重', '倾听'] }));
  replace(db, 'createAiSuggestion', async () => {});
  assert.equal((await service.generateSuggest({ id: 's' }, { id: 'v' })).risk.level, 'attention');
});
