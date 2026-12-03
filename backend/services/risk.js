const ADVICE = '建议关注并与监护人/老师沟通';
// Rule hits describe growth observation clues only; repetition is counted within one record.
const RULES = [
  { level: 'critical', label: '需要留意的自身安全线索', pattern: /自伤|自杀|不想活|想死|伤害自己|结束生命|极端情绪/gu },
  { level: 'critical', label: '需要留意的人身安全线索', pattern: /被殴打|被打|被暴力|遭受暴力|家暴|虐待|性侵/gu },
  { level: 'attention', label: '需要留意的持续情绪线索', pattern: /持续低落|长期低落|一直难过|总是难过|每天都(?:难过|不开心)/gu },
  { level: 'attention', label: '需要留意的陪伴支持线索', pattern: /被忽视|没人关心|没有人关心|没人管|无人照顾/gu },
  { level: 'attention', label: '需要留意的家庭变化线索', pattern: /家庭变故|父母离异|父母离婚|亲人去世|家人去世|丧亲/gu },
  { level: 'attention', label: '需要留意的离别线索', pattern: /反复提(?:到|及)离别|频繁提(?:到|及)离别|离别|分别|离开我|不要走/gu }
];
function detectRisk(text) {
  const input = typeof text === 'string' ? text.normalize('NFKC') : '';
  const hits = [];
  let critical = false, count = 0;
  for (const rule of RULES) {
    const matches = [...input.matchAll(rule.pattern)];
    if (!matches.length) continue;
    hits.push(rule.label);
    if (rule.level === 'critical') critical = true;
    else count += matches.length;
  }
  return { level: critical || count >= 3 ? 'critical' : count ? 'attention' : 'none', hits, advice: ADVICE };
}
module.exports = { detectRisk };
