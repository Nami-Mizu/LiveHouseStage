# LiveHouseStage 服务端（首版）

基于 Fastify 5、`@fastify/cookie` 与 `@fastify/websocket` 的官服首版服务端：邮箱账号/session、邮箱验证与密码找回、昵称（24 小时限改）、好友与在线状态、客厅/卧室房间池与匹配、房间 WebSocket 加入/离开和文字聊天、LiveKit 语音凭证签发、AES-256-GCM 加密背景的登录后解密下发，以及登录后的本地自定义 Live2D 模型目录读取与文件下发；房间背景会按服务器时间自动切换 day / night / midnight 光周期。默认本地开发可使用内存存储；配置 `DATABASE_URL` 后写入 PostgreSQL，配置 `REDIS_URL` 后使用 Redis 限流；生产部署强制要求 PostgreSQL、Redis、SMTP 与公开 Web 地址。

## 运行

环境：Node.js 26（验证于 26.13.0）、pnpm 12.23.0。首次使用在仓库根运行 `pnpm install`。

```bash
pnpm dev:server      # 开发模式（tsx watch），默认 http://127.0.0.1:8787
pnpm start:server    # 非 watch 启动
pnpm test            # 服务端自动化测试
pnpm typecheck       # 全仓库类型检查
```

也可以在 `apps/server` 目录下运行 `pnpm dev`、`pnpm start`、`pnpm test`、`pnpm typecheck`。健康检查：

```bash
curl http://127.0.0.1:8787/api/health
```

服务端目录：`src/index.ts` 入口、`app.ts` 组装、`config.ts` 配置、`http.ts` HTTP 与 `/ws` 路径、`realtime.ts` WebSocket/大厅广播、`rooms.ts` 房间池、`store.ts` 存储接口与内存实现、`postgres-store.ts` PostgreSQL 实现、`database.ts` SQL 连接、`migrations.ts` 与 `migrations/` 迁移脚本、`rate-limit.ts` Redis/内存限流、`email.ts` SMTP/控制台邮件、`account.ts` 验证与密码重置流程、`auth-pages.ts` 邮件链接 HTML 页面、`auth.ts` 密码与会话、`voice.ts` LiveKit token 签发、`backgrounds.ts` 背景清单与解密、`avatar-models.ts` 自定义模型目录扫描与文件读取、`errors.ts` 错误类型；共享类型和 zod schema 在 [`packages/protocol`](../../packages/protocol/src/index.ts)。

## 配置

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `LHS_HOST` | `0.0.0.0` | 监听地址 |
| `LHS_PORT`（回退 `PORT`） | `8787` | 监听端口 |
| `LHS_LIVING_ROOMS` | `3` | 客厅数量，1–50 |
| `LHS_BEDROOM_ROOMS` | `12` | 卧室数量，0–200 |
| `LHS_SCENE_TIMEZONE` | 未设置（服务器本地时区） | 场景时钟使用的 IANA 时区（如 `Asia/Shanghai`）；非法值启动报错。06:00–17:00 为 day、17:00–23:00 为 night、23:00–06:00 为 midnight |
| `LHS_SECURE_COOKIE` | `NODE_ENV === 'production'` | 是否给会话 Cookie 加 `Secure` |
| `LHS_TRUST_PROXY` | `false` | 位于可信反向代理（如 Nginx）之后时设为 `true`，以便按真实客户端 IP 限流 |
| `DATABASE_URL` | 未设置 | `postgres://` 或 `postgresql://`。配置后使用 PostgreSQL，启动时自动执行迁移；生产环境必填，未配置时本地回退内存存储 |
| `REDIS_URL` | 未设置 | `redis://` 或 `rediss://`。配置后使用 Redis 做固定窗口限流；生产环境必填，未配置时使用内存限流 |
| `LHS_PUBLIC_URL` | `http://localhost:5173`（开发） | 发送邮件时拼接验证/重置链接的公开 Web 地址；生产环境必填 |
| `LHS_SMTP_URL` | 未设置 | SMTP 连接串（如 `smtps://user:pass@host:465`）；配置后发送真实邮件，未配置时开发模式写入日志；生产环境必填 |
| `LHS_EMAIL_FROM` | `LiveHouseStage <no-reply@localhost>` | 账号邮件发件人 |
| `LHS_ASSET_KEY` | 未设置 | 背景解密密钥，32 字节的标准 base64；必须与已加密背景配套。未设置时背景接口返回 503，客户端回退渐变 |
| `LHS_BACKGROUND_DIR` | 仓库 `content/backgrounds` | 加密背景与 `manifest.json` 所在目录 |
| `LHS_AVATAR_DIR` | 仓库 `content/avatars/custom` | 自定义 Live2D 模型目录；每个模型为含 `model3.json` 或 `*.model3.json` 的子目录；目录不存在时列表为空 |
| `LIVEKIT_URL` | 未设置 | LiveKit SFU 地址，必须以 `ws://` 或 `wss://` 开头 |
| `LIVEKIT_API_KEY` | 未设置 | LiveKit API Key |
| `LIVEKIT_API_SECRET` | 未设置 | LiveKit API Secret（只应保存在服务端） |

非法整数、布尔值或 URL 协议会在启动时抛出错误。三项 `LIVEKIT_*` 必须同时配置或全部留空，只配置一部分会在启动时报错。`NODE_ENV=production` 时还必须设置 `DATABASE_URL`、`REDIS_URL`、`LHS_PUBLIC_URL` 和 `LHS_SMTP_URL`，否则拒绝启动。服务端入口启动时会加载仓库根目录 `.env`（存在时；已有进程环境变量优先），可参考 [`.env.example`](../../.env.example)。数据库/Redis/SMTP、`LHS_ASSET_KEY` 与 `LIVEKIT_*` 都只放在本机或服务器环境，不入库。

## 存储、会话与账号安全

- 配置 `DATABASE_URL` 时使用 `PostgresStore`，启动时自动执行 `apps/server/migrations/*.sql`；未配置时回退 `MemoryStore`（仅限本地与测试）。账号、密码哈希、session、好友、拉黑、设置以及邮箱验证/密码重置一次性令牌持久化在 PostgreSQL。当前在线状态、房间占用、聊天与 WebSocket 连接仍是进程内状态，重启会清空；Redis 用于限流，不保存会话或房间状态。
- 密码使用 Argon2id（`@node-rs/argon2` 默认参数）。session token 为随机值，服务端只保存其 SHA-256；Cookie 名 `lhs_session`，HttpOnly、SameSite=Lax、30 天，生产环境默认加 `Secure`。
- 会话 Cookie 同时用于 HTTP 与 `/ws` 握手鉴权。
- 限流采用固定窗口：注册 30/小时/IP、登录 20/15 分钟/IP+邮箱、邮箱验证 20/15 分钟/IP、重发验证 5/小时/账号、忘记密码 5/小时/IP+邮箱、重置密码 10/15 分钟/IP、好友码查询 30/10 分钟/账号、好友请求 20/小时/账号。超限返回 429 `RATE_LIMITED` 并带 `Retry-After`。配置 `REDIS_URL` 时跨进程共享；Redis 出错时降级到进程内限流并记录日志。
- 注册成功即签发会话并发送验证邮件，邮件发送失败只记录日志、不阻断注册；登录不强制要求邮箱已验证。验证令牌 24 小时有效、一次性，成功后 `SelfUser.emailVerifiedAt` 有值。登录后可 `POST /api/auth/email/verify/resend` 重发，已验证返回 409，发送失败返回 503。
- 忘记密码对未知邮箱同样返回 202，不泄露账号是否存在；重置令牌 1 小时有效、一次性，重置成功后撤销该账号全部会话并断开 WebSocket。邮件中的验证/重置链接由 `LHS_PUBLIC_URL` 拼成，直接打开服务端 HTML 页面。
- 尚未实现 CORS 与 CSRF 防护（当前依赖 SameSite=Lax Cookie）；不要把内存/开发模式直接暴露到公网。

## HTTP API

除健康检查、认证接口和邮件链接页面外，以下接口都要求有效会话 Cookie。错误统一返回 `{ "error": { "code": "...", "message": "..." } }`；触发限流时额外带 `Retry-After`。

| 方法与路径 | 说明 |
|---|---|
| `GET /api/health` | `{ ok: true }` |
| `POST /api/auth/register` | 注册、设置 Cookie 并发送验证邮件；body `{ email, password, nickname }`；成功后返回 201 `{ user }` |
| `POST /api/auth/login` | 邮箱 + 密码登录并设置 Cookie；返回 `{ user }` |
| `POST /api/auth/logout` | 删除 session、清除 Cookie、断开该账号的 WebSocket；204 |
| `GET /api/auth/session` | 返回 `{ user }` 或 `{ user: null }` |
| `POST /api/auth/email/verify` | body `{ token }`；验证邮箱并返回 `{ user }`；令牌一次性、24 小时后过期 |
| `POST /api/auth/email/verify/resend` | 为当前登录账号重发验证邮件；202 `{ ok: true }`；已验证 409 `EMAIL_ALREADY_VERIFIED`，发送失败 503 |
| `POST /api/auth/password/forgot` | body `{ email }`；202 `{ ok: true }`，不区分邮箱是否已注册 |
| `POST /api/auth/password/reset` | body `{ token, password }`；重置成功后撤销该账号全部 session、清除 Cookie 并断开 WebSocket |
| `GET /api/auth/email/verify?token=` | 邮箱验证链接的 HTML 结果页（成功/失败）；令牌不合法时仍返回 HTML |
| `GET /api/auth/password/reset?token=` | 密码重置链接的 HTML 表单；页面脚本向 `POST /api/auth/password/reset` 提交新密码 |
| `GET /api/backgrounds/:filename` | 返回登录用户可用的背景解密字节；文件名需带 `.png`/`.jpg`；未配置 503 `BACKGROUNDS_UNAVAILABLE`，未知场景 404 `BACKGROUND_NOT_FOUND` |
| `GET /api/avatar-models` | 返回登录用户可用的 `{ models: AvatarModelSummary[] }`；需登录；`Cache-Control: no-store` |
| `GET /api/avatar-models/:modelId/files/*` | 返回本地自定义模型文件字节；需登录；拒绝目录穿越；模型不存在 404 `AVATAR_MODEL_NOT_FOUND`，文件不存在 404 `AVATAR_MODEL_FILE_NOT_FOUND`；响应带 `private, max-age=300` 与 `X-Content-Type-Options: nosniff` |
| `GET /api/lobby` | 返回当前账号的 `LobbyView`（客厅列表、卧室汇总、好友在线/房间、好友请求、当前房间） |
| `PATCH /api/me/nickname` | 修改昵称；body `{ nickname }`；返回 `{ user }`；24 小时内只能改一次 |
| `GET /api/voice/status` | 返回 `{ enabled }`，表示服务端是否配置了 LiveKit |
| `POST /api/voice/token` | 为当前所在房间签发 `{ url, token, roomId }`；未配置 503 `VOICE_UNAVAILABLE`，未进房 409 `NOT_IN_ROOM` |
| `PATCH /api/me/settings` | 修改 `invisible` / `allowFriendJoin`，至少一项；返回 `{ user }` |
| `POST /api/friends/request` | 按 8 位好友码发起请求；body `{ friendCode }`；201 `{ requestId }`；账号维度 20/小时限流 |
| `POST /api/friends/respond` | 处理收到的请求；body `{ requestId, accept }`；返回 `{ ok: true }` |
| `DELETE /api/friends/:friendId` | 删除好友；204 |
| `GET /api/blocks` | 返回 `{ blocked: UserPublic[] }` |
| `POST /api/blocks` | 屏蔽用户；body `{ userId }`；204 |
| `DELETE /api/blocks/:userId` | 解除屏蔽；204 |

校验约束：邮箱最长 254；昵称 2–24 个字符，每 24 小时最多修改一次；密码 8–128 位；好友码为 8 位字母数字（服务端不区分大小写）；聊天消息 trim 后 1–300 字。`SelfUser` 包含 `id`、`email`、`emailVerifiedAt`、`nickname`、`friendCode`、`settings`、`createdAt` 与 `nicknameChangedAt`；不要把密码哈希或会话 token 写入客户端日志。昵称无变化返回 400 `NICKNAME_UNCHANGED`，被占用返回 409 `NICKNAME_TAKEN`，冷却中返回 429 `NICKNAME_CHANGE_TOO_SOON`。

## 语音凭证

- 三项 `LIVEKIT_*` 全部配置后，`GET /api/voice/status` 返回 `{ enabled: true }`；否则 token 接口返回 503 `VOICE_UNAVAILABLE`。
- `POST /api/voice/token` 只给当前在房间的账号签发令牌：客户端收到 `{ url, token, roomId }`；LiveKit 的 `identity` 为账号 ID、`name` 为昵称、`room` 为服务端房间 ID（如 `living-01`），TTL 为 7200 秒（2 小时），权限包含 `roomJoin`、`canPublish`、`canSubscribe`。
- API Key / API Secret 只在服务端使用，不随令牌响应下发。媒体流由 LiveKit SFU 处理，不经过本服务端。
- 未进入房间时请求 token 返回 409 `NOT_IN_ROOM`。语音凭证不通过 `/ws` 下发，也没有单独的语音信令通道。

## 背景素材

- 原始背景不随仓库；`pnpm backgrounds:encrypt` 从 `../asset`（可用 `LHS_ASSET_DIR` 覆盖）读取当前 4 张客厅 + 5 张卧室图片，写成 `content/backgrounds/*.enc` 与 `manifest.json`（AES-256-GCM，场景 ID 作为 AAD）。脚本和服务端入口都会加载仓库根 `.env`。
- `LHS_ASSET_KEY` 是 32 字节密钥的标准 base64；服务端启动时读取 `LHS_BACKGROUND_DIR`（默认 `content/backgrounds`）的清单，并校验密钥指纹与密文存在性。密钥、原始图片都不入库；不要把密钥写入日志或响应。
- `GET /api/backgrounds/:filename` 走会话鉴权；文件名为 `<sceneId>.png` 或 `<sceneId>.jpg`，服务端校验清单后解密返回，响应带 `Cache-Control: private, max-age=3600`。无背景服务时返回 503，未知场景返回 404；缺少密钥或素材不可用时客户端回退渐变。
- 当前仓库包含 4 张客厅与 5 张卧室的密文，共 9 张，均已获授权。轮换密钥时，用 `--force` 重新运行加密脚本并提交全部密文。

## 自定义化身模型

- 服务端每次请求时扫描 `LHS_AVATAR_DIR`（默认仓库根 `content/avatars/custom/`）下的子目录；目录本身不存在时返回空列表，其他扫描错误返回 503 `AVATAR_MODELS_UNAVAILABLE`。
- 每个模型子目录根级必须有 `model3.json` 或 `*.model3.json`（同时存在时优先裸 `model3.json`），且文件的 `FileReferences` 必须是对象，否则忽略。显示名优先取 `Name`，没有则用子目录名。模型 ID 就是子目录名；隐藏目录、含斜杠/空字节或超过 128 字符的目录名会被忽略。
- `GET /api/avatar-models` 只对已登录用户可用且返回 `Cache-Control: no-store`；`GET /api/avatar-models/:modelId/files/*` 同样要求登录，读取时用 `realpath` 约束在模型目录内，只返回普通文件；JSON/图片/音频/moc3 返回对应 MIME，并带 `private, max-age=300` 与 `X-Content-Type-Options: nosniff`。
- 自定义模型只供本地设置页选择，**不上传、不写入数据库、不通过 WebSocket 广播**；选择保存在浏览器 localStorage，只改变本机本地化身，远端玩家看到默认模型。模型授权由使用者自行确认；模型文件不入库。
- 目录格式与本地选择限制见 [content/avatars/custom/README.md](../../content/avatars/custom/README.md)。服务端测试 `apps/server/test/avatar-models.test.ts` 覆盖默认目录、列表、鉴权、路径穿越和文件 MIME。

## WebSocket

端点 `GET /ws`。握手必须携带有效的 `lhs_session` Cookie；未登录会在升级前收到 HTTP 401。帧必须是 **MessagePack 二进制**，不是 JSON。每条消息都含 `v: 0` 和事件名 `t`；格式不合法时服务端发送 `error` 事件。

客户端事件：

| 事件 | 参数 | 说明 |
|---|---|---|
| `lobby.join` | `option: 'living-auto'` | 客厅自动匹配：进入人数最多且未满的客厅，并列取编号小者 |
| `lobby.join` | `option: 'living-specific', roomId` | 进入指定编号客厅；只接受客厅 ID |
| `lobby.join` | `option: 'bedroom-empty'` | 自动进入编号最小的空卧室 |
| `lobby.join` | `option: 'bedroom-friend', friendId` | 进入好友当前所在卧室；需好友关系、好友在线/可见、允许加入且房间未满 |
| `room.leave` | 无 | 离开当前房间 |
| `chat.send` | `text` | 在当前房间发送文字消息；未加入房间时失败；有基础频率限制（2 秒内最多 10 条） |
| `stage.update` | `x`、`y`、`facing`、`moving`、`expressionId` | 20Hz 舞台姿态；坐标必须在 x 0.14–0.8、y 0.68–0.92，`facing` 为 1/-1，`expressionId` 长度最多 32；每秒最多 45 次 |
| `stage.action` | `motionId` | 在房间内广播动作；`motionId` 长度最多 32；每 2 秒最多 10 次；服务端不校验动作 ID 是否存在于客户端素材 |

服务端事件：

| 事件 | 主要字段 | 说明 |
|---|---|---|
| `lobby.snapshot` | `LobbyView` 全部字段 | 大厅/好友关系/好友请求变化时向在线客户端发送 |
| `room.joined` | `room`、`members` | 加入成功；同时把成员变化广播给房间内其他连接 |
| `room.members` | `roomId`、`members` | 房间成员变化 |
| `room.left` | `roomId` | 离开房间或连接断开 |
| `room.scene` | `roomId`、`sceneKey` | 服务器时间进入新光周期时发送给房内成员；同一周期内的背景变体由服务端按房间编号计算 |
| `room.state` | `roomId`、`actors`（`id`、`x`、`y`、`facing`、`moving`、`expressionId`） | 进入房间后立即发送一次，之后每 50ms 广播房间内全部演员状态；客户端忽略自己的演员条目 |
| `stage.action` | `roomId`、`userId`、`motionId` | 房间动作广播（包含发送者）；客户端只对 Live2D 远端角色和已知动作 ID 应用 |
| `chat.message` | `message`（含 `id`、`roomId`、`userId`、`nickname`、`text`、`sentAt`） | 房间文字消息 |
| `error` | `code`、`message` | 操作失败；不关闭连接（鉴权失败除外） |

连接语义：

- 同一账号只保留一条 WebSocket；新连接会以 close code 4001（replaced）替换旧连接，旧连接先退出房间。
- 登出会以 close code 4002 断开连接。
- 连接断开即退出当前房间；重连后需要重新执行 `lobby.join`，不恢复上一连接的位置/表情。进入房间后会立即收到一次 `room.state`，之后每 50ms 广播当前房间的演员状态；客户端以 20Hz 发送 `stage.update`，动作通过 `stage.action` 广播。没有断线座位宽限期、`seq`、速度校验、重连快照恢复或语音信令；语音凭证改由 HTTP `POST /api/voice/token` 签发，LiveKit 媒体连接不经过本服务端 WebSocket。
- 已在房间内再次 `lobby.join` 会返回 `ALREADY_IN_ROOM`；换房请先 `room.leave`。
- 服务器约每 30 秒检查一次场景周期（进入 day / night / midnight）；周期变化时向房内成员发送 `room.scene`，并向在线客户端刷新 `lobby.snapshot`。加入房间时 `room.joined.room.sceneKey` 始终是当前时刻的场景。

## 房间与服务

- 默认 **3 个客厅（每间 12 人）+ 12 个卧室（每间 6 人）**；可通过环境变量调大至 50 / 200，但不能超过上限。房间 ID 为 `living-01`、`living-02`… / `bedroom-001`、`bedroom-002`…；显示名称为“客厅 1”“卧室 1”等。
- 客厅自动匹配按“人数最多且未满、并列取编号小者”；指定客厅需要编号存在且未满。卧室自动只进入空房；已有人卧室只能由好友通过好友当前卧室入口进入。没有空卧室时只能选择好友当前所在卧室或改去客厅。
- 背景按服务器时钟分为三个光周期（`LHS_SCENE_TIMEZONE` 未设置时用服务器本地时区）：06:00–17:00 为 `day`，17:00–23:00 为 `night`，23:00–06:00 为 `midnight`。客厅在 day / night 使用 `livingroom-day` / `livingroom-night`，midnight 在 `livingroom-midnight` / `livingroom-midnight-light` 间按房间编号轮换；卧室在 day / night 使用 `modern-day` / `modern-dusk`，midnight 在 `modern-midnight` / `modern-midnight-lamp` / `modern-midnight-ceiling` 间按房间编号轮换。同一房间的所有成员收到同一个场景键。
- 一个账号一个房间；服务端在加入前完成容量、好友关系、好友隐私设置和房间类型检查。

## 测试与限制

```bash
pnpm --filter @lhs/server typecheck
pnpm --filter @lhs/server test
```

当前 44 项测试：认证 5 项、好友 3 项、房间 5 项、场景周期 3 项、阶段同步 2 项、昵称 2 项、语音 3 项、背景 4 项、化身模型 3 项、PostgreSQL 存储 4 项、限流器 2 项、账号安全 8 项。覆盖注册/登录/登出、Cookie 与 WS 鉴权、设置、好友申请/应答/删除/拉黑、隐身与允许加入、无空卧室路径、房间匹配与容量、聊天和错误码、服务器时间场景切换与 `room.scene` 广播、20Hz 舞台姿态/动作同步与边界校验、昵称修改冷却与冲突、语音状态/token/未配置/未进房错误、背景密钥校验与解密路由、自定义模型目录扫描/鉴权/路径穿越与文件 MIME、迁移与 PGlite 持久化、一次性验证/重置令牌、邮件链接 HTML 页面、注册/登录/好友码/好友请求限流以及生产配置校验。PostgreSQL 集成测试使用 PGlite，真实 PostgreSQL/Redis 部署冒烟、并发与压测尚未完成；Web 端接口接入、本地 LiveKit 双客户端语音、空间音频、20Hz 舞台同步与加密背景页面已通过手工浏览器回归验证。

尚未实现：CORS、CSRF 防护、背景密钥托管与轮换、真实 PostgreSQL/Redis 部署冒烟与多节点测试、LiveKit SFU 生产部署与压测、`seq`/速度校验/断线快照恢复、自定义化身模型上传/授权/跨端同步（当前只读服务端本地目录、只在本机显示）、举报/审核、社区服账号开关。Web 客户端已接入，根目录 [README](../../README.md) 记录了当前功能与边界。多人规则与后续设计见 [docs/MULTIPLAYER.md](../../docs/MULTIPLAYER.md)，当前接口契约以 [`packages/protocol`](../../packages/protocol/src/index.ts) 为准。部署脚本与模板见 [deploy/README.md](../../deploy/README.md)（Docker 全栈尚未实机验证）。
