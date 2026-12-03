# AI 能力前端接入报告

## 范围
仅修改小程序前端、前端检查脚本及本文档。未修改 backend、配置、隐私能力或现有视觉主布局，未新增依赖。沿用 card/notice/section 样式、既有 SVG、原生 checkbox/progress 与 skeleton。

## 改动文件
- app.json：注册 ai-sources、risk-card。
- components/ai-sources/index.{js,json,wxml,wxss}：来源折叠，最多五条，无来源隐藏。
- components/risk-card/index.{js,json,wxml,wxss}：attention/critical 两级提示及免责声明，none 隐藏。
- pages/child-detail/index.{js,wxml,wxss}：趋势解读、风险汇总、最新陪伴计划、完成度、勾选保存与回滚。
- pages/advice/index.{js,wxml}：建议来源、加入陪伴计划、加载/失败/成功反馈与防重复提交。
- pages/poem-detail/index.wxml：诗文来源。
- pages/log-detail/index.wxml：记录风险提示。
- pages/log-create/index.js：保存后失效趋势及建议缓存。
- utils/api.js：趋势/计划接口；保留记录创建响应的风险，供日志列表适配使用。
- utils/page.js：账号/权限失效时清除新增敏感数据。
- scripts/check-ai-features.js：新增可独立运行的行为与契约检查。
- scripts/check-frontend.js：串联新检查与既有 check-ui-details。

## 接口对接
所有请求继续使用 utils/request.js 的统一基址、Bearer、超时、错误码和会话检查，没有新增传输层。

| 接口 | 输入/处理 |
| --- | --- |
| POST /api/app/ai/trend | {studentId}；携带 Idempotency-Key（现有后端 AI 预算/幂等管线需要）；失败重试复用，成功清除 |
| POST /api/app/ai/suggest | 沿用原调用；消费 sources、risk |
| GET /api/app/poems | 沿用列表与原诗歌生成链路；展示持久化返回的 sources |
| POST /api/app/companion-logs | 沿用创建；保留响应 risk |
| GET /api/app/companion-logs | 优先使用服务端 risk，否则补入当前会话缓存过的同记录 risk |
| POST /api/app/plans | {studentId}；通过 idempotency.operation 生成并保留 Idempotency-Key；成功后按钮禁用 |
| GET /api/app/plans | {student_id}；后端按时间倒序，采用第一份作为本次计划；从建议页返回档案时刷新 |
| PATCH /api/app/plans/:id | {items:[{id,done}]}；仅发送变化项，提交期间禁用勾选，成功使用服务端完整结果 |

## 状态机
- 趋势：loading（复用 skeleton）→ ready / empty / error。仅 422 + NO_TREND_DATA 映射 empty，固定提示“需要至少两期观察记录”；其余错误显示重试。缓存 trend:<studentId>，TTL 60000ms；命中不再次生成；记录创建成功失效缓存。
- 来源：默认收起；展开显示 period + excerpt，最多五条；数组为空时组件不显示。
- 风险：critical 优先于 attention；来源包括趋势、建议、可获得的记录风险；none/缺失不展示。不显示敏感 hits，不在前端做诊断或关键词推断。
- 计划读取：loading → ready / empty / error；空态引导建议页，错误可重试。
- 计划勾选：ready → 乐观更新 + 保存中 → 服务端结果；请求失败还原提交前的 items 与完成度并显示错误。串行保存，避免本地并发覆盖。
- 计划生成：idle → submitting → added / error；失败保留幂等键；成功后禁用再次生成，避免重复点击。
- 权限/会话失效：沿用统一清理机制，新增 trend/risk/plan 同步清除，内存缓存随账号清除。

## 已验证
1. 先运行新增测试得到预期失败“趋势 API 应存在”，再实现。
2. node scripts/check-ai-features.js：退出码 0。
   - 趋势/计划方法、字段、路径编码、幂等头。
   - 趋势四态、缓存命中与 60 秒过期。
   - 来源五条截断、展开收起、无来源清空、三页面绑定。
   - 风险等级/免责声明、创建风险会话内保留。
   - 计划空态、完成度、PATCH 成功与失败回滚。
   - 生成失败同键重试、成功防重复、权限清除。
3. node scripts/check-frontend.js：退出码 0，原有全部检查通过，并纳入 check-ai-features 与 check-ui-details。
   - 18 页四件套、语法/标签/事件、组件/资源、无 emoji。
   - 字段适配、角色/会话、邀请码导航/操作、幂等、纯文字隐私限制。
   - 20 项 UI 断言与 320/375/390/430 宽雷达标签检查。
4. git diff --check：退出码 0。
5. 自查：未引入依赖/新隐私 API；仅两个多处复用的展示组件，无额外抽象。

## 验收边界
未使用微信开发者工具或真机，未向线上创建真实计划/消耗 AI 配额。自动化使用模拟传输验证真实请求契约，不代表线上联调已完成。

已读本地后端契约：记录创建响应带 risk，但记录列表 GET 未补充 risk。因此前端只展示实际拿到的 risk；同登录会话内以内存缓存（最长 24 小时、会话清理时删除）保留创建风险。冷启动后历史日志没有服务端 risk 时不会自行推断，也无法保证历史日志风险卡出现。这是只改前端下的接口边界；孩子详情仍能使用 trend/suggest 的 risk。

工作区原有 docs/视觉升级方案_v1.md 未修改。未自动提交 Git。
