// 验证线上两条路径：普通请求读预生成；带体验令牌走实时生成
require('dotenv').config({ path: require('node:path').join(__dirname, '..', '.env') });
const db = require('../services/database');

const BASE = 'https://sgym.api.13701.top/api/app';
const TOKEN = process.env.EXPERIENCE_TOKEN;

async function call(path, { token, exp, data = {}, method = 'POST', idem }) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (exp) headers['X-Experience-Token'] = exp;
  if (idem) headers['Idempotency-Key'] = idem;
  const t0 = Date.now();
  const res = await fetch(BASE + path, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(data) });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, ms: Date.now() - t0, body };
}

(async () => {
  const admin = (await db.listVolunteers()).find(v => v.role === 'admin');
  const session = await db.createSession(admin.id);
  const students = await db.listStudents(admin);
  const student = students[0];
  console.log('孩子:', student.name, '| 体验令牌配置:', TOKEN ? '有' : '无');

  try {
    const normal = await call('/ai/suggest', { token: session.token, data: { studentId: student.id } });
    console.log('普通请求  status=%d %dms preGenerated=%s status字段=%s',
      normal.status, normal.ms,
      normal.body?.data?.preGenerated, String(normal.body?.data?.status || '').slice(0, 12));

    const exp = await call('/ai/suggest', { token: session.token, exp: TOKEN, idem: 'verify-' + Date.now().toString(36) + '-exp', data: { studentId: student.id } });
    console.log('体验请求  status=%d %dms preGenerated=%s status字段=%s',
      exp.status, exp.ms,
      exp.body?.data?.preGenerated, String(exp.body?.data?.status || '').slice(0, 12));

    const wrong = await call('/ai/suggest', { token: session.token, exp: 'wrong-token', data: { studentId: student.id } });
    console.log('令牌错误  status=%d %dms preGenerated=%s', wrong.status, wrong.ms, wrong.body?.data?.preGenerated);
  } finally {
    await db.deleteSession(session.token).catch(() => {});
    console.log('测试会话已删除');
  }
})().catch(e => { console.error('验证失败:', e.message); process.exit(1); });
