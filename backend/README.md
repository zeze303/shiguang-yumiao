# 拾光育苗独立后端（阶段 1 + 阶段 2）

Node.js 22+、Express、Supabase。独立运行，连接既有 growth_students / growth_records；只新增 app_* 表，不依赖其他项目代码或进程。

## 启动与验证

```powershell
Set-Location 'E:/WorkSpace/Competition/项目/拾光育苗/backend'
npm install
Copy-Item .env.example .env
# 编辑 .env 后启动
npm start
```

```powershell
npm run check
npm test
```

check 逐一执行项目 JS 的 node --check 并检查禁止的 emoji，排除 node_modules。测试使用 Node 内置运行器、backend 内临时 JSON 和 mock；不调用真实微信、DeepSeek、生图或 Supabase，不改正式 data/db.json。

## 配置与数据库

| 环境变量 | 说明 |
| --- | --- |
| SUPABASE_URL | 既有 Supabase 项目 URL |
| SUPABASE_SERVICE_ROLE_KEY | 仅服务端持有的 service_role 密钥 |
| WX_APPID、WX_SECRET | 小程序微信登录及内容安全凭据 |
| DEEPSEEK_API_KEY | DeepSeek 密钥，模型固定 deepseek-chat |
| PORT | 监听端口，默认 3000 |
| IMAGE_API_KEY | 生图密钥，空值直接使用默认封面 |
| IMAGE_API_BASE | 默认 https://quanzil.com/v1 |
| IMAGE_MODEL | 默认 gpt-image-2 |
| SUPABASE_COVERS_BUCKET | 默认 shiguang-covers；生成封面使用 public bucket 的 poems/ 子目录 |
| IMAGE_DOWNLOAD_HOSTS | 生图URL下载可信主机，逗号分隔精确域名；为空时仅允许 IMAGE_API_BASE 主机 |
| WX_CONTENT_SECURITY | 默认 false；设为 true 且微信凭据齐全后启用文本审核 |

在既有 Supabase 库执行 supabase_schema_app.sql；前提是 growth_students.id 为 text，growth_records 已存在。SQL 包含七张 app_* 表的索引、外键、唯一约束、RLS，以及原子兑换/作废函数；没有修改 growth_*。本次未执行远程迁移。阶段 2 不需要新增表或列。

Supabase URL/密钥同时配置则使用 Supabase，两项都空则使用 backend/data/db.json，只填一项拒绝启动。远程错误直接失败，不静默回退或缓存远程数据。JSON 使用 snake_case 顶层列；API/服务返回 camelCase，JSON content/subscores 内部键保持原样。兼容本地顶层 camelCase 列。JSON 模式使用单进程写队列和临时文件替换，仅用于单进程开发。

JSON 顶层数组：app_volunteers、app_sessions、app_relations、app_companion_logs、app_growth_poems、app_ai_suggestions、app_invite_codes、growth_students、growth_records。首次登录自动创建 guest/active。既有 volunteer/admin 角色不变；管理员可用数据库手工设置或由 admin 邀请码升级。

## 认证与数据范围

响应统一为 `{ success, data, message? }`，错误 data=null。除 login 外请求均传 `Authorization: Bearer <token>`。token 为随机 32 字节的十六进制字符串，会话有效期 7 天；每次请求重新加载角色和账号状态。logout 删除当前会话，旧 token 立即失效，其他会话不受影响。

guest 静默登录默认角色，可访问公开聚合统计、redeem、登录、注销及本人资料编辑；学生、记录、陪伴日志、AI、诗及管理接口均 403 并提示“当前为游客身份，请先完成认证”。volunteer 只可访问当前结对孩子；解除结对后所有孩子数据读写、AI 请求均失去权限。陪伴记录 GET 进一步限制为自己的记录。poems 返回当前结对孩子的诗，允许同孩子的协作展示。admin 不受结对范围限制。所有 admin 接口统一 requireAppRole('admin')。

401：未认证/过期；403：禁用/无权限；404：数据不存在；409：重复结对；422：审核拒绝或写诗素材不足；502：模型异常；503：凭据未配置或审核服务异常。

## 接口清单

所有路由前缀为 /api/app。

| 方法 | 路由 | 请求/用途 |
| --- | --- | --- |
| POST | /login | `{ code }`，返回 token、role、profile（id/name/avatar） |
| PATCH | /profile | `{ name?, org? }`，至少一项；编辑当前登录账号，返回 id/name/avatar/org/role |
| POST | /logout | 删除当前会话，返回 data=null |
| GET | /public/overview | 无需登录；只返回孩子/学校/记录数量，不返回任何孩子明细 |
| POST | /redeem | 需登录，`{ code }`；一次性邀请码原子升级为 volunteer/admin。同级或降级兑换拒绝且不消费。 |
| GET | /students | 当前范围的孩子，含最新四维、等级和预警 |
| GET | /students/:id | 脱敏详情 |
| GET | /students/:id/records | 成长记录时间倒序 |
| GET | /companion-logs | 我的陪伴记录；可传 ?student_id=...，admin 可看全部 |
| POST | /companion-logs | `{ studentId, type, content, images }`；兼容 student_id |
| POST | /ai/suggest | `{ studentId }` |
| POST | /ai/poem | `{ studentId, period }` |
| GET | /poems | 当前结对范围的成长诗；可传 ?student_id=... |
| GET | /admin/overview | studentCount、volunteerCount、averageScore、alertCount、unscoredCount、levelDistribution |
| GET | /admin/students | 全部孩子，沿用脱敏及评分字段 |
| GET | /admin/volunteers | 志愿者/管理员列表，含 relationCount，不返回 openid；电话脱敏 |
| GET | /admin/relations | 全部结对 |
| POST | /admin/relations | `{ volunteerId, studentId }`，重复返回 409 |
| DELETE | /admin/relations/:id | 解除结对，成功 data=null，不存在 404 |
| GET | /admin/alerts | 最新四维存在预警/高危的孩子及 warnings |
| POST | /admin/invite-codes | `{ targetRole: "volunteer"|"admin", expiresInDays? }`，生成16位可读随机码 |
| GET | /admin/invite-codes | 邀请码管理列表 |
| POST | /admin/invite-codes/:id/revoke | 作废 active 邀请码，used 码不能撤销 |

陪伴记录 type 为 探访/通话/活动/其他，content 为 1..4000 字符，images 可省略（默认 []），最多 9 个 HTTPS URL；不接受带账号密码的 URL。只有服务端认证账号能写 volunteerId。没有图片上传接口，不抓取 images 中的 URL。

列表按 createdAt 降序，再按 period/id 稳定排序。overview 按每个孩子最新一条成长记录计算；无记录不参与平均分、等级分布；volunteerCount 只计 role=volunteer（含 disabled），alertCount 按孩子去重。

邀请码由 app_invite_codes 保存：id、唯一 code、target_role（volunteer/admin）、created_by、used_by（可空）、used_at、expires_at（可空）、status（active/used/revoked）、created_at。兑换时账号和邀请码均加行锁，角色升级与 used 状态在同一事务提交；数据库已有账号角色不会因迁移被重置。管理员列表返回码及使用者信息，创建者始终由已认证 admin 确定。

公开发布选择仅发布业务规模统计：studentCount、schoolCount、recordCount。彻底移除均分、等级分布、评分人数及依评分状态变化的抑制标志，评分或等级变化不会影响公开响应；规模数量仍可变动，但不携带成长评分信息。原 PUBLIC_OVERVIEW_MIN_SAMPLES 配置已移除。

## 本人资料编辑

`PATCH /api/app/profile` 需要 `Authorization: Bearer <token>`，仅接受 JSON 对象中的 name/org，至少一项。name 去掉首尾空格后为1到20个 Unicode 码点；原始输入不允许换行（含 CR/LF/Unicode 行分隔符）和尖括号，避免 HTML 标签。org 为0到30个 Unicode 码点，按原值保存，空字符串表示清空。未传字段保持不变。

成功为200：`{ success: true, data: { id, name, avatar, org, role } }`。沿用登录 profile 的 id/name/avatar 并补充 org/role，不返回 openid、手机号等数据库内部字段，不改变既有登录响应。更新目标仅取会话账号；body 包含 role/id/openid 或其他额外字段一律400，整次更新不写入。guest/volunteer/admin 均可编辑本人资料，不允许借此修改角色。

错误沿用 `{ success: false, data: null, message }`：400 参数错误；401 未登录、会话无效/过期或账号不存在；403 账号禁用/角色异常；404 鉴权后更新时账号已不存在；413 超过64KB请求体；500 存储或服务内部异常。未新增业务 code 字段，以 HTTP 状态码和 message 表达错误。

`findOrCreateVolunteer` 仅在新建账号时将 org 写为“拾光育苗项目组”，不回填已有空组织，不覆盖用户主动清空的值。`updateVolunteerProfile(id, patch)` 在 JSON 与 Supabase 模式均只更新 name/org，不写入角色或身份字段。无需数据库迁移。CORS 已允许 PATCH。

验证：`node --test tests/profile.test.js` 覆盖改名/去空格、改组织、清空、同时更新、长度边界、空名/类型/换行/标签、额外字段与越权输入、401、默认组织及清空后重新登录、数据库字段白名单和 PATCH 预检；`npm test` 全量回归，`npm run check` 检查语法和禁用字符。测试使用隔离 JSON 存储，不调用真实 Supabase；远程存储仍需部署环境联调。

## 四维与脱敏

子指标采用贡献分求和：心理 5 项 × 上限20，其余 4 项 × 上限25；默认 12/15，使四维均为60。缺项、非有限数值、越界或错误 JSON 回退旧四维列；不自动猜测历史每项百分制数据。综合分为四维均值四舍五入，等级按 80/60/40 阈值；hasWarning 对“预警”“高危”为 true，“关注”仅列入 warnings。无记录或旧四维缺失、非有限、越界时 extractDims/overall/level 均为 null，不补0、不产生预警、不参加平均和等级分布；有效的0分仍可参与评分。API、admin统计、预警及AI上下文共用此结果。

学生响应使用字段白名单，隐藏 note/审计字段，自由文本评语不直接返回。姓名、电话、身份证脱敏，监护人隐藏。地址优先经校验的 county/district + township/town；自由文本从开头逐级解析，禁止村组道路门牌进入行政名称，“某镇西路”等歧义或无法确认边界返回“已隐藏”。admin 同样脱敏。

AI 只传年龄、性别、四维、等级及近10条陪伴记录/近3条成长评语。volunteer 的陪伴素材同时按 studentId 和当前 volunteerId 过滤，即使多人结对或结对交接也不使用他人记录；admin 可使用该孩子全部陪伴记录。模型调用前替换该孩子已知姓名、监护人、学校、地址、手机号及身份证，另过滤常见电话/证件/地址模式。统一 services/privacy.js 对 NFKC 归一后的已知字段允许空格/分隔符变体替换，过滤带空格/短横线电话、证件、无门牌村组地址；无法确定的联系方式/地址片段整段隐藏。摘要、历史建议再次过滤，首次建议候选在重生成判定之前立即做隐私检查与内容审核，不安全候选直接兜底，不成为下一次模型输入；安全候选复制安全化后才加入历史。最终生成结果在落库和生图前检查。诗列表按 id/studentId/title/content/period/coverUrl/createdAt 白名单返回，检查标题、正文及周期；含隐私时整组文案和周期隐藏、封面回退，未知导入字段不下发；有残留则安全兜底、不落库、不生图。规则无法识别所有语义隐私，仍须使用脱敏素材，避免未知第三人的信息。

## AI、去重与内容审核

services/ai.js 已按 拾光育苗_AI_Prompt设计_v1.md 换成正式系统和用户文案。建议严格校验 status 字符串、2..3条 openers、3条 activities、2..3条 cautions；统一附 disclaimer="仅供参考，非专业诊断"。诗标题最多8字，正文6..10行。DeepSeek 超时30秒，错误结构不落库。

陪伴建议流程：读取四维/最近记录，输入审核与脱敏；空记录或空白评语不作为素材，无素材直接返回说明“当前缺少成长记录，建议先补充陪伴记录”的兜底，不调用模型、不落库。摘要子调用产出2..3句；摘要失败则用最多3条、每条200字符的已脱敏素材继续生成，若后续生成也失败则返回兜底；所有兜底保留独立危机标记对应引导。再取该孩子跨志愿者最近3条建议，追加“避免与以下雷同”；以字符二元组 Dice 相似度 >=0.8 判断过度雷同，最多重生成1次。仍重复或模型输出审核拒绝时返回固定兜底，不落库。审核通过才写 app_ai_suggestions（kind=suggest、model=deepseek-chat）。危机检测使用完整选取素材，在脱敏及每条1500字符截断之前计算独立 crisis 布尔标记；截断不清除此标记。危机词匹配到自伤/极端情绪等时，状态和注意事项加入“建议尽快联系孩子的监护人或老师，共同关注。”，兜底也保留该引导。规则检测不能替代人工判断。

services/contentSecurity.js 提供 checkText(content, openid)、setChecker(asyncChecker)、resetChecker()。WX_CONTENT_SECURITY=true 且 WX_APPID/WX_SECRET 完整时，缓存微信 access_token 并调用 msg_sec_check v2；文本分段审核，任一段 reject/review/未知结果均拒绝。仅非生产环境允许凭据缺失或开关关闭时跳过；NODE_ENV=production 时必须 WX_CONTENT_SECURITY=true 且凭据完整，否则拒绝启动，运行时内容处理也返回503；启用后的网络、token 或接口异常返回503，不放行。真实上线应明确开启并验证。审核点包含陪伴记录入库、AI素材输入、摘要输出、最终建议/诗输出。输出拒绝不落库，返回安全兜底。当前实现为文本审核，图片审核仍需额外接入。

## 付费请求控制

POST /ai/suggest、/ai/poem 必须传 Idempotency-Key（8..128位字母/数字/下划线/短横线，推荐UUID）。同账号同键同参数的进行中请求共用任务，成功结果在幂等保留期内跨日复用；不同参数返回409。失败/重启中断请求仍保留占用，禁止同键重复付费。权限校验在复用之前执行。账号每日默认20请求（AI_ACCOUNT_DAILY_LIMIT），生成前原子预留，失败不退回以防重试滥用。UTC每日重置。

全局生成及付费调用并发上限默认3（AI_MAX_CONCURRENCY），超限立即429而非无界排队。每次DeepSeek调用（摘要、生成、去重重试）及生图均占预算单位，默认每日500（AI_GLOBAL_DAILY_UNITS），耗尽429熔断；不是人民币计费金额，需按供应商成本保守设定。生图遇熔断保留默认封面。无AI key等兜底不调用付费服务。

账本 backend/data/ai-usage.json 采用串行预留+临时文件替换，生产必须 AI_SINGLE_INSTANCE=true 并为 backend/data 挂载持久磁盘（Render配置持久盘），否则拒绝启动。当前仅支持单进程/单实例，禁止集群或多个实例共享此账本；扩容前必须换成事务数据库/Redis控制。不能因重部署丢失账本，否则预算重置。生产声明是部署者对拓扑/持久盘的确认，代码不能自动证明盘持久。日配额与幂等记录独立管理：日切仅重置账号计数和调用预算，绝不清除幂等记录。记录自首次预留起默认保留7天（AI_IDEMPOTENCY_TTL_DAYS），包括成功、失败、pending；旧版本记录迁移时给予完整保留期。过期记录在事务中清理，运行中的请求不清理。容量默认10000（AI_IDEMPOTENCY_MAX_RECORDS），容量满拒绝新请求，不淘汰仍在保留期内的记录；超过保留期同键可再次付费。幂等结果保存在服务端账本，不含密钥。并发名额获取及整个预留写盘过程均由 try/finally 覆盖，write/rename失败也会释放。

页面关闭后的恢复：前端需把 Idempotency-Key 与账号、接口、studentId、period、发起时间持久保存到小程序本地存储，重新打开时对未确认结果的原请求复用原键和参数；后端可在保留期内恢复相同结果。页面内变量丢失且前端未持久保存键时，后端无法识别一个新键属于原请求，必须先查诗列表并由用户确认后再生成，不能自动以新键重试。超过7天保留期或更换账号/参数需明确发起新请求；这段是前端对接策略，本次未修改前端。

## 异步封面

POST /ai/poem 先审核文字并写 app_growth_poems，立即返回包含 title/content 的诗记录，另有 id、studentId、period、coverUrl 等字段。初始 coverUrl=/assets/default-poem-cover.svg。无素材返回422，并明确提示“暂无可用于写诗的素材，请先添加陪伴记录”；成长诗不调用摘要。模型调用/结构校验失败或审核拒绝返回静态兜底文字，没有诗 ID，不入库也不生图；审核服务和数据库错误仍阻断。

响应后后台调用 IMAGE_API_BASE/images/generations，风格为童趣手绘、暖色、红金协调、无文字无水印。生图超时60秒，失败不影响文字并保留默认封面。支持 b64_json 或 HTTPS URL：下载后通过 PNG/JPEG/WebP 文件头校验，最多12MiB，使用随机 UUID 文件名上传到 Supabase Storage，再把绝对 public URL 写入 cover_url。不会写入本地生成目录，也不保留上游临时URL。URL下载仅允许 IMAGE_DOWNLOAD_HOSTS 配置的可信域名（默认生图API主机），禁止跳转、账号密码和自定义端口，下载/Storage请求超时15秒。缺少生图key或Supabase URL/service-role key直接回退默认封面，不调用生图、不上传。前端轮询 GET /poems?student_id=... 并按诗 ID 找 coverUrl，不需要再次调用 AI。一次 POST 是新诗；同诗 ID 进行中任务去重，不受缓存淘汰影响。完成去重缓存最多1024条、TTL为24小时，入队和任务结束时清理过期项并淘汰最旧项；过期或淘汰后再次显式入队允许生成。GET 永不触发生图，已保存封面复用。

后台任务是单进程内存任务，进程中断保留默认封面，不自动重试。选用了规格允许的失败回退策略；多实例/需要可靠重试时应增加持久任务队列。Storage 默认使用 shiguang-covers bucket 的 poems/<uuid>.png|jpg|webp，返回 https://<ref>.supabase.co/storage/v1/object/public/shiguang-covers/poems/<uuid>.<ext>。bucket 不存在时通过服务端凭据创建为 public，限制 MIME 和12MiB；已存在的 private bucket 不自动公开，直接回退。上传错误也回退仓库内随部署发布的 /assets/default-poem-cover.svg，它不依赖临时生成文件；前端需将此默认相对路径按后端域名解析，生成成功的封面始终为Storage绝对URL。静态封面不含姓名/地址，只用已审核诗文生成。历史 /assets/generated/* 记录不会自动迁移，已有本地文件应单独迁移或将失效记录重置默认封面。

## 测试与真实联调

测试覆盖阶段1登录/注销、结对权限、地址脱敏、评分；阶段2陪伴记录校验/权限、admin所有接口、重复结对、解除后权限、摘要子调用、最近3条历史、去重重生成及重复兜底、危机引导、审核拒绝不落库、微信token缓存与失败阻断、生图成功/失败、任务去重及不阻塞文字。所有外部 fetch 均 mock。

仍需真实环境联调：Supabase迁移及并发唯一约束、微信登录和 msg_sec_check 权限/配额、DeepSeek JSON遵循率/实际文案、quanzil的模型参数与URL/base64返回格式、Storage bucket public状态、service-role创建/上传权限、对象可公开读取及小程序Storage下载合法域名配置。生图返回CDN URL时还需确认可信域名并加入 IMAGE_DOWNLOAD_HOSTS。部署需HTTPS与合法域名，配置网关登录/AI限流；定期清理过期会话，按部署拓扑收紧CORS。密钥不入库、不下发前端、不写日志。
