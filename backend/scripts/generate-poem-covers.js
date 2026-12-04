/* 批量生成成长诗封面。用法：
 *   node scripts/generate-poem-covers.js --limit 2
 *   node scripts/generate-poem-covers.js
 */
require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const images = require('../services/images');

const LIMIT = (() => {
  const i = process.argv.indexOf('--limit');
  return i > -1 ? Number(process.argv[i + 1]) || 0 : 0;
})();
const DELAY = 1500;

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

const THEMES = [
  '一棵小树和阳光', '台灯下翻开的书', '纸船漂在小溪上', '远山与稻田',
  '夜晚的星空和月亮', '孩子牵着大人的手', '雨后的水洼和倒影', '一只飞起的纸风筝',
  '窗台上的一盆绿植', '斑马线与红绿灯', '画纸和彩色铅笔', '屋檐下的燕子窝',
  '晾着的衣服和风', '一本写满字的笔记本', '乡间小路上的自行车', '一扇亮着灯的窗'
];

function pickTheme(poem) {
  const text = `${poem.title || ''}${poem.content || ''}`;
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  return THEMES[hash % THEMES.length];
}

function buildPrompt(poem) {
  const theme = pickTheme(poem);
  return `童趣手绘插画，暖米色宣纸质感，${theme}，柔和光影，红金点缀，留白充足，公益温暖，无文字无水印`;
}

(async () => {
  console.log('读取诗列表...');
  let query = supabase.from('app_growth_poems').select('id, student_id, title, content, cover_url').order('created_at', { ascending: true });
  if (LIMIT) query = query.limit(LIMIT);
  const { data, error } = await query;
  if (error) { console.error('读取失败', error.message); process.exit(1); }

  const list = data || [];
  console.log(`共 ${list.length} 首`);

  let ok = 0, skip = 0, fail = 0;
  const failures = [];

  for (let i = 0; i < list.length; i++) {
    const poem = list[i];
    const label = `[${i + 1}/${list.length}] ${poem.id.slice(0, 8)}`;

    if (poem.cover_url && /^https:\/\//.test(poem.cover_url)) {
      skip++;
      console.log(`${label} 跳过（已有）`);
      continue;
    }

    try {
      const url = await images.generateCover(buildPrompt(poem));
      if (!url || url === images.DEFAULT_COVER) {
        fail++;
        failures.push({ id: poem.id, reason: '生成返回默认封面' });
        console.log(`${label} 失败（返回默认）`);
      } else {
        const { error: upErr } = await supabase.from('app_growth_poems').update({ cover_url: url }).eq('id', poem.id);
        if (upErr) {
          fail++;
          failures.push({ id: poem.id, reason: '写库失败：' + upErr.message });
          console.log(`${label} 失败（写库）`);
        } else {
          ok++;
          console.log(`${label} ok -> ${url.slice(0, 70)}...`);
        }
      }
    } catch (e) {
      fail++;
      failures.push({ id: poem.id, reason: e.message });
      console.log(`${label} 异常：${e.message}`);
    }

    await new Promise(r => setTimeout(r, DELAY));
  }

  console.log(`\n==== 成功 ${ok} / 跳过 ${skip} / 失败 ${fail} ====`);
  if (failures.length) {
    console.log('失败明细：');
    failures.forEach(f => console.log(`  ${f.id} ${f.reason}`));
  }
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
