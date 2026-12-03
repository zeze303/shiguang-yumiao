# 拾光育苗 · AI 深度融合落地清单（国赛版）

> 目标：回应"AI 参与少"，把 AI 从"文案生成器"升级为"贯穿陪伴链路的协作者"。
> 范围：4 项，共约 4 天（1 人全职）。
> 原则：纵向加深，不横向铺功能；全部复用现有 `aiUsage` 幂等/配额、`contentSecurity`、`privacy`。

---

## 总览

| # | 能力 | 加分 | 工时 | 模型调用 | 合规风险 |
|---|---|---|---|---|---|
| 1 | AI 成长解读（跨期） | 中 | 1 天 | 有（同 suggest） | 无 |
| 2 | 依据可视化 | 中 | 0.5 天 | 无 | 无 |
| 3 | AI 风险提示（规则版） | 高 | 0.5 天 | 无 | 中（措辞边界） |
| 4 | AI 陪伴计划（任务清单） | 中—高 | 2 天 | 有（生成时一次） | 无 |

**叙事一句话**：
> AI 不只给建议——它能跨期解读孩子的变化、告诉你依据了哪几条记录、在发现风险线索时提示人工介入，并把建议变成可勾选、可追踪的陪伴计划。

---

## 1. AI 成长解读（跨期）

### 数据
- 输入：相邻两期 `growth_records` 的四维分（`scoring.extractDims`）+ 该周期内的陪伴记录摘要
- 输出：`{ summary, highlights[], concerns[], suggestions[] }`（JSON）
- 落库：复用 `app_ai_suggestions`，`kind='trend'`

### 后端
- `services/ai.js`：新增 `trendPrompt(context)`（系统提示 + 两期数据 + 记录摘录 + 输出 JSON 约束）
- `services/companionAI.js`：新增 `generateTrend(student, volunteer)`，复用 `contextFor` 取素材
- `routes/app.js`：`POST /api/app/ai/trend`，请求 `{ studentId }`，走 `aiUsage.run(..., {kind:'trend', studentId}, ...)`
- 返回附 `sources`（见第 2 项）

### 前端
- `pages/child-detail`：趋势图下方新增「本期变化解读」卡片
  - 状态：loading（骨架）/ ready / empty（不足两期）/ error
  - 内容：一句总结 + 亮点 + 需关注 + 一条建议
  - 底部标注：`AI 解读仅供参考，非专业诊断`
  - 缓存：`trend:<studentId>`（TTL 60s），复用 `utils/cache`

### Prompt 要点
- 角色：乡村留守儿童帮扶志愿者助手
- 约束：只基于给定数据，不推断家庭隐私；不贴标签；不下诊断；语气温和具体
- 输出：严格 JSON，字段固定

### 验收
- 两期数据 → 有解读；一期 → 提示"需要至少两期观察"
- 重复点击幂等（同 key 不重复扣费）
- 内容审核通过

---

## 2. AI 依据可视化

### 数据
- 每条 AI 结果附 `sources: [{ id, type: 'record'|'log', period, excerpt }]`
- 轻量版：不新增模型调用，直接取 `contextFor` 已装配的 materials

### 后端
- `generateSuggest` / `generatePoem` / `generateTrend` 返回时附 `sources`（最多 5 条，excerpt 截 40 字并脱敏）
- 落库时写入 `content.sources` 或新字段 `sources`（JSON）

### 前端
- `pages/advice`：底部「依据来源」折叠区，列 `period + excerpt`，点击跳转到对应记录（若有 id）
- `pages/poem-detail`：同上，标注"由这些观察与记录生成"
- `pages/child-detail`：解读卡片同样展示

### 验收
- 无素材时隐藏该区域
- 点击可跳转或至少可读
- 不新增模型调用（`aiUsage` 计数不变）

---

## 3. AI 风险提示（规则版）

### 数据
- 扩展 `services/ai.js` 的 `hasCrisis` 为分级规则：
  - `critical`：自伤/自杀/被暴力等极端表述
  - `attention`：持续低落、被忽视、家庭变故、频繁提及离别等
  - `none`
- 触发词表 + 简单频率统计（同一记录内多次出现升级）

### 后端
- `services/risk.js`（或并入 `ai.js`）：`detectRisk(text)` → `{ level, hits[], advice }`
- 在 `POST /companion-logs`、`POST /ai/suggest`、`POST /ai/trend` 的响应中附 `risk` 字段
- **不自动联系、不下结论**：`advice` 固定为"建议关注并与监护人/老师沟通"

### 前端
- `pages/child-detail`、`pages/log-detail`：风险提示卡
  - `attention`：浅黄卡「观察到一些需要留意的线索：……。建议与监护人/老师沟通。」
  - `critical`：浅红卡「记录中出现需要立即关注的内容。请尽快联系监护人/老师，必要时寻求专业帮助。」
  - 均带"AI 仅提示线索，不作诊断"标注

### 合规
- 措辞统一为「成长观察线索」/「需要留意」，禁用「监测」「评估」「诊断」
- 危机场景只提示 + 建议转介，不自动外发

### 验收
- 命中/未命中用例
- 误报可人工忽略
- 不新增模型调用

---

## 4. AI 陪伴计划（任务清单）

### 数据（新表）
```sql
create table if not exists public.app_ai_plans (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null,
  volunteer_id uuid not null,
  period text,
  items jsonb not null default '[]'::jsonb,  -- [{id,text,done,done_at}]
  status text not null default 'active',      -- active / archived
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_app_plans_student on public.app_ai_plans(student_id, created_at desc);
create index if not exists idx_app_plans_volunteer on public.app_ai_plans(volunteer_id, created_at desc);
```

### 后端
- `services/companionAI.js`：`generatePlan(student, volunteer)`，复用 suggest 的 activities，扩展为 `[{text, goal, minutes}]`
- `services/database.js`：`createPlan` / `listPlans` / `updatePlanItems`
- `routes/app.js`：
  - `POST /api/app/plans`（生成，走 `aiUsage`，`kind='plan'`）
  - `GET /api/app/plans?student_id=`
  - `PATCH /api/app/plans/:id`（更新 items 完成状态）

### 前端
- `pages/advice`：建议下方「加入陪伴计划」按钮 → 生成/追加任务
- `pages/child-detail`：新增「本次陪伴计划」区块，checkbox 勾选，即时 PATCH
- 完成度进度条（如 2/5）

### 验收
- 生成 → 勾选 → 刷新后状态保留
- 权限：仅结对志愿者/管理员可操作
- 幂等：同 key 不重复生成

---

## 施工顺序

1. **第 1 天**：后端基建（`sources` 字段、`risk.js`、`trend` 接口）
2. **第 2 天**：前端解读卡 + 依据来源 + 风险提示卡
3. **第 3 天**：陪伴计划（表 + 3 接口）
4. **第 4 天**：前端计划 UI + 全链路联调 + 截图/视频素材重录

## 复用与不改动

- 复用：`aiUsage.run`（幂等/配额/熔断）、`contentSecurity.checkText`、`privacy.sanitize`、`masking`、`utils/cache`、`components/skeleton`
- 不改：登录/角色体系、结对关系、现有 suggest/poem 的行为与计费
- 不新增：图片上传、语音、对话式多轮（留给"未来规划"）
