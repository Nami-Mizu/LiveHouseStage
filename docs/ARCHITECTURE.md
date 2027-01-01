# 架构设计（草案）

版本：v0.10（2027-01-01；补充桌面端内置官服地址与服务器切换入口、PostgreSQL/Redis、邮箱验证与密码找回、限流、20 Hz 舞台同步、空间音频、服务器时间场景切换、自定义化身模型读取与 44 项测试的实现状态）
适用范围：P2 MVP；所有结论需经 P1 spike 验证后更新。

## 1. 系统总览

```text
┌────────────────────────── 客户端（Web / Electron 套壳） ──────────────────────────┐
│ React UI：大厅 / 设置 / 聊天面板 / 编辑器                                          │
│ PixiJS：分层背景、视差、道具、深度排序、文字气泡                                    │
│ Live2D Cubism（原型：Pixi 原生渲染；压测后评估离屏合成）   本地面捕 → 参数向量       │
│ Web Audio 空间音频   livekit-client（语音）   WebSocket（状态 / 文字 / 信令）       │
└──────────────────────────────┬───────────────────────────────┬────────────────────┘
            HTTPS / WSS（鉴权、状态、文字、LiveKit token）      WebRTC（语音媒体）
                               ▼                               ▼
        ┌─────────────── 中转服务（Node，不渲染） ───────────────┐   ┌──── LiveKit SFU ────┐
        │ Fastify HTTP API  |  WebSocket 房间网关                │   │ 只转发语音媒体       │
        │ 实例管理 / 校验 / 聊天 / LiveKit token                 │──▶│ 内置 TURN            │
        │ PostgreSQL   Redis   资源存储（初期本地 / 后续对象存储）   │   └─────────────────────┘
        └────────────────────────────────────────────────────────┘
```

职责边界：

- **客户端**：全部渲染、输入、面捕、空间音频计算、插值。
- **中转服务**：账号与元数据 API、房间生命周期、状态校验与转发、文字聊天、举报/屏蔽、签发 LiveKit token。
- **LiveKit**：只转发语音媒体，不参与渲染与游戏逻辑。

## 2. 客户端

### 2.1 层次

- **UI 层（React）**：登录/注册、大厅与好友、房间 Dock、个人中心（含语音、通知、化身模型与署名）、快捷操作页；后续的编辑器与举报入口。
- **场景层（PixiJS）**：背景图层、视差、道具、座位、可交互物、深度排序、角色合成、文字气泡。
- **化身层**：`packages/avatar-runtime` 接口 + Live2D 实现；负责参数（表情、眨眼、口型、头部朝向）、物理、动作。
- **网络层**：WebSocket（msgpack + zod）、HTTP API、LiveKit 客户端。
- **本地计算**：面捕、语音口型、输入采样、插值。
- **桌面壳（Electron）**：打包版默认加载内置官服 `https://livehousestage.top`，开发版默认 `http://127.0.0.1:5173`；`LHS_DESKTOP_WEB_URL` 可固定覆盖。登录页与设置页的「切换服务器」按钮通过窄 preload bridge 请求打开受信任的本地选择器，用户选择保存在 Electron userData；远端 Web 页面无法直接指定或导航到任意 URL。

### 2.2 舞台坐标与渲染

- 世界坐标：`x` 横向；`y` 为地面基线与深度键（脚底位置）；`scale` 用于前后景大小；相机负责平移/缩放。
- 深度规则：默认 draw order = `y`；前景遮挡图层可强制绘制在角色之上。角色、道具、气泡按同一规则排序。
- 相机（stage 模式）：只平移/缩放，不旋转；角色始终面向镜头，左右移动用镜像；不要求背面美术。
- 视差：背景层按视差系数随相机移动；前景图层覆盖在角色上形成遮挡。
- 角色锚点：脚底锚定 `(x, y)`；气泡锚定头顶偏移点；座位用 `motion` 切换坐下动画并调整偏移。
- 特效与光照：先用叠加层/色调，后续可加 2D 法线与简单光照增强 2.5D 质感。

Live2D 合成流程：

- **当前原型（2026-12-31 更新）**：前端用 `untitled-pixi-live2d-engine` 1.5.3 把 `Live2DModel` 直接作为 PixiJS 8 显示对象加入舞台容器，官方 Cubism Core 5.1 提供运行时；模型根节点暂按脚底锚点与 y 深度缩放，表情通过 `model.expression(id)` 切换，动作通过 `Motions` 组按配置触发（当前默认化身「若叶温水」支持挥手，无 Idle 待机动作）。选择原因与风险见 [TECH_STACK.md](TECH_STACK.md) D1。
- **待评估方案（离屏合成）**：每个化身拥有 `CubismModel` 与渲染器，在独立 WebGL 上下文/离屏帧缓冲中绘制，结果作为纹理更新到 Pixi Sprite；优点是可把渲染与场景解耦、便于前景遮挡。更新顺序为：参数（面捕/表情/口型/自动呼吸与眨眼）→ 物理 → 变形 → 渲染纹理 → Pixi 合成。
- **尚未完成**：面捕与口型参数、自动呼吸/眨眼回归、分层前景遮挡、不可见暂停与远处降频；12 个化身（客厅上限，性能验收可按 16 人留余量）同屏性能或前景遮挡需求确认后，再决定保留原生管线还是切回离屏方案。

### 2.3 面捕与降级

- 摄像头 → MediaPipe Face Landmarker（WASM，运行在 Web Worker 或主线程）→ blendshape → 映射到 Live2D 参数（头部角度、眼开合、嘴型、眉、微笑等）→ 平滑后以 10–15Hz 发给服务端。
- **隐私**：原始视频帧和关键点不上传、不落盘；仅发送归一化参数；默认关闭，需明确授权。
- 无摄像头降级：自动眨眼/呼吸/微动 + 鼠标视线 + 语音驱动口型；也可手动触发表情与动作。
- 同屏 12 人时（性能验收可按 16 人留余量），面捕与渲染的 CPU/GPU 占用纳入 S1/S5 验证。

### 2.4 文字气泡渲染

- 气泡挂在化身头顶，使用 9-slice 主题包绘制；文本自适应宽度、换行、最大行数、超出省略。
- 主题字段：贴图、九宫格边距、内边距、文字颜色、字体、最大宽度、尾部、出现/消失动画与存活时长。
- 气泡不进聊天记录；房间聊天由 UI 面板展示。

## 3. 中转服务

### 3.1 模块

- **api**：注册/登录/登出与 session、用户资料、好友/拉黑与隐私设置、化身与世界元数据、房间目录与大厅匹配、气泡主题、举报/屏蔽、LiveKit token、上传签名、资源包签发（`copyId` 与签名 manifest）。
- **gateway**：WebSocket 握手鉴权、加入/离开房间、20Hz tick、消息校验、广播、限流、重连恢复。
- **instances / rooms**：官方房间池（客厅 12 人 / 卧室 6 人，配置上限 50 / 200）、按需创建、匹配与生命周期；初期进程内管理，后续用 Redis 注册表做跨节点分配。
- **media**：LiveKit 房间命名、token 签发、语音区映射。
- **storage**：PostgreSQL 元数据；Redis presence/限流；资源包经对象存储 + CDN + 短时签名 URL 分发（初期可本地磁盘/Nginx）；资源传输不经 SFU/LiveKit；模型副本签发与日志见 [WATERMARKING.md](WATERMARKING.md)。
- **moderation**：文本过滤、举报队列、屏蔽/禁言、下架。

### 3.2 数据模型（当前以 `apps/server/migrations` 的 SQL 为准）

- `users`：账号、邮箱、密码哈希、昵称、好友码、角色、状态、`email_verified_at`、`nickname_changed_at`。
- `sessions`：会话与过期时间。
- `auth_tokens`：邮箱验证 / 密码重置的一次性令牌（只存哈希、用途与过期时间）；当前迁移见 `apps/server/migrations/002_account_security.sql`。
- `avatars`：拥有者、模型包哈希、名称、状态（审核中/正常/下架）。
- `avatar_copies` / `avatar_issuance_logs`：模型副本 `copyId`、用户/包/版本/房间、签名、水印层级与签发/下载事件（见 [WATERMARKING.md](WATERMARKING.md)）。
- `worlds` / `bubble_themes`：拥有者、包哈希、可见性、版本、许可证字段。
- `rooms`：官方房间池配置（类型、编号、场景键、容量、启用数量与上限）；`instances` 为运行时实例，按需创建，可放 Redis/内存。
- `friend_requests` / `friendships` / `user_settings`：好友请求、好友关系、隐身/可见性和允许好友加入等设置。
- `chat_messages`：房间聊天记录（保留策略可配置）。
- `reports` / `blocks`：举报、屏蔽、封禁。

### 3.3 大厅、账号与好友（方向已确认，首版已实现内存版）

- 官服默认使用本地账号，账号和好友只在该官服逻辑服务器内生效；社区服可启用同一套模块，也可关闭，不共享官服账号或好友关系。
- 官服房间分客厅（12 人）与卧室（6 人），配置上限为客厅 50 / 卧室 200，可调小；首发 3 客厅 / 12 卧室已确认。客厅自动匹配人数最多的未满房间，也可指定编号；卧室只自动匹配空房，已占用卧室只能通过好友当前所在卧室进入；无空卧室时只能找好友卧室或去客厅。匹配与权限由服务端校验。
- 目标形态使用邮箱 + 密码（Argon2id）、服务端会话、好友码、Redis presence 与 WebSocket 推送；房间内聊天、屏蔽与举报沿用现有模块。完整规则、接口与容量假设见 [MULTIPLAYER.md](MULTIPLAYER.md)。首版已落地的范围见 3.4：账号/会话、好友与一次性令牌持久化在 PostgreSQL（本地可回退内存），presence、房间占用与聊天仍为进程内状态；Redis 当前用于限流。
- 官方房间背景以 AES-256-GCM 密文随仓库分发，官服在登录后按场景键解密下发；社区服需自备密钥或自己的背景包，房间不接收背景上传。

### 3.4 首版服务端实现（2026-12-31，PostgreSQL/Redis 可配置）

- 代码位于 `apps/server/`，共享协议类型与 zod schema 位于 `packages/protocol/`；使用 Fastify 5、`@fastify/cookie`、`@fastify/websocket`、MessagePack、Argon2id、zod、`pg`、`ioredis` 与 `nodemailer`。运行和接口说明见 [apps/server/README.md](../apps/server/README.md)。
- 账号安全：异步 `Store` 接口，未配置数据库时本地回退 `MemoryStore`，配置后使用 `PostgresStore` 并在启动时自动执行 SQL 迁移；邮箱验证（24 小时一次性令牌，注册即发送邮件，登录不强制验证）、密码找回（1 小时一次性令牌，成功后撤销全部会话）、重发验证；`GET /api/auth/email/verify` 与 `GET /api/auth/password/reset` 返回服务端 HTML 页面。固定窗口限流在配置 `REDIS_URL` 时使用 Redis（`ioredis`），否则使用内存；生产环境强制要求 `DATABASE_URL`、`REDIS_URL`、`LHS_PUBLIC_URL`、`LHS_SMTP_URL`。
- HTTP：`/api/health`、注册/登录/登出/当前会话、邮箱验证/重发、密码忘记/重置、`/api/backgrounds/:filename`（登录后解密背景）、`/api/avatar-models` 与 `/api/avatar-models/:modelId/files/*`（登录后读取本地自定义模型列表与文件）、`/api/lobby`、昵称修改（24 小时冷却）、设置修改、好友请求/应答/删除、拉黑列表与操作、语音状态查询与 LiveKit token 签发。错误统一为 `{ error: { code, message } }`；限流返回 429 并带 `Retry-After`。
- WebSocket `/ws`：通过会话 Cookie 在升级前鉴权；客户端发 `lobby.join`（客厅自动/指定编号、卧室空房/好友卧室）、`room.leave`、`chat.send`、`stage.update`、`stage.action`；服务端发 `lobby.snapshot`、`room.joined`、`room.members`、`room.left`、`room.scene`、`room.state`（20Hz 演员快照）、`stage.action`、`chat.message`、`error`。同一账号只保留一条连接；聊天上限 300 字、每 2 秒最多 10 条；舞台更新每秒最多 45 次、动作每 2 秒最多 10 次。
- 房间池：默认 3 个客厅（12 人）+ 12 个卧室（6 人），上限 50 / 200；房间 ID 为 `living-01`、`bedroom-001` 等。场景键按服务器时间（默认服务器本地时区，可用 `LHS_SCENE_TIMEZONE` 指定 IANA 时区）分为 06:00–17:00 day、17:00–23:00 night、23:00–06:00 midnight；客厅午夜在 `livingroom-midnight` / `livingroom-midnight-light` 间按房间编号轮换，卧室午夜在 `modern-midnight` / `modern-midnight-lamp` / `modern-midnight-ceiling` 间轮换；周期变化时向房内发送 `room.scene` 并刷新大厅。好友卧室必须校验好友关系、可见性、允许加入和容量。
- 自定义化身模型：服务端按请求扫描 `LHS_AVATAR_DIR`（默认 `content/avatars/custom/`）中的模型子目录；每个子目录根级需有 `model3.json` 或 `*.model3.json`，列表与文件接口都要求登录，读取路径用 `realpath` 约束在模型目录内。模型文件不入库；Web 设置页保留内置默认模型并列出可一键切换的自定义模型，选择存 localStorage，只改变本机本地化身，不上传、不写入数据库、不改 WebSocket 协议，其他玩家仍看到默认模型。
- 配置：`LHS_HOST`、`LHS_PORT` / `PORT`、`LHS_LIVING_ROOMS`、`LHS_BEDROOM_ROOMS`、`LHS_SCENE_TIMEZONE`、`LHS_SECURE_COOKIE`、`LHS_TRUST_PROXY`、`DATABASE_URL`、`REDIS_URL`、`LHS_PUBLIC_URL`、`LHS_SMTP_URL`、`LHS_EMAIL_FROM`、`LIVEKIT_URL`、`LIVEKIT_API_KEY`、`LIVEKIT_API_SECRET`（三项必须同时设置，URL 必须是 `ws://` 或 `wss://`）、`LHS_ASSET_KEY`、`LHS_BACKGROUND_DIR`、`LHS_AVATAR_DIR`；服务端入口会加载仓库根 `.env`，生产环境强制要求 `DATABASE_URL`、`REDIS_URL`、`LHS_PUBLIC_URL`、`LHS_SMTP_URL`。账号/会话、好友、设置与一次性令牌持久化在 PostgreSQL（开发可回退内存）；在线状态、房间占用、聊天与舞台同步状态仍为进程内，重启会丢失。20 Hz 舞台位置/动作/表情同步与空间音频已实现并通过双客户端本地回归；CORS/CSRF、真实 PostgreSQL/Redis 多节点验证与 LiveKit SFU 生产部署尚未完成；生产部署脚本/模板与 Electron 套壳已提供（桌面壳已加载 Web 客户端验证；部署与打包尚未实机验证）。Web 客户端已接入，本地 SFU 双客户端语音与舞台同步回归已通过。
- 自动化测试：Node test runner + tsx，当前 44 项（认证 5、好友 3、房间/WS 5、场景周期 3、阶段同步 2、昵称 2、语音 3、背景 4、化身模型 3、PostgreSQL 4、限流器 2、账号安全 8），通过 `pnpm test` 运行；PostgreSQL 集成测试使用 PGlite，Web 端已另做人工浏览器回归。

## 4. 实时协议

> 首版房间/舞台协议已实现（协议版本 0）；事件与限流细节见 [apps/server/README.md](../apps/server/README.md)。当前没有 `seq`、速度校验、断线快照恢复或 LiveKit 事件（语音信令走 LiveKit，凭证由 HTTP 签发）。

消息信封：`{ "v": 0, "t": "事件名", ... }`；WebSocket 二进制用 msgpack，zod 校验。

```text
客户端 → 服务端
  lobby.join      { option }                         账号/大厅加入（见 3.4）
  room.leave
  chat.send       { text }
  stage.update    { x, y, facing, moving, expressionId }  20Hz 舞台姿态
  stage.action    { motionId }

服务端 → 客户端
  room.state      { roomId, actors: [{ id, x, y, facing, moving, expressionId }] }  20Hz
  stage.action    { roomId, userId, motionId }
  room.scene      { roomId, sceneKey }                 server-time light period changed
  lobby.snapshot / room.joined / room.members / room.left / chat.message / error
```

- 服务端校验：阶段坐标必须落在舞台可行走范围（x 0.14–0.8，y 0.68–0.92）；`facing` 为 ±1；`expressionId`/`motionId` 长度上限 32；`stage.update` 每秒最多 45 次、`stage.action` 每 2 秒最多 10 次；不做移动速度校验。
- 客户端以 20Hz 发送本地姿态；服务端按 20Hz 向房间广播 `room.state` 全量演员快照，远端角色位置用约 90ms 缓动，动作通过 `stage.action` 单独广播。
- 房间内同步状态只在进程内保存，断线/离开后移除；重连需要重新 `lobby.join`，没有 `seq`、快照恢复与座位宽限期。
- 后续目标包括 `seq`、客户端 100–150ms 插值与 250ms 最大外推、移动速度校验、状态压缩/远处降频与断线快照恢复。
- 语音位置复用同一份快照；音频本身走 LiveKit。
- 大厅、账号与好友相关事件（登录、好友请求、presence、匹配、指定房间/好友卧室）不在房间内广播，只通过 HTTP API 和个人 WebSocket 频道发送；详见 [MULTIPLAYER.md](MULTIPLAYER.md)。`room.join` 只接受服务端已校验的房间与 token。

## 5. 语音

- 每个房间实例对应一个 LiveKit 房间；官方客厅/卧室实例也使用独立 LiveKit 房间，命名在实现时确定。
- 服务端签发短期 token（身份、房间、权限）；客户端连 LiveKit 发布/订阅音频。
- 空间音频在客户端计算：根据自己与说话者的舞台位置计算距离衰减和左右声像；可设置音量下限与静音。
- **首版实现（2026-12-31）**：自动开麦、静音、成员音量与基于舞台位置的距离衰减/左右声像已接入，并通过本地 SFU 双客户端回归；PTT、按用户屏蔽、设备切换与环境处理仍待实现。
- 默认 PTT；支持独立静音、屏蔽某用户语音、设备选择、回声/噪声处理开关。
- 私密语音区：MVP 通过语音区/过滤实现；后续可映射到 LiveKit 子房间。
- 音频提示音（进出房、气泡）可关闭。

## 6. 文字聊天与气泡

- 频道：房间聊天（记录到数据库）、近距离气泡（广播给附近用户，临时显示）、系统消息、私信（P3）。
- 流程：客户端发送 → 服务端校验/限流/过滤 → 广播 → 房间聊天的文本落库；气泡事件不落库。
- 长度限制：单条消息 200 字符左右；频率限制（例如 2 条/秒）；超出截断或拒绝。
- 气泡主题：
  - 内置主题 + 自定义主题包（JSON + 图片 + 可选字体）。
  - 字体仅允许 OFL / Apache 2.0 / 自制等可再分发字体；主题包必须携带许可证信息。
  - 优先级（待确认）：房间默认主题 vs 用户主题 vs 发送者主题。
- 审核与安全：敏感词过滤、举报/屏蔽/禁言、下架；管理员可查看举报上下文。
- 记录策略：房间聊天保留期可配置；提供删除/导出入口；隐私政策说明。

## 7. 世界格式与气泡主题包（v0 草案）

### 7.1 世界包

```text
world.zip
  world.json
  layers/*.png
  props/*.png
  audio/*.ogg
  bubbles/<theme>/*        （可选，随世界附带的气泡主题）
```

`world.json` 示例（stage 模式；这里是后续世界包的示意，不代表当前官服按场景键下发的客厅/卧室）：

```json
{
  "format": "lhs-world",
  "formatVersion": 0,
  "id": "official-livingroom",
  "name": "官方客厅",
  "license": "CC-BY-NC-SA-4.0",
  "camera": {
    "mode": "stage",
    "center": [0, 0],
    "zoom": 1.0,
    "bounds": [[-16, -9], [16, 9]]
  },
  "layers": [
    { "id": "bg", "texture": "layers/bg.png", "z": -100, "parallax": 0.2 },
    { "id": "curtain", "texture": "layers/curtain.png", "z": 100, "parallax": 1.2, "overlay": true }
  ],
  "ground": {
    "walkable": [{ "x": [-8, 8], "y": [2, 5] }],
    "spawns": [{ "x": 0, "y": 4, "facing": 1 }]
  },
  "props": [
    { "id": "sofa", "texture": "props/sofa.png", "x": -4, "y": 4, "z": 4, "anchor": [0.5, 1] }
  ],
  "seats": [
    { "id": "seat-1", "x": -4, "y": 4, "motion": "sit", "offset": [0, -0.2] }
  ],
  "bubbleTheme": "default",
  "audioZones": []
}
```

- 每个世界/主题在清单中声明 `license` 字段；资源哈希用于完整性校验。
- 包校验：zod schema、zip 路径穿越、文件大小、图片解码、哈希一致性。
- **HD-2D 模式（P3 评估）**：`camera.mode = "hd2d"`，正交相机 + 3D blockout（glTF）+ 2D 立牌角色；不旋转镜头，配合 2D 美术；不阻塞 stage 模式。

### 7.2 气泡主题包

```json
{
  "format": "lhs-bubble-theme",
  "formatVersion": 0,
  "id": "sakura",
  "name": "Sakura",
  "license": "CC-BY-NC-SA-4.0",
  "texture": "bubble.png",
  "nineSlice": { "left": 24, "right": 24, "top": 24, "bottom": 24 },
  "padding": { "x": 16, "y": 10 },
  "tail": { "texture": "tail.png", "anchor": [0.5, 1] },
  "text": {
    "color": "#3b2a33",
    "font": "fonts/NotoSansSC-Regular.woff2",
    "fontSize": 16,
    "maxWidth": 320,
    "maxLines": 3
  },
  "animation": { "inMs": 120, "outMs": 300, "lifetimeMs": 8000 }
}
```

## 8. 安全与隐私

- 密码用 argon2；会话用 httpOnly + Secure + SameSite Cookie；接口固定窗口限流（Redis 或内存）；邮箱验证/密码重置一次性令牌；CSRF 防护尚未实现。
- 所有输入边界用 zod；上传做类型/大小/路径/图片解码校验，图片重编码并去 EXIF。
- UGC 脚本（后续）运行在沙盒（受限 JS/WASM），禁止文件系统与网络访问。
- 面捕全程本地；明确权限提示与一键关闭；隐私政策说明聊天记录与语音处理。
- Electron 壳（已实现于 `apps/desktop`）：最小权限、禁用 Node 集成、`contextIsolation`/`sandbox`、限制导航源与外部链接；远端 Web 只获得一个仅能请求打开受信任服务器选择器的窄 preload bridge，主进程校验主窗口调用，选择器自身也校验 IPC 发送者。
- 举报/屏蔽/禁言/下架流程；保留管理员审计日志。

### 8.1 模型副本、签发与水印（方向已定，未实现）

- 模型包按不可变版本存储，清单记录哈希、许可证和可见性；客户端不能自行访问他人的私有包。
- 向用户签发随机 `copyId` 并保存签发/下载日志；副本附签名 manifest，签名私钥只在服务端，模型里不写入明文账号或邮箱。
- 第一版只做“manifest 标识 + 权限 + 日志”；对受限/高价值模型再启用每用户不可见纹理水印与检测，保留原作者水印，暂不改 `.moc3` 几何/动画。详见 [WATERMARKING.md](WATERMARKING.md)。
- 资源包通过对象存储 + CDN + 短时签名 URL 分发，不经过 SFU/LiveKit；用户协议、创作者协议、隐私政策和多人风险告知草案见 [legal/](legal/README.md)。
- 客户端必须拿到可渲染数据，因此水印和权限只能提高门槛，不能保证绝对防提取；水印命中只能作为调查线索，不能作为唯一处罚依据。

## 9. 部署拓扑与扩展

MVP 单机：Nginx → Web 静态 + API 反代；`server` 单容器；PostgreSQL、Redis、LiveKit 同机；用户资产初期存本地磁盘，对外公测前迁移到对象存储 + CDN + 短时签名 URL。

### 9.1 一键自托管初始化

为方便官服与社区服开服，`deploy/bootstrap.sh`（脚本与 Compose 模板已提供）承担首次部署编排；下列为目标流程，管理员创建、GHCR 发布流水线与全新主机实测尚未实现：

1. 预检系统、资源、端口与域名/DNS。
2. 缺少时安装 Docker Engine + Compose 插件。
3. 生成 `.env` 与随机密钥（背景密钥 `LHS_ASSET_KEY` 必须复用现有加密密钥，不随机生成），渲染 Nginx / LiveKit 配置，权限设为 `600`。
4. 公网模式签发 Let's Encrypt 证书；本地模式使用自签证书（localhost 可仅 HTTP）。
5. 从 GHCR 拉取固定版本镜像，启动 Compose，等待健康检查，执行数据库迁移。
6. 创建管理员、输出访问信息与端口清单。

脚本要求幂等（不覆盖已有密钥与数据）、支持 `--dry-run`/非交互模式、先备份再升级、失败可回滚镜像。详细流程见 [DEPLOYMENT.md](DEPLOYMENT.md) 与 [deploy/README.md](../deploy/README.md)。GHCR CI 流水线尚未接入；当前可本地构建或按部署配置准备镜像，自托管者无需在宿主机安装 Node/pnpm。

扩展路径：

1. 网关多进程/多节点，房间实例按节点分配，Redis 维护注册表。
2. 数据库独立实例；对象存储/CDN 扩容与区域化。
3. LiveKit 多节点/SFU 区域化。
4. 运营监控：在线人数、房间数、CPU/内存、错误率、语音质量。

## 10. 当前非目标

- 服务端渲染或服务端运行完整物理。
- macOS 桌面端打包（Web 仍可访问）。
- VR 支持与自由旋转 3D 镜头。
- UGC 中的任意原生代码执行。
- 跨服账号与跨服好友（官服账号和好友关系只在单个逻辑服务器内生效）。
