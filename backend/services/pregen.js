// 预生成模式：小程序端只读取运维侧已生成的 AI 内容，不在用户操作时触发模型调用。
// 通过环境变量 AI_MODE=pregen 开启；未设置时行为与原来完全一致。
const db = require('./database');

// 生产环境默认走预生成（不向用户提供生成能力）；测试与本地默认保持原行为。
// 显式 AI_MODE=pregen 强制开启，AI_MODE=live 强制恢复实时生成。
function enabled() {
  const mode = String(process.env.AI_MODE || '').toLowerCase();
  if (mode === 'pregen') return true;
  if (mode === 'live') return false;
  return String(process.env.NODE_ENV || '').toLowerCase() === 'production';
}

// 体验版专用：带正确令牌的请求走实时生成，普通用户始终读预生成内容。
function isExperience(req) {
  const expected = String(process.env.EXPERIENCE_TOKEN || '').trim();
  if (!expected) return false;
  const got = req && typeof req.get === 'function' ? String(req.get('x-experience-token') || '').trim() : '';
  return got.length > 0 && got === expected;
}

function newest(rows) {
  return [...rows].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0] || null;
}

async function latestSuggestion(studentId, kind) {
  const rows = await db.listAiSuggestions({ studentId, kind });
  const row = newest(rows.filter(item => item && item.content));
  if (!row) return null;
  return { ...row.content, createdAt: row.createdAt, preGenerated: true };
}

async function latestPoem(studentId) {
  const rows = await db.listGrowthPoems({ studentId });
  const row = newest(rows.filter(item => item && item.content));
  if (!row) return null;
  return {
    id: row.id,
    studentId: row.studentId,
    title: row.title,
    content: row.content,
    period: row.period,
    coverUrl: row.coverUrl,
    sources: Array.isArray(row.sources) ? row.sources : [],
    createdAt: row.createdAt,
    preGenerated: true,
  };
}

async function latestPlan(studentId) {
  const rows = await db.listPlans({ studentId });
  const row = newest(rows);
  if (!row) return null;
  const items = (row.items || []).map(item => ({
    ...item,
    text: String(item.text || '').replace(/^AI\s*生成[：:]\s*/, ''),
  }));
  return { ...row, items, preGenerated: true };
}

module.exports = { enabled, isExperience, latestSuggestion, latestPoem, latestPlan };
