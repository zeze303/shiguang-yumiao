const express = require('express');
const db = require('../services/database');
const appAuth = require('../middleware/appAuth');
const scoring = require('../services/scoring');
const { maskStudent, maskPhone, maskAddress, maskIdCard } = require('../services/masking');
const router = express.Router();
const fail = (res, status, message) => res.status(status).json({ success: false, data: null, message });
const ok = (res, data) => res.json({ success: true, data });
const privacy = require('../services/privacy');
const aiUsage = require('../services/aiUsage');
const pregen = require('../services/pregen');
const { detectRisk } = require('../services/risk');

router.post('/login', async (req, res) => {
  const code = req.body?.code;
  if (typeof code !== 'string' || !code.trim() || code.length > 512) return fail(res, 400, 'code 必须为非空字符串');
  if (!process.env.WX_APPID || !process.env.WX_SECRET) return fail(res, 503, '微信登录尚未配置');
  const url = new URL('https://api.weixin.qq.com/sns/jscode2session');
  url.search = new URLSearchParams({ appid: process.env.WX_APPID, secret: process.env.WX_SECRET, js_code: code, grant_type: 'authorization_code' }).toString();
  let result;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) return fail(res, 502, '微信登录服务暂不可用');
    result = await response.json();
  } catch { return fail(res, 502, '微信登录服务暂不可用'); }
  if (result.errcode) {
    return fail(res, [40029, 40163, 40226].includes(Number(result.errcode)) ? 401 : 502, '微信登录失败，请重新获取 code');
  }
  if (typeof result.openid !== 'string' || !result.openid) return fail(res, 502, '微信登录返回异常');
  const volunteer = await db.findOrCreateVolunteer(result.openid);
  if (!volunteer || volunteer.status !== 'active' || !['guest', 'volunteer', 'admin'].includes(volunteer.role)) return fail(res, 403, '账号不可用');
  const session = await db.createSession(volunteer.id);
  return ok(res, { token: session.token, role: volunteer.role, profile: { id: volunteer.id, name: volunteer.name, avatar: volunteer.avatar } });
});
// Aggregate-only public response: never serialize individual students or records.
router.get('/public/overview', async (req, res) => {
  const students = await db.listStudents({ role: 'admin' });
  const records = await db.listRecords(students.map(student => student.id));
  return ok(res, { studentCount: students.length, schoolCount: new Set(students.map(student => student.school?.trim()).filter(Boolean)).size, recordCount: records.length });
});
router.use(appAuth);
router.post('/redeem', async (req, res) => {
  const code = req.body?.code;
  if (typeof code !== 'string' || !code.trim() || code.length > 128) return fail(res, 400, '请输入有效邀请码');
  try { return ok(res, await db.redeemInviteCode(code, req.volunteer.id)); }
  catch (error) {
    if (error.code === 'INVITE_INVALID') return fail(res, 400, '邀请码不存在、已使用、已过期或已作废');
    if (error.code === 'INVITE_NO_UPGRADE') return fail(res, 409, '当前角色无需升级，邀请码未消耗');
    throw error;
  }
});

router.post('/logout', async (req, res) => {
  await db.deleteSession(req.appToken);
  return ok(res, null);
});

router.patch('/profile', async (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length || Object.keys(body).some(field => !['name', 'org'].includes(field))) return fail(res, 400, '仅允许修改 name 和 org，且至少提供一项');
  const patch = {};
  if (Object.hasOwn(body, 'name')) {
    if (typeof body.name !== 'string' || /[\r\n\u2028\u2029<>]/u.test(body.name)) return fail(res, 400, 'name 不允许换行或 HTML 标签');
    patch.name = body.name.trim();
    if (!patch.name || Array.from(patch.name).length > 20) return fail(res, 400, 'name 须为1到20字符');
  }
  if (Object.hasOwn(body, 'org')) {
    if (typeof body.org !== 'string' || Array.from(body.org).length > 30) return fail(res, 400, 'org 须为0到30字符');
    patch.org = body.org;
  }
  const volunteer = await db.updateVolunteerProfile(req.volunteer.id, patch);
  if (!volunteer) return fail(res, 404, '账号不存在');
  return ok(res, { id: volunteer.id, name: volunteer.name, avatar: volunteer.avatar || '', org: volunteer.org || '', role: volunteer.role });
});

// Guest accounts retain login/logout and redemption; all child/business routes require certification.
router.use((req, res, next) => {
  if (req.volunteer.role === 'guest') return fail(res, 403, '当前为游客身份，请先完成认证');
  next();
});

function safeStudent(student) {
  // Allowlist keeps internal notes, audit metadata and future private columns out.
  const fields = ['id', 'name', 'gender', 'age', 'school', 'gradeClass', 'guardian', 'phone', 'address', 'guardianPhone', 'homeAddress', 'idCard', 'publicNote'];
  const safe = maskStudent(Object.fromEntries(fields.filter(k => student[k] !== undefined).map(k => [k, student[k]])));
  if ('guardian' in safe) safe.guardian = '已隐藏';
  if ('guardianPhone' in safe) safe.guardianPhone = maskPhone(safe.guardianPhone);
  const hasAreas = ['county', 'district', 'township', 'town'].some(key => student[key] != null);
  if ('address' in safe || hasAreas) safe.address = maskAddress(student.address, student);
  if ('homeAddress' in safe) safe.homeAddress = maskAddress(student.homeAddress, student);
  if ('idCard' in safe) safe.idCard = maskIdCard(safe.idCard);
  return safe;
}
function safeRecord(record) {
  const fields = ['id', 'studentId', 'period', 'psychology', 'aesthetic', 'finance', 'behavior', 'level', 'subscores', 'createdAt'];
  const dims = scoring.extractDims(record);
  const overall = scoring.calcOverallFromRecord(record);
  const safe = Object.fromEntries(fields.filter(k => !['psychology', 'aesthetic', 'finance', 'behavior', 'level'].includes(k) && record[k] !== undefined).map(k => [k, record[k]]));
  return { ...safe, ...(dims || Object.fromEntries(Object.keys(scoring.SCOPE).map(key => [key, null]))), overall, level: scoring.getLevel(overall)?.label ?? null };
}
function summary(student, latest) {
  const latestRecord = latest ? safeRecord(latest) : null;
  const warnings = latest ? scoring.detectWarningsFromRecord(latest) : [];
  return { ...safeStudent(student), latestRecord, scores: latest ? scoring.extractDims(latest) : null,
    overall: latestRecord?.overall ?? null, level: latestRecord?.level ?? null,
    warnings, hasWarning: warnings.some(w => ['高危', '预警'].includes(w.severity)) };
}
router.get('/students', async (req, res) => {
  const students = await db.listStudents(req.volunteer);
  const records = await db.listRecords(students.map(s => s.id));
  const latest = new Map();
  for (const record of records) if (!latest.has(record.studentId)) latest.set(record.studentId, record);
  return ok(res, students.map(s => summary(s, latest.get(s.id))));
});
async function studentAccess(req, res, next) {
  if (req.params.id.length > 128) return fail(res, 400, '学生 id 无效');
  if (req.volunteer.role !== 'admin' && !await db.hasRelation(req.volunteer.id, req.params.id)) return fail(res, 403, '未结对，无权访问该孩子');
  const student = await db.findStudent(req.params.id);
  if (!student) return fail(res, 404, '孩子不存在');
  req.student = student;
  next();
}
router.get('/students/:id/records', studentAccess, async (req, res) => {
  return ok(res, (await db.listRecords(req.student.id)).map(safeRecord));
});
router.get('/students/:id', studentAccess, async (req, res) => {
  const records = await db.listRecords(req.student.id);
  return ok(res, summary(req.student, records[0]));
});
const { requireAppRole } = require('../middleware/appAuth');
const contentSecurity = require('../services/contentSecurity');
const companionAI = require('../services/companionAI');
const validId = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 128;
const validText = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
function validImageUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; }
  catch { return false; }
}
async function accessibleStudent(req, res, id) {
  if (!validId(id)) { fail(res, 400, 'studentId 必须为有效字符串'); return null; }
  if (req.volunteer.role !== 'admin' && !await db.hasRelation(req.volunteer.id, id)) { fail(res, 403, '未结对，无权访问该孩子'); return null; }
  const student = await db.findStudent(id);
  if (!student) fail(res, 404, '孩子不存在');
  return student;
}
async function listScope(req, res) {
  const id = req.query.student_id;
  if (id !== undefined) {
    if (!await accessibleStudent(req, res, id)) return null;
    return { studentId: id };
  }
  if (req.volunteer.role === 'admin') return {};
  return { studentId: (await db.listRelations(req.volunteer.id)).map(row => row.studentId) };
}
router.get('/companion-logs', async (req, res) => {
  const filters = await listScope(req, res);
  if (!filters) return;
  if (req.volunteer.role !== 'admin') filters.volunteerId = req.volunteer.id;
  return ok(res, (await db.listCompanionLogs(filters)).sort(db.newestFirst).slice(0, 20).map(log => ({ ...log, risk: detectRisk(log.content) })));
});
router.post('/companion-logs', async (req, res) => {
  const { studentId, student_id, type, content, images = [] } = req.body || {};
  if (studentId !== undefined && student_id !== undefined && studentId !== student_id) return fail(res, 400, '学生 id 参数不一致');
  if (!['探访', '通话', '活动', '其他'].includes(type) || !validText(content, 4000) || !Array.isArray(images) || images.length > 9 || !images.every(validImageUrl)) return fail(res, 400, '记录类型、内容或图片数组无效');
  const student = await accessibleStudent(req, res, studentId ?? student_id);
  if (!student) return;
  const checked = await contentSecurity.checkText(content, req.volunteer.openid);
  if (!checked.allowed) return fail(res, 422, '记录内容未通过审核');
  const log = await db.createCompanionLog({ volunteerId: req.volunteer.id, studentId: student.id, type, content: content.trim(), images }, req.get('Idempotency-Key'));
  return ok(res, { ...log, risk: detectRisk(log.content) });
});
function safePlan(plan, student) {
  return { ...plan, period: privacy.filterText(plan.period || '', student), items: plan.items.map(item => ({ ...item, text: privacy.filterText(item.text, student), goal: privacy.filterText(item.goal, student) })) };
}
router.post('/plans', async (req, res) => {
  const student = await accessibleStudent(req, res, req.body?.studentId);
  if (!student) return;
  if (pregen.enabled() && !pregen.isExperience(req)) {
    const stored = await pregen.latestPlan(student.id);
    if (!stored) return fail(res, 404, '本期陪伴计划尚未更新，请联系管理员');
    return ok(res, safePlan(stored, student));
  }
  const plan = await aiUsage.run(req.volunteer.id, req.get('Idempotency-Key'), { kind: 'plan', studentId: student.id }, () => companionAI.generatePlan(student, req.volunteer, { skipSimilar: pregen.isExperience(req) }));
  // Re-read checks so an idempotent replay does not overwrite the client with stale completion state.
  return ok(res, safePlan(await db.getPlan(plan.id) || plan, student));
});
router.get('/plans', async (req, res) => {
  const student = await accessibleStudent(req, res, req.query.student_id);
  if (!student) return;
  return ok(res, (await db.listPlans({ studentId: student.id })).map(plan => safePlan(plan, student)));
});
router.patch('/plans/:id', async (req, res) => {
  if (!validId(req.params.id)) return fail(res, 400, '计划 id 无效');
  const plan = await db.getPlan(req.params.id);
  if (!plan) return fail(res, 404, '计划不存在');
  const student = await accessibleStudent(req, res, plan.studentId);
  if (!student) return;
  const updated = await db.updatePlanItems(plan.id, req.body?.items);
  if (!updated) return fail(res, 404, '计划不存在');
  return ok(res, safePlan(updated, student));
});
router.post('/ai/suggest', async (req, res) => {
  const student = await accessibleStudent(req, res, req.body?.studentId);
  if (!student) return;
  if (pregen.enabled() && !pregen.isExperience(req)) {
    const stored = await pregen.latestSuggestion(student.id, 'suggest');
    if (!stored) return fail(res, 404, '本期陪伴建议尚未更新，请联系管理员');
    return ok(res, stored);
  }
  return ok(res, await aiUsage.run(req.volunteer.id, req.get('Idempotency-Key'), { kind: 'suggest', studentId: student.id }, () => companionAI.generateSuggest(student, req.volunteer, true, { skipSimilar: pregen.isExperience(req) })));
});
router.post('/ai/trend', async (req, res) => {
  const student = await accessibleStudent(req, res, req.body?.studentId);
  if (!student) return;
  if (pregen.enabled() && !pregen.isExperience(req)) {
    const stored = await pregen.latestSuggestion(student.id, 'trend');
    if (!stored) return fail(res, 404, '本期成长解读尚未更新，请联系管理员');
    return ok(res, stored);
  }
  return ok(res, await aiUsage.run(req.volunteer.id, req.get('Idempotency-Key'), { kind: 'trend', studentId: student.id }, () => companionAI.generateTrend(student, req.volunteer)));
});
router.post('/ai/poem', async (req, res) => {
  if (!validText(req.body?.period, 64)) return fail(res, 400, 'period 必须为非空字符串且不超过64字');
  const student = await accessibleStudent(req, res, req.body?.studentId);
  if (!student) return;
  if (pregen.enabled() && !pregen.isExperience(req)) {
    const stored = await pregen.latestPoem(student.id);
    if (!stored) return fail(res, 404, '本期成长诗尚未更新，请联系管理员');
    return ok(res, stored);
  }
  const checked = await contentSecurity.checkText(req.body.period, req.volunteer.openid);
  if (!checked.allowed) return fail(res, 422, '周期内容未通过审核');
  return ok(res, await aiUsage.run(req.volunteer.id, req.get('Idempotency-Key'), { kind: 'poem', studentId: student.id, period: req.body.period.trim() }, () => companionAI.generatePoem(student, req.volunteer, req.body.period.trim())));
});
router.get('/poems', async (req, res) => {
  const filters = await listScope(req, res);
  if (!filters) return;
  const poems = (await db.listGrowthPoems(filters)).sort(db.newestFirst);
  const safe = await Promise.all(poems.map(async poem => {
    const student = await db.findStudent(poem.studentId);
    const fields = ['id', 'studentId', 'title', 'content', 'period', 'coverUrl', 'createdAt'];
    const result = Object.fromEntries(fields.filter(key => poem[key] !== undefined).map(key => [key, poem[key]]));
    const text = { title: result.title, content: result.content, period: result.period };
    const safeText = privacy.isSafe(text, student || {});
    if (!safeText) {
      result.title = '静待成长';
      result.content = '内容包含隐私，暂不展示。';
      result.period = '已隐藏';
      result.coverUrl = require('../services/images').DEFAULT_COVER;
    }
    result.sources = privacy.sanitize(Array.isArray(poem.sources) ? poem.sources : [], student || {});
    if (result.createdAt && !Number.isFinite(Date.parse(result.createdAt))) result.createdAt = null;
    if (result.coverUrl !== require('../services/images').DEFAULT_COVER && (!privacy.isSafe(result.coverUrl, student || {}) || !/^https:\/\//.test(result.coverUrl || ''))) result.coverUrl = require('../services/images').DEFAULT_COVER;
    return result;
  }));
  return ok(res, safe);
});

const admin = express.Router();
admin.use(requireAppRole('admin'));
async function allStudentSummaries() {
  const students = await db.listStudents({ role: 'admin' });
  const records = await db.listRecords(students.map(student => student.id));
  const latest = new Map();
  for (const record of records) if (!latest.has(record.studentId)) latest.set(record.studentId, record);
  return students.map(student => summary(student, latest.get(student.id)));
}
admin.get('/students', async (req, res) => ok(res, await allStudentSummaries()));
admin.get('/overview', async (req, res) => {
  const [students, volunteers] = await Promise.all([allStudentSummaries(), db.listVolunteers()]);
  const scored = students.filter(student => student.overall !== null);
  const levelDistribution = Object.fromEntries(scoring.LEVELS.map(level => [level.label, 0]));
  for (const student of scored) levelDistribution[student.level]++;
  return ok(res, {
    studentCount: students.length,
    volunteerCount: volunteers.filter(volunteer => volunteer.role === 'volunteer').length,
    averageScore: scored.length ? Math.round(scored.reduce((sum, student) => sum + student.overall, 0) / scored.length) : null,
    alertCount: students.filter(student => student.hasWarning).length,
    unscoredCount: students.length - scored.length, levelDistribution
  });
});
admin.get('/volunteers', async (req, res) => {
  const [volunteers, relations] = await Promise.all([db.listVolunteers(), db.listRelations()]);
  return ok(res, volunteers.map(volunteer => ({ id: volunteer.id, name: volunteer.name || '', avatar: volunteer.avatar || '', phone: maskPhone(volunteer.phone), org: volunteer.org || '', role: volunteer.role, status: volunteer.status, createdAt: volunteer.createdAt, relationCount: relations.filter(relation => relation.volunteerId === volunteer.id).length })));
});
admin.get('/relations', async (req, res) => ok(res, await db.listRelations()));
admin.post('/relations', async (req, res) => {
  const { volunteerId, studentId } = req.body || {};
  if (!validId(volunteerId) || !validId(studentId)) return fail(res, 400, 'volunteerId 和 studentId 必须为有效字符串');
  return ok(res, await db.createRelation({ volunteerId, studentId }));
});
admin.delete('/relations/:id', async (req, res) => {
  if (!validId(req.params.id)) return fail(res, 400, '结对 id 无效');
  if (!await db.deleteRelation(req.params.id)) return fail(res, 404, '结对关系不存在');
  return ok(res, null);
});
admin.post('/invite-codes', async (req, res) => {
  const { targetRole, expiresInDays } = req.body || {};
  if (!['volunteer', 'admin'].includes(targetRole) || (expiresInDays !== undefined && (!Number.isInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > 365))) return fail(res, 400, 'targetRole 须为 volunteer/admin，expiresInDays 须为1到365的整数');
  return ok(res, await db.createInviteCode({ targetRole, expiresInDays, createdBy: req.volunteer.id }));
});
admin.get('/invite-codes', async (req, res) => ok(res, await db.listInviteCodes()));
admin.post('/invite-codes/:id/revoke', async (req, res) => {
  if (!validId(req.params.id)) return fail(res, 400, '邀请码 id 无效');
  return ok(res, await db.revokeInviteCode(req.params.id, req.volunteer.id));
});
admin.get('/alerts', async (req, res) => ok(res, (await allStudentSummaries()).filter(student => student.hasWarning)));
router.use('/admin', admin);
module.exports = router;
