// 预生成内容库：为每个孩子补齐 建议 / 解读 / 成长诗 / 陪伴计划
// 用法：
//   node scripts/pregen-fill.js --dry    只统计缺口，不调用模型
//   node scripts/pregen-fill.js          实际生成（会消耗模型配额）
require('dotenv').config({ path: require('node:path').join(__dirname, '..', '.env') });
process.env.AI_ACCOUNT_DAILY_LIMIT = process.env.AI_ACCOUNT_DAILY_LIMIT || '1000';
process.env.AI_GLOBAL_DAILY_UNITS = process.env.AI_GLOBAL_DAILY_UNITS || '900';

const db = require('../services/database');
const companion = require('../services/companionAI');

const DRY = process.argv.includes('--dry');

async function main() {
  const volunteers = await db.listVolunteers();
  const admin = volunteers.find(v => v.role === 'admin');
  if (!admin) {
    console.error('中止：数据库里没有 admin 账号，预生成内容无法归属');
    process.exit(1);
  }

  const students = await db.listStudents(admin);
  console.log(`模式: ${db.mode} | 管理员: ${admin.name || admin.id} | 孩子: ${students.length} | 执行: ${DRY ? '仅统计' : '真实生成'}`);

  const gaps = { suggest: [], trend: [], poem: [], plan: [] };

  for (const s of students) {
    const [suggests, trends, poems, plans, records] = await Promise.all([
      db.listAiSuggestions({ studentId: s.id, kind: 'suggest' }),
      db.listAiSuggestions({ studentId: s.id, kind: 'trend' }),
      db.listGrowthPoems({ studentId: s.id }),
      db.listPlans({ studentId: s.id }),
      db.listRecords([s.id]),
    ]);
    if (!suggests.length) gaps.suggest.push(s);
    if (!trends.length) gaps.trend.push(s);
    if (!poems.length) gaps.poem.push({ s, period: records[0]?.period });
    if (!plans.length) gaps.plan.push(s);
  }

  for (const [kind, list] of Object.entries(gaps)) console.log(`缺口 ${kind}: ${list.length}`);

  if (DRY) {
    for (const [kind, list] of Object.entries(gaps)) {
      if (!list.length) continue;
      const names = list.slice(0, 8).map(x => (x.s ? x.s.name : x.name)).join('、');
      console.log(`  ${kind}: ${names}${list.length > 8 ? ' 等' : ''}`);
    }
    return;
  }

  let done = 0, failed = 0;
  async function step(label, fn) {
    try {
      await fn();
      done++;
      console.log(`  ok  ${label}`);
    } catch (e) {
      failed++;
      console.log(`  fail ${label}: ${e.code || e.status || ''} ${e.message}`);
    }
  }

  for (const s of gaps.suggest) {
    await step(`建议 ${s.name}`, () => companion.generateSuggest(s, admin));
  }
  for (const s of gaps.trend) {
    await step(`解读 ${s.name}`, () => companion.generateTrend(s, admin));
  }
  for (const item of gaps.poem) {
    const period = item.period || new Date().toISOString().slice(0, 7);
    await step(`成长诗 ${item.s.name} ${period}`, () => companion.generatePoem(item.s, admin, period));
  }
  for (const s of gaps.plan) {
    await step(`计划 ${s.name}`, () => companion.generatePlan(s, admin));
  }

  console.log(`完成：成功 ${done}，失败 ${failed}`);
}

main().catch(e => {
  console.error('脚本异常：', e);
  process.exit(1);
});
