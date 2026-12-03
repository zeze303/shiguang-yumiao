# AI 深度融合后端第二批：AI 陪伴计划

## 交付范围

仅修改 backend。保留工作区原有第一批未提交改动；未执行 SQL、未部署、未提交 Git。

本次文件：
- services/companionAI.js：新增 generatePlan；generateSuggest 增加默认开启的 persist 参数，计划复用同一安全建议链路但不写建议历史。
- services/database.js：注册 app_ai_plans；新增 createPlan/getPlan/listPlans/updatePlanItems。
- routes/app.js：新增三个计划接口及读取脱敏。
- scripts/ai-depth-batch2.sql：新表、两个排序索引、状态/JSON 数组约束、RLS 和 service_role 权限。
- tests/ai-plans.test.js：新增 5 个测试组。
- AI_DEPTH_BATCH2_REPORT.md：本报告。

## 接口契约

三个接口均要求 Authorization: Bearer <登录 token>。沿用 success/data/message 包装；带机器码的异常同时返回 code。

### POST /api/app/plans

请求：{"studentId":"学生 ID"}。
必须带 Idempotency-Key：8 到 128 位字母、数字、下划线或连字符。
调用 aiUsage.run(accountId, key, {kind:'plan', studentId}, task)，同账号同 key 同请求不重复生成/落库/扣配额；同 key 不同操作返回 409。
成功 200，data 为计划对象：

```json
{
  "id": "计划 UUID",
  "studentId": "学生 ID",
  "volunteerId": "生成者 ID",
  "period": "2026-12",
  "items": [{
    "id": "任务 UUID",
    "text": "AI 生成：一起画画",
    "goal": "在尊重孩子意愿的前提下，一起完成活动并倾听分享",
    "minutes": 5,
    "done": false,
    "done_at": null
  }],
  "status": "active",
  "createdAt": "ISO 时间",
  "updatedAt": "ISO 时间"
}
```

period 使用生成时的上海时区年月。复用 suggest 的三个 activities，固定补充可执行目标与建议时长 5 分钟，不新增模型二次扩写。不是承诺仅调用一次模型：沿用原有摘要、建议及相似度重试机制，各调用受 paidCall 限制。现有 suggest/poem 行为与计费不改。

同 key 在勾选后重放，返回同一计划的当前完成状态。无素材沿用安全默认活动；不安全模型输出沿用安全降级。最终完整 items 仍须通过隐私与 contentSecurity 审核，否则不落库；风险线索时目标附监护人/老师沟通提示。

### GET /api/app/plans?student_id=<学生 ID>

student_id 必填；成功 200，data 为该学生最近 10 条计划，createdAt 倒序，id 作为同时间排序补充。不另按生成者限制：当前与该学生结对的志愿者均可读写，管理员沿用项目已有全局 admin 权限。

### PATCH /api/app/plans/:id

请求：{"items":[{"id":"已有任务 ID","done":true}]}。
成功 200，data 为更新后的完整计划。items 为 1 到 100 个不重复任务补丁；仅允许 id、done，不允许覆盖 text/goal/minutes/done_at。未知任务或非布尔 done 返回 400，整批不写入。
首次完成由服务端设置 done_at，重复勾选保留时间；取消完成清空 done_at；未提交的任务不变。JSON 模式串行写入；Supabase 模式按 updated_at 乐观并发比较并重试，避免不同任务并发勾选相互覆盖。

## 权限与审核

- guest 禁止访问，失效/未登录会话由现有 appAuth 拦截。
- POST/GET/PATCH 均使用 accessibleStudent；非 admin 无当前结对关系返回 403，包括已缓存生成请求重放。
- admin 沿用现有角色体系，无额外组织层级模型。
- 输入上下文复用 privacy、masking 及 contentSecurity；计划文本含 AI 标注。
- 输出再次脱敏 period/text/goal，避免历史存量文本泄露隐私。
- SQL 启用 RLS，不为 anon/authenticated 开放直连，后端使用 service_role 并负责业务授权。

## 错误码

| HTTP | code（如有） | 含义 |
|---|---|---|
| 400 | 无 | studentId/student_id/Idempotency-Key 等输入无效 |
| 400 | INVALID_PLAN_ITEMS | 空补丁、重复/未知任务、类型错误、额外任务字段 |
| 401 | 沿用鉴权响应 | 未登录或会话过期 |
| 403 | 无 | guest 或与学生未结对 |
| 404 | 无 | 学生/计划不存在 |
| 202 | AI_PENDING | 同一操作仍在生成 |
| 409 | IDEMPOTENCY_CONFLICT | 相同 key 用于不同请求 |
| 409 | PLAN_UPDATE_CONFLICT | Supabase 并发更新重试耗尽，可重试 PATCH |
| 422 | AI_FAILED | 最终内容审核不通过，未写入计划 |
| 429 | 无或 AI_FAILED | 配额、预算或并发限制 |
| 502/503 | AI_FAILED 或无 | 生成/审核服务失败或配置不满足 |

## SQL 与上线边界

SQL 绝对路径：E:\WorkSpace\Competition\项目\拾光育苗\backend\scripts\ai-depth-batch2.sql。
文件已写入，线上待人工执行，本次未执行。未连接真实 Supabase，也未进行真实供应商调用；Supabase 查询与乐观并发逻辑仅代码审查，仍待 SQL 执行后的线上联调验证。

幂等继承现有 aiUsage 的单实例、持久磁盘及保留期限制：默认 7 天。计划落库与文件账本不是同一数据库事务，进程在两者之间崩溃时不具备跨存储 exactly-once 保证。多实例或严格崩溃恢复幂等需要后续统一事务存储，不在本批擅自改造基建。

## 验证结果

先新增测试并实际观察失败：4 个测试组因缺少 generatePlan、createPlan 及路由失败；实现后通过，并补充第 5 组隐私/风险回归。

最终执行：
- npm test：40/40 通过，0 失败；含新增 5 组。
- npm run check：33 个项目 JS 文件语法与无 emoji 检查通过。
- git diff --check：通过；Git 提示 LF/CRLF 自动转换警告，无空白错误。

覆盖：生成落库、活动复用且不改建议历史、内容审核拒绝、隐私降级及风险沟通提示、最近 10 条、勾选持久化/取消/时间稳定、部分补丁并发、不允许改文本、未知及重复任务、未结对越权、管理员与 guest、幂等不重复生成、跨操作 key 冲突、勾选后同 key 重放保留最新状态。

复验命令（backend 目录）：
```powershell
npm test
npm run check
```
