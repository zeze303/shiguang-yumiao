# AI 深度融合后端第一批交付报告

## 范围与验证

只修改 backend；未改前端、登录、角色、结对逻辑，未新增依赖，未提交 Git。

- npm test：35 项通过，0 失败（新增 7 项测试）。
- npm run check：32 个 JS 文件语法与无 emoji 检查通过。
- git diff --check：通过，只有 Git 行尾转换提示。
- 测试使用本地存储和模拟提供商；未调用真实模型，未连接或修改线上库。

## 改动文件

- services/ai.js：trend prompt、严格固定 JSON 结构校验；沿用 paidCall。
- services/companionAI.js：generateTrend；sources 与 risk 装配；suggest/poem 成功与原有降级返回附 sources。历史建议送模型前剔除新增元数据，不改变原有摘要、重试、去重、计费路径。
- services/risk.js：纯本地分级规则。
- services/aiUsage.js：识别并保留 NO_TREND_DATA，不改变预算与幂等逻辑。
- routes/app.js：trend 路由、陪伴记录响应 risk、诗列表 sources。
- server.js：对外错误码白名单加入 NO_TREND_DATA。
- supabase_schema_app.sql：新装与升级兼容 trend kind、诗 sources。
- scripts/ai-depth-batch1.sql：已有线上库独立迁移。
- tests/ai-depth.test.js、tests/ai-depth-security.test.js：新增功能、安全和兼容测试。
- AI_DEPTH_BATCH1_REPORT.md：本报告。

## 接口

新增 POST /api/app/ai/trend

请求头与现有 AI 接口一致：Authorization: Bearer <token>、Idempotency-Key（8 到 128 位字母、数字、下划线或连字符）。
请求体：{"studentId":"学生 ID"}
成功 data：{summary, highlights:[], concerns:[], suggestions:[], sources:[], risk:{level,hits:[],advice}}

- 按真实周期时间选最新两个不同周期；同一周期不同格式（如 2026-10、2026年10月）合并，以最新入库版本为准。
- 两期均须有 scoring.extractDims 可提取的完整四维分；不以零分替代缺失数据。不跳过最新不完整周期去拼凑旧数据。
- 两期不得重叠；周期格式复用既有年月、季度、季节、年份解析器。
- 陪伴记录限制为前一期起点至后一期终点，采用上海时区左闭右开边界；复用普通志愿者仅本人记录、管理员全部记录的现有范围。
- 无文字素材但两期四维完整时仍可解读，sources 返回空数组。
- 一次 trend 模型调用，陪伴摘要使用本地脱敏截取，不额外调用摘要模型。

现有响应增量：
- POST /api/app/ai/suggest：增加 sources 和 risk（含原有降级结果）。
- POST /api/app/ai/poem：增加 sources（含原有降级结果）。
- GET /api/app/poems：返回 sources；历史无字段返回 []。
- POST /api/app/companion-logs：data 增加 risk，依据实际保存/幂等返回记录计算，而非重试请求文本。

## sources

结构：[{id,type:'record'|'log',period,excerpt}]，按来源去重，最多 5 条。只取 contextFor 已装配素材，有 ID 才生成可追溯来源；excerpt 先复用 privacy 和 masking 脱敏，再按 Unicode 字符截取 40 字。无素材返回 []。

suggest/trend 存入 app_ai_suggestions.content.sources；poem 存入 app_growth_poems.sources（JSONB），原有诗正文仍为 text。

## 风险规则边界

- critical：自伤、自杀、伤害自己、被殴打、家暴等表达。
- attention：持续低落、无人关心、家庭变故、反复提及离别等表达。
- 同一记录 attention 命中累计至少 3 次升级 critical；不同记录不累计升级。
- 风险计算先于文本脱敏和截断，避免尾部线索丢失；hits 仅返回固定的“需要留意”线索名称，不回传含隐私的原句。
- advice 始终为“建议关注并与监护人/老师沟通”。不自动联系，不对孩子作结论。
- 新增提示措辞避免禁词；trend 模型输出含禁词将拒绝返回。既有 suggest/poem 免责声明保持不变，以遵守不改原有行为的要求。
- 这是词表规则，不做否定、引用或语境理解，存在误报/漏报，需要人工核实；未实现自动外发或人工处置状态功能。

## 错误码

- NO_TREND_DATA / HTTP 422：少于两期有效的不同周期，或所选相邻两期分数不完整/周期重叠；明确提示“需要至少两期观察”。
- AI_PENDING / HTTP 202：复用生成处理中状态。
- IDEMPOTENCY_CONFLICT / HTTP 409：同 key 不同请求。
- AI_FAILED：复用内容拒绝、模型结构/调用失败等既有统一错误处理；具体状态由现有 aiUsage 规则决定。
- 无效 studentId / HTTP 400、无结对权限 / HTTP 403、学生不存在 / HTTP 404、配额等 HTTP 429：沿用现有行为。

## 测试覆盖

正常 trend、周期去重与排序、周期边界及本人素材范围、数据不足与分数缺失、严格 JSON、输入与输出审核、隐私拦截、禁词拦截、无素材四维可用、来源结构/数量/脱敏/持久化与降级路径、risk 各级与未命中/重复升级/跨记录不升级、HTTP 幂等及错误码。原有计费、重试、权限等回归全部通过。

## 线上 SQL（尚未执行）

部署前在既有 Supabase 库执行 scripts/ai-depth-batch1.sql：

```sql
begin;
alter table public.app_growth_poems add column if not exists sources jsonb not null default '[]'::jsonb
  check (jsonb_typeof(sources) = 'array');
alter table public.app_ai_suggestions drop constraint if exists app_ai_suggestions_kind_check;
alter table public.app_ai_suggestions add constraint app_ai_suggestions_kind_check
  check (kind in ('suggest', 'poem', 'trend'));
commit;
```

无需新增表，不改 growth_* 表，不回填旧内容，不改变 RLS。此迁移按仓库现有默认约束名编写，真实线上执行和模型联调仍待部署环境验证。
