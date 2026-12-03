const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const { createClient } = require('@supabase/supabase-js');

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (Boolean(url) !== Boolean(key)) throw new Error('SUPABASE_URL 与 SUPABASE_SERVICE_ROLE_KEY 必须同时配置');
const supabase = url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
let localFile = path.join(__dirname, '..', 'data', 'db.json');
const tables = ['app_volunteers', 'app_sessions', 'app_relations', 'app_companion_logs', 'app_growth_poems', 'app_ai_suggestions', 'app_ai_plans', 'app_invite_codes', 'growth_students', 'growth_records'];

// Convert column names only. JSON content/subscores keys belong to their own schemas.
function toCamel(row) {
  if (Array.isArray(row)) return row.map(toCamel);
  if (!row || typeof row !== 'object') return row;
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), v]));
}
function toSnake(row) {
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k.replace(/[A-Z]/g, c => '_' + c.toLowerCase()), v]));
}
async function readLocal() {
  try {
    const state = JSON.parse(await fs.readFile(localFile, 'utf8'));
    for (const table of tables) state[table] ||= [];
    return state;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return Object.fromEntries(tables.map(table => [table, []]));
  }
}
// ponytail: single-process write queue; use Supabase for multiple workers/instances.
let writes = Promise.resolve();
function mutateLocal(change) {
  const result = writes.then(async () => {
    const state = await readLocal();
    const value = change(state);
    await fs.mkdir(path.dirname(localFile), { recursive: true });
    const temporary = localFile + '.tmp';
    await fs.writeFile(temporary, JSON.stringify(state, null, 2), { mode: 0o600 });
    await fs.rename(temporary, localFile);
    return toCamel(value);
  });
  writes = result.catch(() => {});
  return result;
}
function unwrap({ data, error }) {
  if (error) throw error;
  return toCamel(data);
}
async function select(table, filters = {}) {
  if (supabase) {
    let query = supabase.from(table).select('*');
    for (const [column, value] of Object.entries(filters)) {
      if (Array.isArray(value)) {
        if (!value.length) return [];
        query = query.in(column, value);
      } else query = query.eq(column, value);
    }
    // Supabase's default row cap must not silently truncate permissions or records.
    const rows = [];
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const page = unwrap(await query.order(table === 'app_sessions' ? 'token' : 'id').range(offset, offset + pageSize - 1));
      rows.push(...page);
      if (page.length < pageSize) return rows;
    }
  }
  await writes;
  const state = await readLocal();
  return state[table].map(row => toSnake(toCamel(row))).filter(row => Object.entries(filters).every(([column, value]) =>
    Array.isArray(value) ? value.includes(row[column]) : row[column] === value
  )).map(toCamel);
}
async function insert(table, value) {
  const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...toSnake(value) };
  if (table === 'app_sessions') delete row.id;
  if (supabase) return unwrap(await supabase.from(table).insert(row).select().single());
  return mutateLocal(state => { state[table].push(row); return row; });
}
async function createCompanionLog(value, idempotencyKey) {
  if (idempotencyKey === undefined) return insert('app_companion_logs', value);
  if (typeof idempotencyKey !== 'string' || !/^[\x21-\x7e]{1,128}$/.test(idempotencyKey)) {
    throw Object.assign(new Error('操作键必须为1到128位可见 ASCII 字符'), { status: 400, code: 'INVALID_IDEMPOTENCY_KEY' });
  }
  const sameRequest = prior => {
    const row = toCamel(prior);
    if (row.studentId !== value.studentId || row.type !== value.type || row.content !== value.content || JSON.stringify(row.images) !== JSON.stringify(value.images)) {
      throw Object.assign(new Error('操作键已被不同请求使用'), { status: 409, code: 'IDEMPOTENCY_CONFLICT' });
    }
    return row;
  };
  if (supabase) {
    try { return await insert('app_companion_logs', { ...value, idempotencyKey }); }
    catch (error) {
      if (error.code !== '23505') throw error;
      const prior = (await select('app_companion_logs', { volunteer_id: value.volunteerId, idempotency_key: idempotencyKey }))[0];
      if (!prior) throw error;
      return sameRequest(prior);
    }
  }
  return mutateLocal(state => {
    const prior = state.app_companion_logs.find(raw => {
      const row = toCamel(raw);
      return row.volunteerId === value.volunteerId && row.idempotencyKey === idempotencyKey;
    });
    if (prior) return sameRequest(prior);
    const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...toSnake(value), idempotency_key: idempotencyKey };
    state.app_companion_logs.push(row);
    return row;
  });
}
async function findVolunteerByOpenid(openid) {
  return (await select('app_volunteers', { openid }))[0] || null;
}
async function findVolunteerById(id) {
  return (await select('app_volunteers', { id }))[0] || null;
}
function defaultVolunteerName(volunteers) {
  const names = new Set(volunteers.map(volunteer => volunteer.name));
  let sequence = volunteers.length + 1;
  while (names.has(`志愿者${String(sequence).padStart(3, '0')}`)) sequence++;
  return `志愿者${String(sequence).padStart(3, '0')}`;
}
// ponytail: serializes registrations in this process; multiple instances need database coordination.
let volunteerCreations = Promise.resolve();
async function findOrCreateVolunteer(openid) {
  const existing = await findVolunteerByOpenid(openid);
  if (existing) return existing;
  const row = { id: crypto.randomUUID(), openid, name: '', phone: '', avatar: '', org: '心迹成诗项目组', role: 'guest', status: 'active', created_at: new Date().toISOString() };
  if (supabase) {
    const result = volunteerCreations.then(async () => {
      const volunteers = await select('app_volunteers');
      const found = volunteers.find(volunteer => volunteer.openid === openid);
      if (found) return found;
      row.name = defaultVolunteerName(volunteers);
      // Ignore duplicate openid on concurrent logins; never overwrite role/profile.
      const { error } = await supabase.from('app_volunteers').upsert(row, { onConflict: 'openid', ignoreDuplicates: true });
      if (error) throw error;
      return findVolunteerByOpenid(openid);
    });
    volunteerCreations = result.catch(() => {});
    return result;
  }
  return mutateLocal(state => {
    const found = state.app_volunteers.find(v => v.openid === openid);
    if (found) return found;
    row.name = defaultVolunteerName(state.app_volunteers);
    state.app_volunteers.push(row);
    return row;
  });
}
async function updateVolunteerProfile(id, patch) {
  const update = Object.fromEntries(['name', 'org'].filter(field => Object.hasOwn(patch, field)).map(field => [field, patch[field]]));
  if (supabase) return unwrap(await supabase.from('app_volunteers').update(update).eq('id', id).select().maybeSingle());
  return mutateLocal(state => {
    const row = state.app_volunteers.find(volunteer => volunteer.id === id);
    if (!row) return null;
    Object.assign(row, update);
    return row;
  });
}
async function createSession(volunteerId) {
  return insert('app_sessions', {
    token: crypto.randomBytes(32).toString('hex'), volunteerId,
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
  });
}
async function findSession(token) {
  return (await select('app_sessions', { token }))[0] || null;
}
async function deleteSession(token) {
  if (supabase) {
    const { error } = await supabase.from('app_sessions').delete().eq('token', token);
    if (error) throw error;
    return;
  }
  return mutateLocal(state => { state.app_sessions = state.app_sessions.filter(s => s.token !== token); });
}
async function listRelations(volunteerId) {
  return select('app_relations', volunteerId ? { volunteer_id: volunteerId } : {});
}
async function hasRelation(volunteerId, studentId) {
  return (await select('app_relations', { volunteer_id: volunteerId, student_id: studentId })).length > 0;
}
async function listStudents(volunteer) {
  if (volunteer.role === 'admin') return select('growth_students');
  const ids = (await listRelations(volunteer.id)).map(r => r.studentId);
  return select('growth_students', { id: ids });
}
async function findStudent(id) {
  return (await select('growth_students', { id }))[0] || null;
}
function newestFirst(a, b) {
  return String(b.createdAt || '').localeCompare(String(a.createdAt || '')) ||
    String(b.period || '').localeCompare(String(a.period || '')) || String(b.id).localeCompare(String(a.id));
}
async function listRecords(studentIds) {
  return (await select('growth_records', { student_id: Array.isArray(studentIds) ? studentIds : [studentIds] })).sort(newestFirst);
}
async function createRelation({ volunteerId, studentId }) {
  if (!await findVolunteerById(volunteerId) || !await findStudent(studentId)) {
    throw Object.assign(new Error('志愿者或孩子不存在'), { status: 404 });
  }
  if (supabase) {
    try { return await insert('app_relations', { volunteerId, studentId }); }
    catch (error) { if (error.code === '23505') error.status = 409; throw error; }
  }
  return mutateLocal(state => {
    if (state.app_relations.some(row => toCamel(row).volunteerId === volunteerId && toCamel(row).studentId === studentId)) {
      throw Object.assign(new Error('结对关系已存在'), { status: 409 });
    }
    const row = { id: crypto.randomUUID(), volunteer_id: volunteerId, student_id: studentId, created_at: new Date().toISOString() };
    state.app_relations.push(row);
    return row;
  });
}
async function deleteRelation(id) {
  if (supabase) return unwrap(await supabase.from('app_relations').delete().eq('id', id).select()).length > 0;
  return mutateLocal(state => {
    const index = state.app_relations.findIndex(row => row.id === id);
    if (index === -1) return false;
    state.app_relations.splice(index, 1);
    return true;
  });
}
async function updatePoemCover(id, coverUrl) {
  if (supabase) return unwrap(await supabase.from('app_growth_poems').update({ cover_url: coverUrl }).eq('id', id).select().maybeSingle());
  return mutateLocal(state => {
    const row = state.app_growth_poems.find(poem => poem.id === id);
    if (!row) return null;
    row.cover_url = coverUrl;
    delete row.coverUrl;
    return row;
  });
}
function inviteError(status, code) {
  return Object.assign(new Error(code), { status, code });
}
function normalizeInviteCode(code) { return code.trim().toUpperCase(); }
async function createInviteCode({ targetRole, createdBy, expiresInDays }) {
  if (!['volunteer', 'admin'].includes(targetRole) || (expiresInDays !== undefined && (!Number.isInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > 365))) throw inviteError(400, 'INVALID_INVITE');
  const actor = await findVolunteerById(createdBy);
  if (!actor || actor.role !== 'admin' || actor.status !== 'active') throw inviteError(403, 'INVITE_FORBIDDEN');
  for (let attempt = 0; attempt < 5; attempt++) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code = Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => alphabet[crypto.randomInt(alphabet.length)]).join('')).join('-');
    const row = { id: crypto.randomUUID(), code, target_role: targetRole, created_by: createdBy, used_by: null, used_at: null, expires_at: expiresInDays === undefined ? null : new Date(Date.now() + expiresInDays * 86400000).toISOString(), status: 'active', created_at: new Date().toISOString() };
    if (supabase) {
      const result = await supabase.from('app_invite_codes').insert(row).select().single();
      if (result.error?.code === '23505') continue;
      return unwrap(result);
    }
    const result = await mutateLocal(state => {
      if (state.app_invite_codes.some(item => item.code === code)) return null;
      state.app_invite_codes.push(row);
      return row;
    });
    if (result) return result;
  }
  throw inviteError(503, 'INVITE_GENERATION_FAILED');
}
async function findInviteCode(code) {
  return (await select('app_invite_codes', { code: normalizeInviteCode(code) }))[0] || null;
}
async function redeemInviteCode(code, volunteerId) {
  const normalized = normalizeInviteCode(code);
  if (supabase) {
    const { data, error } = await supabase.rpc('app_redeem_invite', { p_code: normalized, p_volunteer_id: volunteerId });
    if (error) throw error;
    if (data.error) throw inviteError(data.error === 'INVITE_NO_UPGRADE' ? 409 : data.error === 'INVITE_FORBIDDEN' ? 403 : 400, data.error);
    return data;
  }
  // Both mutations are inside one serialized JSON write, matching the Supabase transaction.
  return mutateLocal(state => {
    const actor = state.app_volunteers.find(row => row.id === volunteerId);
    const invite = state.app_invite_codes.find(row => row.code === normalized);
    if (!actor || actor.status !== 'active') throw inviteError(403, 'INVITE_FORBIDDEN');
    const value = toCamel(invite);
    if (!value || value.status !== 'active' || value.usedBy != null || value.usedAt != null || (value.expiresAt != null && (!Number.isFinite(Date.parse(value.expiresAt)) || Date.parse(value.expiresAt) <= Date.now()))) throw inviteError(400, 'INVITE_INVALID');
    const ranks = { guest: 0, volunteer: 1, admin: 2 };
    if (!(ranks[value.targetRole] > ranks[actor.role])) throw inviteError(409, 'INVITE_NO_UPGRADE');
    actor.role = value.targetRole;
    Object.assign(invite, { used_by: volunteerId, used_at: new Date().toISOString(), status: 'used' });
    delete invite.usedBy;
    delete invite.usedAt;
    return { role: actor.role };
  });
}
async function revokeInviteCode(id, actorId) {
  if (supabase) {
    const { data, error } = await supabase.rpc('app_revoke_invite', { p_id: id, p_actor_id: actorId });
    if (error) throw error;
    if (data.error) throw inviteError(data.error === 'INVITE_NOT_FOUND' ? 404 : data.error === 'INVITE_FORBIDDEN' ? 403 : 409, data.error);
    return toCamel(data);
  }
  return mutateLocal(state => {
    const actor = state.app_volunteers.find(row => row.id === actorId);
    if (!actor || actor.role !== 'admin' || actor.status !== 'active') throw inviteError(403, 'INVITE_FORBIDDEN');
    const invite = state.app_invite_codes.find(row => row.id === id);
    if (!invite) throw inviteError(404, 'INVITE_NOT_FOUND');
    if (invite.status === 'used') throw inviteError(409, 'INVITE_ALREADY_USED');
    invite.status = 'revoked';
    return invite;
  });
}
async function createPlan(value) {
  return insert('app_ai_plans', { ...value, status: 'active', updatedAt: new Date().toISOString() });
}
async function getPlan(id) {
  return (await select('app_ai_plans', { id }))[0] || null;
}
async function listPlans({ studentId, volunteerId } = {}) {
  const filters = { ...(studentId === undefined ? {} : { student_id: studentId }), ...(volunteerId === undefined ? {} : { volunteer_id: volunteerId }) };
  if (supabase) {
    let query = supabase.from('app_ai_plans').select('*');
    for (const [column, value] of Object.entries(filters)) query = query.eq(column, value);
    return unwrap(await query.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(10));
  }
  return (await select('app_ai_plans', filters)).sort(newestFirst).slice(0, 10);
}
function patchPlan(plan, patches) {
  if (!Array.isArray(patches) || !patches.length || patches.length > 100 || patches.some(item => !item || typeof item.id !== 'string' || !item.id.trim() || item.id.length > 128 || typeof item.done !== 'boolean' || Object.keys(item).some(key => !['id', 'done'].includes(key))) || new Set(patches.map(item => item.id)).size !== patches.length || patches.some(patch => !plan.items.some(item => item.id === patch.id))) {
    throw Object.assign(new Error('items 必须为不重复的已有任务 id 和布尔值 done'), { status: 400, code: 'INVALID_PLAN_ITEMS' });
  }
  const changes = new Map(patches.map(item => [item.id, item.done]));
  const now = new Date(Math.max(Date.now(), Date.parse(plan.updatedAt || plan.createdAt) + 1)).toISOString();
  return { items: plan.items.map(item => changes.has(item.id) ? { ...item, done: changes.get(item.id), done_at: changes.get(item.id) ? (item.done && item.done_at ? item.done_at : now) : null } : item), updated_at: now };
}
async function updatePlanItems(id, patches) {
  if (supabase) {
    // Optimistic compare-and-swap preserves other task checks across simultaneous requests.
    for (let attempt = 0; attempt < 5; attempt++) {
      const plan = await getPlan(id);
      if (!plan) return null;
      const update = patchPlan(plan, patches);
      const result = unwrap(await supabase.from('app_ai_plans').update(update).eq('id', id).eq('updated_at', plan.updatedAt).select().maybeSingle());
      if (result) return result;
    }
    throw Object.assign(new Error('计划正在更新，请重试'), { status: 409, code: 'PLAN_UPDATE_CONFLICT' });
  }
  return mutateLocal(state => {
    const row = state.app_ai_plans.find(item => item.id === id);
    if (!row) return null;
    Object.assign(row, patchPlan(toCamel(row), patches));
    delete row.updatedAt;
    return row;
  });
}
module.exports = {
  createPlan, getPlan, listPlans, updatePlanItems,
  mode: supabase ? 'supabase' : 'json', toCamel, toSnake,
  findVolunteerByOpenid, findVolunteerById, findOrCreateVolunteer, updateVolunteerProfile,
  createSession, findSession, deleteSession, listRelations, hasRelation,
  listStudents, findStudent, listRecords,
  createInviteCode, findInviteCode, redeemInviteCode, revokeInviteCode,
  listInviteCodes: async () => (await select('app_invite_codes')).sort(newestFirst),
  listVolunteers: () => select('app_volunteers'),
  createRelation, deleteRelation, updatePoemCover, newestFirst,
  listCompanionLogs: filters => select('app_companion_logs', toSnake(filters || {})),
  createCompanionLog,
  listGrowthPoems: filters => select('app_growth_poems', toSnake(filters || {})),
  createGrowthPoem: value => insert('app_growth_poems', value),
  listAiSuggestions: filters => select('app_ai_suggestions', toSnake(filters || {})),
  createAiSuggestion: value => insert('app_ai_suggestions', value),
  setLocalFileForTests(file) {
    if (supabase || !path.resolve(file).startsWith(path.resolve(__dirname, '..') + path.sep)) throw new Error('测试存储必须位于 backend 内且使用 JSON 模式');
    localFile = file;
  }
};
