// 预生成内容库：为每个孩子补齐 建议 / 解读 / 成长诗 / 陪伴计划
// 用法：
//   node scripts/pregen-fill.js --dry    只统计缺口，不调用模型
//   node scripts/pregen-fill.js          实际生成（会消耗模型配额）
// 特点：每次生成后回查数据库，未落库视为失败并重试（模型偶尔返回兜底文案但不写入）
require('dotenv').config({ path: require('node:path').join(__dirname, '..', '.env') });
process.env.AI_ACCOUNT_DAILY_LIMIT = process.env.AI_ACCOUNT_DAILY_LIMIT || '1000';
process.env.AI_GLOBAL_DAILY_UNITS = process.env.AI_GLOBAL_DAILY_UNITS || '900';

const db = require('../services/database');
const companion = require('../services/companionAI');

const DRY = process.argv.includes('--dry');
const TRIES = 3;

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function gapsOf(students) {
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
  return gaps;
}

async function main() {
  const volunteers = await db.listVolunteers();
  const admin = volunteers.find(v => v.role === 'admin');
  if (!admin) {
    console.error('中止：数据库里没有 admin 账号');
    process.exit(1);
  }

  const students = await db.listStudents(admin);
  const gaps = await gapsOf(students);
  console.log(`模式: ${db.mode} | 管理员: ${admin.name || admin.id} | 孩子: ${students.length} | 执行: ${DRY ? '仅统计' : '真实生成'}`);
  for (const [k, v] of Object.entries(gaps)) console.log(`缺口 ${k}: ${v.length}`);

  if (DRY) {
    for (const [k, v] of Object.entries(gaps)) {
      if (!v.length) continue;
      console.log(`  ${k}: ` + v.slice(0, 10).map(x => (x.s ? x.s.name : x.name)).join('、'));
    }
    return;
  }

  const failed = [];
  let ok = 0;

  async function ensure(label, run, check) {
    for (let i = 1; i <= TRIES; i++) {
      try {
        await run();
      } catch (e) {
        if (i === TRIES) {
          failed.push(label);
          console.log(`  fail ${label}: ${e.code || e.status || ''} ${e.message}`);
          return;
        }
        console.log(`  retry ${label} (${i}): ${e.code || e.status || ''} ${e.message}`);
        await sleep(1200);
        continue;
      }
      if (await check()) {
        ok++;
        console.log(`  ok  ${label}`);
        return;
      }
      if (i === TRIES) {
        failed.push(label);
        console.log(`  fail ${label}: 三次均未落库`);
        return;
      }
      console.log(`  retry ${label} (${i}): 未落库`);
      await sleep(1200);
    }
  }

  for (const s of gaps.suggest) {
    await ensure(`建议 ${s.name}`,
      () => companion.generateSuggest(s, admin),
      async () => (await db.listAiSuggestions({ studentId: s.id, kind: 'suggest' })).length > 0);
  }
  for (const s of gaps.trend) {
    await ensure(`解读 ${s.name}`,
      () => companion.generateTrend(s, admin),
      async () => (await db.listAiSuggestions({ studentId: s.id, kind: 'trend' })).length > 0);
  }
  for (const item of gaps.poem) {
    const period = item.period || new Date().toISOString().slice(0, 7);
    await ensure(`成长诗 ${item.s.name} ${period}`,
      () => companion.generatePoem(item.s, admin, period),
      async () => (await db.listGrowthPoems({ studentId: item.s.id })).length > 0);
  }
  for (const s of gaps.plan) {
    await ensure(`计划 ${s.name}`,
      () => companion.generatePlan(s, admin),
      async () => (await db.listPlans({ studentId: s.id })).length > 0);
  }

  console.log(`完成：成功 ${ok}，失败 ${failed.length}`);
  if (failed.length) console.log('失败项：' + failed.join('；'));
}

main().catch(e => {
  console.error('脚本异常：', e);
  process.exit(1);
});
