# LiveHouseStage 服务端（首版）

基于 Fastify 5、`@fastify/cookie` 与 `@fastify/websocket` 的官服首版服务端：邮箱账号/session、昵称（24 小时限改）、好友与在线状态、客厅/卧室房间池与匹配、房间 WebSocket 加入/离开和文字聊天、LiveKit 语音凭证签发，以及 AES-256-GCM 加密背景的登录后解密下发。本版只用于开发与协议验证，**不是生产部署版本**。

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

服务端目录：`src/index.ts` 入口、`app.ts` 组装、`config.ts` 配置、`http.ts` HTTP 与 `/ws` 路径、`realtime.ts` WebSocket/大厅广播、`rooms.ts` 房间池、`store.ts` 内存存储、`auth.ts` 密码与会话、`voice.ts` LiveKit token 签发、`backgrounds.ts` 背景清单与解密、`errors.ts` 错误类型；共享类型和 zod schema 在 [`packages/protocol`](../../packages/protocol/src/index.ts)。

## 配置

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `LHS_HOST` | `0.0.0.0` | 监听地址 |
| `LHS_PORT`（回退 `PORT`） | `8787` | 监听端口 |
| `LHS_LIVING_ROOMS` | `3` | 客厅数量，1–50 |
| `LHS_BEDROOM_ROOMS` | `12` | 卧室数量，0–200 |
| `LHS_SECURE_COOKIE` | `NODE_ENV === 'production'` | 是否给会话 Cookie 加 `Secure` |
| `LHS_ASSET_KEY` | 未设置 | 背景解密密钥，32 字节的标准 base64；必须与已加密背景配套。未设置时背景接口返回 503，客户端回退渐变 |
| `LHS_BACKGROUND_DIR` | 仓库 `content/backgrounds` | 加密背景与 `manifest.json` 所在目录 |
| `LIVEKIT_URL` | 未设置 | LiveKit SFU 地址，必须以 `ws://` 或 `wss://` 开头 |
| `LIVEKIT_API_KEY` | 未设置 | LiveKit API Key |
| `LIVEKIT_API_SECRET` | 未设置 | LiveKit API Secret（只应保存在服务端） |

非法整数或布尔值会在启动时抛出错误。三项 `LIVEKIT_*` 必须同时配置或全部留空，只配置一部分会在启动时报错。服务端入口启动时会加载仓库根目录 `.env`（存在时；已有进程环境变量优先），可参考 [`.env.example`](../../.env.example)。`LIVEKIT_*` 和 `LHS_ASSET_KEY` 都可以放在该文件中，均不入库。

## 存储与会话

- 账号、密码哈希、session、好友、拉黑、设置、房间占用和聊天状态全部保存在**进程内存**中；重启服务即全部丢失。尚未接入 PostgreSQL 与 Redis。
- 密码使用 Argon2id（`@node-rs/argon2` 默认参数）。session token 为随机值，服务端只保存其 SHA-256；Cookie 名 `lhs_session`，HttpOnly、SameSite=Lax、30 天，生产环境默认加 `Secure`。
- 会话 Cookie 同时用于 HTTP 与 `/ws` 握手鉴权。尚未实现 CORS、CSRF 防护、邮箱验证、密码找回、登录/好友码限流；不要把本版直接暴露到公网。

## HTTP API

除健康检查与认证接口外，以下接口都要求有效会话 Cookie。错误统一返回 `{ "error": { "code": "...", "message": "..." } }`。

| 方法与路径 | 说明 |
|---|---|
| `GET /api/health` | `{ ok: true }` |
| `POST /api/auth/register` | 注册并设置 Cookie；body `{ email, password, nickname }`；成功后返回 201 `{ user }` |
| `POST /api/auth/login` | 邮箱 + 密码登录并设置 Cookie；返回 `{ user }` |
| `POST /api/auth/logout` | 删除 session、清除 Cookie、断开该账号的 WebSocket；204 |
| `GET /api/auth/session` | 返回 `{ user }` 或 `{ user: null }` |
| `GET /api/backgrounds/:filename` | 返回登录用户可用的背景解密字节；文件名需带 `.png`/`.jpg`；未配置 503 `BACKGROUNDS_UNAVAILABLE`，未知场景 404 `BACKGROUND_NOT_FOUND` |
| `GET /api/lobby` | 返回当前账号的 `LobbyView`（客厅列表、卧室汇总、好友在线/房间、好友请求、当前房间） |
| `PATCH /api/me/nickname` | 修改昵称；body `{ nickname }`；返回 `{ user }`；24 小时内只能改一次 |
| `GET /api/voice/status` | 返回 `{ enabled }`，表示服务端是否配置了 LiveKit |
| `POST /api/voice/token` | 为当前所在房间签发 `{ url, token, roomId }`；未配置 503 `VOICE_UNAVAILABLE`，未进房 409 `NOT_IN_ROOM` |
| `PATCH /api/me/settings` | 修改 `invisible` / `allowFriendJoin`，至少一项；返回 `{ user }` |
| `POST /api/friends/request` | 按 8 位好友码发起请求；body `{ friendCode }`；201 `{ requestId }` |
| `POST /api/friends/respond` | 处理收到的请求；body `{ requestId, accept }`；返回 `{ ok: true }` |
| `DELETE /api/friends/:friendId` | 删除好友；204 |
| `GET /api/blocks` | 返回 `{ blocked: UserPublic[] }` |
| `POST /api/blocks` | 屏蔽用户；body `{ userId }`；204 |
| `DELETE /api/blocks/:userId` | 解除屏蔽；204 |

校验约束：邮箱最长 254；昵称 2–24 个字符，每 24 小时最多修改一次；密码 8–128 位；好友码为 8 位字母数字（服务端不区分大小写）；聊天消息 trim 后 1–300 字。`SelfUser` 包含 `id`、`email`、`nickname`、`friendCode`、`settings`、`createdAt` 与 `nicknameChangedAt`；不要把密码哈希或会话 token 写入客户端日志。昵称无变化返回 400 `NICKNAME_UNCHANGED`，被占用返回 409 `NICKNAME_TAKEN`，冷却中返回 429 `NICKNAME_CHANGE_TOO_SOON`。

## 语音凭证

- 三项 `LIVEKIT_*` 全部配置后，`GET /api/voice/status` 返回 `{ enabled: true }`；否则 token 接口返回 503 `VOICE_UNAVAILABLE`。
- `POST /api/voice/token` 只给当前在房间的账号签发令牌：客户端收到 `{ url, token, roomId }`；LiveKit 的 `identity` 为账号 ID、`name` 为昵称、`room` 为服务端房间 ID（如 `living-01`），TTL 为 7200 秒（2 小时），权限包含 `roomJoin`、`canPublish`、`canSubscribe`。
- API Key / API Secret 只在服务端使用，不随令牌响应下发。媒体流由 LiveKit SFU 处理，不经过本服务端。
- 未进入房间时请求 token 返回 409 `NOT_IN_ROOM`。语音凭证不通过 `/ws` 下发，也没有单独的语音信令通道。

## 背景素材

- 原始背景不随仓库；`pnpm backgrounds:encrypt` 从 `../asset`（可用 `LHS_ASSET_DIR` 覆盖）读取当前 4 张客厅 + 5 张卧室图片，写成 `content/backgrounds/*.enc` 与 `manifest.json`（AES-256-GCM，场景 ID 作为 AAD）。脚本和服务端入口都会加载仓库根 `.env`。
- `LHS_ASSET_KEY` 是 32 字节密钥的标准 base64；服务端启动时读取 `LHS_BACKGROUND_DIR`（默认 `content/backgrounds`）的清单，并校验密钥指纹与密文存在性。密钥、原始图片都不入库；不要把密钥写入日志或响应。
- `GET /api/backgrounds/:filename` 走会话鉴权；文件名为 `<sceneId>.png` 或 `<sceneId>.jpg`，服务端校验清单后解密返回，响应带 `Cache-Control: private, max-age=3600`。无背景服务时返回 503，未知场景返回 404；缺少密钥或素材不可用时客户端回退渐变。
- 当前仓库包含 4 张客厅与 5 张卧室的密文；项目方确认另有 4 张卧室背景已获授权，待文件补齐后按同一流程加密入库。轮换密钥时，用 `--force` 重新运行加密脚本并提交全部密文。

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

服务端事件：

| 事件 | 主要字段 | 说明 |
|---|---|---|
| `lobby.snapshot` | `LobbyView` 全部字段 | 大厅/好友关系/好友请求变化时向在线客户端发送 |
| `room.joined` | `room`、`members` | 加入成功；同时把成员变化广播给房间内其他连接 |
| `room.members` | `roomId`、`members` | 房间成员变化 |
| `room.left` | `roomId` | 离开房间或连接断开 |
| `chat.message` | `message`（含 `id`、`roomId`、`userId`、`nickname`、`text`、`sentAt`） | 房间文字消息 |
| `error` | `code`、`message` | 操作失败；不关闭连接（鉴权失败除外） |

连接语义：

- 同一账号只保留一条 WebSocket；新连接会以 close code 4001（replaced）替换旧连接，旧连接先退出房间。
- 登出会以 close code 4002 断开连接。
- 连接断开即退出当前房间；重连后需要重新执行 `lobby.join`。没有断线座位宽限期、位置/表情 20 Hz 同步或语音信令；语音凭证改由 HTTP `POST /api/voice/token` 签发，LiveKit 媒体连接不经过本服务端 WebSocket。
- 已在房间内再次 `lobby.join` 会返回 `ALREADY_IN_ROOM`；换房请先 `room.leave`。

## 房间与服务

- 默认 **3 个客厅（每间 12 人）+ 12 个卧室（每间 6 人）**；可通过环境变量调大至 50 / 200，但不能超过上限。房间 ID 为 `living-01`、`living-02`… / `bedroom-001`、`bedroom-002`…；显示名称为“客厅 1”“卧室 1”等。
- 客厅自动匹配按“人数最多且未满、并列取编号小者”；指定客厅需要编号存在且未满。卧室自动只进入空房；已有人卧室只能由好友通过好友当前卧室入口进入。没有空卧室时只能选择好友当前所在卧室或改去客厅。
- 客厅场景键按 `LIVING_SCENE_KEYS` 循环分配（`livingroom-day` / `livingroom-night` / `livingroom-midnight-light` / `livingroom-midnight`），卧室按 `BEDROOM_SCENE_KEYS` 循环（`modern-day` / `modern-dusk` / `modern-midnight` / `modern-midnight-lamp` / `modern-midnight-ceiling`）。
- 一个账号一个房间；服务端在加入前完成容量、好友关系、好友隐私设置和房间类型检查。

## 测试与限制

```bash
pnpm --filter @lhs/server typecheck
pnpm --filter @lhs/server test
```

当前 22 项测试：认证 5 项、好友 3 项、房间 5 项、昵称 2 项、语音 3 项、背景 4 项，覆盖注册/登录/登出、Cookie 与 WS 鉴权、设置、好友申请/应答/删除/拉黑、隐身与允许加入、无空卧室路径、房间匹配与容量、聊天和错误码、昵称修改冷却与冲突、语音状态/token/未配置/未进房错误，以及背景密钥校验、密钥不匹配、登录后解密路由和未配置背景服务。并发/压测、持久化与多节点测试尚未完成；Web 端接口接入、本地 LiveKit 双客户端语音与加密背景页面已通过手工浏览器回归验证。

尚未实现：PostgreSQL/Redis 持久化、邮箱验证与密码找回、HTTP 限流与 CSRF、CORS、背景密钥托管与轮换、LiveKit SFU 生产部署与压测、20 Hz 房间状态同步、举报/审核、社区服账号开关。Web 客户端已接入，根目录 [README](../../README.md) 记录了当前功能与边界。多人规则与后续设计见 [docs/MULTIPLAYER.md](../../docs/MULTIPLAYER.md)，当前接口契约以 [`packages/protocol`](../../packages/protocol/src/index.ts) 为准。
