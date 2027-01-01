# 技术栈与开发环境

状态：已定（2027-01-01 更新：Web 客户端接入、桌面端内置官服 `https://livehousestage.top` 与切换服务器、昵称限改、LiveKit 语音、20 Hz 舞台同步、空间音频、服务器时间场景切换、自定义化身模型读取、一键本地启动、加密背景、PostgreSQL/Redis、账号安全与 44 项测试）
开发机：Windows；官服：公网 Ubuntu 24.04 LTS；桌面端：Windows / Linux，macOS 暂不做。
本机已具备：Node.js v26.13.0、pnpm 12.23.0、Git 2.56.1。

## 1. 总原则

1. **一套 TypeScript 贯穿全栈**：协议、世界格式、客户端、服务端共享类型。
2. **Web 优先，Electron 只是壳**：玩法、渲染、语音客户端全部在 Web 层实现。
3. **服务端不渲染**：只做鉴权、权威校验、状态/聊天转发、媒体信令；语音媒体交给 LiveKit SFU。
4. **MVP 单机 Docker Compose 起步**，后续再水平扩展。
5. **化身运行时接口化**：先 Live2D，未来可接 Inochi2D / Spine / PNGTuber。
6. **不引入私有协议锁定**：原生 WebSocket + MessagePack + zod。

## 2. 选型表

| 层 | 选型 | 备注 |
|---|---|---|
| 语言 | TypeScript（strict） | 全栈统一 |
| 运行时 | Node.js 26 LTS（`.nvmrc` = 26） | 本机 v26.13.0 |
| 包管理 | pnpm workspace 12 | 本机 v12.23.0；monorepo |
| Web 框架 | React 19 + Vite | UI、大厅、设置、聊天面板、编辑器 |
| 场景渲染 | PixiJS 8（WebGL2） | 分层背景、视差、道具、深度排序、气泡 |
| Live2D | 官方 Cubism Core 5.1 + untitled-pixi-live2d-engine 1.5.3（原型） | PixiJS 8 原生渲染管线；离屏 WebGL 作为压测备选 |
| 面部追踪 | MediaPipe Face Landmarker（WASM）或等价本地方案 | 仅本地计算，只发送归一化参数 |
| 语音 | LiveKit（自托管 SFU）+ `livekit-client` 2.26.3 + `livekit-server-sdk` 2.21.0 | 服务端只签发 token；Web 已支持自动开麦、静音与同房间成员音量（0–200%，本机） |
| 实时通道 | 原生 WebSocket + `@msgpack/msgpack` + zod | 不引入 Socket.IO |
| HTTP API | Fastify + `@fastify/cookie` + `@fastify/websocket` + zod | 首版已实现账号/邮箱验证/密码找回、好友、房间大厅、WS、昵称、LiveKit token、加密背景解密、自定义化身模型读取与固定窗口限流；举报待接 |
| 数据库 | PostgreSQL 16+ + `pg`（手写 SQL 迁移；Drizzle 为后续选项） | 账号、会话、好友、设置与一次性令牌已持久化；化身、世界、聊天记录待接；未配置 `DATABASE_URL` 时本地回退内存 |
| 缓存/在线状态 | Redis 7+ | HTTP 限流已使用 Redis（`ioredis`），未配置时回退内存；presence 与实例注册表仍待接入 |
| 桌面壳 | Electron + electron-builder | Windows NSIS；Linux AppImage / deb（套壳与打包配置已实现，桌面壳已加载 Web 客户端验证；打包未实机验证） |
| 测试 | Node test runner + tsx（服务端）；Vitest、Playwright（Web，后续） | 当前服务端 44 项测试（含 PGlite PostgreSQL 集成、场景周期与自定义化身模型目录）；Web 已做人工浏览器回归（含双客户端舞台同步与空间音频） |
| 代码规范 | Biome | lint + format |
| 官服 | Ubuntu 24.04 LTS + Docker Compose + Nginx + certbot | LiveKit 为独立容器 |

## 3. 关键工程决策

### D1 Live2D 与 PixiJS 如何合成

- **当前原型（2026-12-31 更新）**：通过 MIT 许可的 [untitled-pixi-live2d-engine](https://github.com/Untitled-Story/untitled-pixi-live2d-engine) 1.5.3 接入 PixiJS 8 原生渲染管线，官方 Cubism Core 5.1 作为运行时单独提供；默认公开化身「若叶温水」的表情切换（5 个 + 默认）与挥手动作已验证，模型源采用自定义有限许可。模型没有 Idle 待机动作；待机动作、口型、眨眼与物理尚未单独回归。选择原因：省去自研离屏管线，并带大贴图 LOD；风险是第三方引擎的维护状态，以及原生管线与深度/遮挡的衔接仍需压测。
- **原计划 / 备选**：Cubism SDK 在独立 WebGL 上下文中把模型渲染到离屏帧缓冲/纹理，再作为 Pixi Sprite 放入场景，深度按角色脚底 y 排序；优点是渲染解耦、便于前景遮挡。若 12 个同屏模型（性能验收可按 16 人留余量）在原生管线上不达标，或引擎不再可维护，则改走此路线。
- **验证**：S1 spike 检查合成开销、draw call、12 个同屏模型性能（按 16 人留余量）；当前仅验证单模型，口型 / 眨眼 / 物理尚未单独回归。

### D2 桌面壳选 Electron，而不是 Tauri

- **理由**：同一份 Chromium 保证 Windows / Linux 下 WebGL、WebRTC、媒体权限表现一致；Live2D 和语音对系统 WebView 差异敏感；Electron 打包成熟。
- **代价**：安装包较大（通常 100MB+）。若后续嫌重，再评估 Tauri 2，但需单独验证 Linux WebKitGTK 的 WebGL/音频表现。
- **加载方式**：打包版内置官服 `https://livehousestage.top`，开发版默认加载 `http://127.0.0.1:5173`，前端改动可随发版更新；`LHS_DESKTOP_WEB_URL` 可固定覆盖，登录页/设置页的「切换服务器」或菜单 `Server > Switch Server...` 可输入其他服务器的 IP/地址，方便测试服/社区服。
- **安全基线**：`nodeIntegration: false`、`contextIsolation: true`、`sandbox: true`，只允许导航到配置的源；远端 Web 仅通过窄 preload bridge 请求打开受信任的本地服务器选择器，IPC 校验调用窗口与主 frame。

### D3 服务端用 Node

- **理由**：与客户端共享 TypeScript 协议与数据模型；MVP 规模（官方客厅 12 人 / 卧室 6 人，按需实例化，实际以压测为准）预计对 Node 没有明显压力；配置上限 50 客厅 / 200 卧室满员约 1800 人需另做多节点与容量测试。
- **首版实现（2027-01-01）**：Fastify + WebSocket 服务端已落地（`apps/server`，共享协议在 `packages/protocol`）；账号/会话、好友、设置与一次性令牌持久化到 PostgreSQL（开发可回退内存），Redis 已用于限流，邮箱验证/密码找回/邮件 HTML 页面已实现，44 项自动化测试通过；房间背景按服务器时间（可用 `LHS_SCENE_TIMEZONE` 指定时区）在 day / night / midnight 间切换并广播 `room.scene`；LiveKit token、加密背景解密、20 Hz 舞台状态同步、自定义化身模型目录读取与 Web 客户端已实现，本地 SFU 双客户端语音与空间音频回归已通过；生产 LiveKit 部署与真实 PostgreSQL/Redis 多节点验证待接入。仓库根目录同时提供 `start.bat` / `start.ps1` / `start.sh` 一键本地启动。
- **备选**：流量上来后把状态转发热路径换成 uWebSockets.js，或拆成 Go/Rust 服务，协议不变。

### D4 状态同步

- 客户端 20Hz 上报位置、朝向、缩放层级、表情参数、动作状态；服务端校验边界/速度后广播。
- 客户端插值缓冲 100–150ms；表情参数 10–15Hz + 变化阈值压缩；远处化身降频/暂停物理。
- 断线重连后以全量快照恢复；协议带版本号与序号。
- **首版实现（2026-12-31）**：客户端以 20Hz 发送 `stage.update { x, y, facing, moving, expressionId }`，服务端校验舞台边界与频率限制，并以 20Hz 向房间广播 `room.state` 演员快照；动作通过 `stage.action` 单独广播，远端位置约 90ms 缓动。双客户端 Web 回归已验证位置、表情与动作同步。当前尚无 `seq`、速度校验、100–150ms 插值/250ms 外推、断线快照恢复与远处降频。

### D5 语音

- LiveKit 自托管，与官服同机起步；服务端只签发 JWT、做房间映射，不混音、不渲染。
- 客户端用化身位置计算音量与声像；默认 PTT（按键说话），支持独立静音与降噪。
- 生产环境必须 HTTPS；LiveKit 需按官方文档开放信令/媒体/TURN 端口（常见为 7880/TCP、7881/TCP、50000–50100/UDP，TURN/TLS 另按文档规划，避免与 Nginx 的 443 冲突）。
- **首版实现（2026-12-31）**：`livekit-server-sdk` 2.21.0 签发 2 小时房间 token，需同时配置 `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET`；Web 已接入自动开麦、静音、音频播放解锁、同房间成员音量（0–200%，保存在本机 `localStorage`）与基于舞台位置的距离衰减/左右声像。本地 SFU 双客户端语音与空间音频回归已完成；生产 LiveKit 部署、PTT、按用户屏蔽、降噪与 TURN 验证仍待完成。

### D6 性能预算（初始目标）

- 官方客厅 12 人 / 卧室 6 人（首发 3 客厅 / 12 卧室已确认；性能验收可按客厅 16 人留余量）；中端核显笔记本 30fps+，目标 60fps。
- 只对可见/近处化身更新完整物理与高帧率；离屏暂停；远处降低到 5–10Hz。
- 后续再做 Live2D LOD、纹理图集、按需加载与 Web Worker 拆分。

### D7 共享包

- `packages/protocol`：zod schema、消息类型、协议版本。
- `packages/world-format`：世界包、气泡主题包的 schema、校验与示例。
- `packages/avatar-runtime`：`AvatarRuntime` 接口（加载、参数、表情、动作、更新、销毁）+ Live2D 实现。

### D8 官服部署环境

- Ubuntu 24.04 LTS，Docker Engine + Compose 插件。
- 容器：`nginx`（TLS、静态资源、反向代理）、`server`（Node）、`livekit`、`postgres`、`redis`；Live2D 资产与用户上传文件初期放本机磁盘，由 Nginx 提供。
- 域名 + Let's Encrypt；云防火墙/安全组放行 80/443 与 LiveKit 所需端口。
- 备份：PostgreSQL 每日 dump；用户资产目录定期同步备份；日志轮转。
- 发布：`docker compose pull && docker compose up -d` 脚本化；数据库迁移在发布前执行；测试服与生产服分离。

### D9 一键初始化与社区自托管

- `deploy/bootstrap.sh` 已实现，面向全新 Ubuntu/Debian：自动安装 Docker Engine + Compose、生成配置与随机密钥、准备 TLS、按配置构建或准备镜像、启动并迁移、健康检查；重复执行幂等。脚本与部署模板已通过 `bash -n`/`--dry-run`，尚未在全新主机或 Docker 中实际执行。
- 两种模式：`public`（域名 + Let's Encrypt）和 `local`（局域网/本机，自签证书或 localhost HTTP）。
- 自托管者不需要 Node/pnpm 构建链；当前支持按配置构建或从 registry 拉取固定 tag，GHCR 发布流水线尚未接入；升级走 `deploy/update.sh`，先备份再迁移，失败可回滚镜像。
- 密钥只落服务器本地（600 权限）；PostgreSQL/Redis 不暴露公网；默认只开放必要端口。
- 详细流程、参数与交付物见 [DEPLOYMENT.md](DEPLOYMENT.md) 与 [deploy/README.md](../deploy/README.md)。

### D10 背景加密与下发

- 原始授权背景不入库；`pnpm backgrounds:encrypt` 从本地 `../asset` 读取并用 AES-256-GCM 输出 `content/backgrounds/*.enc` 与 `manifest.json`，场景 ID 作为 AAD；服务端只保存 `LHS_ASSET_KEY`。
- 官服在登录会话校验后通过 `GET /api/backgrounds/:filename` 解密下发；未配置密钥或密文不可用时客户端回退渐变。仓库只提交密文，密钥与原始图片不入库。当前已加密 4 张客厅 + 5 张卧室，共 9 张。

### D11 服务端持久化、账号安全与限流

- **存储接口**：`Store` 改为异步接口，默认/测试可用 `MemoryStore`；配置 `DATABASE_URL` 时使用 `PostgresStore`（`pg` + `apps/server/migrations/*.sql`，启动自动迁移）。生产环境未配置 `DATABASE_URL` 拒绝启动；本地无 PostgreSQL 时用 PGlite 跑集成测试。
- **会话与令牌**：session token、邮箱验证/密码重置令牌都只存 SHA-256；验证令牌 24 小时、重置令牌 1 小时且一次性。重置密码撤销该账号全部会话并断开 WS。登录不强制要求邮箱已验证，注册即发送验证邮件，登录后可重发；`SelfUser.emailVerifiedAt` 暴露验证状态。
- **邮件与链接**：`nodemailer` 发送 SMTP 邮件，开发未配置时输出到日志；生产强制要求 `LHS_SMTP_URL` 与 `LHS_PUBLIC_URL`。邮件链接指向服务端 `GET /api/auth/email/verify?token=` 和 `GET /api/auth/password/reset?token=` HTML 页面，登录与否都能完成；忘记密码对未知邮箱也返回 202。
- **限流**：固定窗口策略，配置 `REDIS_URL` 时用 `ioredis` 跨进程共享，否则回退内存；Redis 出错时降级内存并记录日志。生产强制要求 `REDIS_URL`，反代后需 `LHS_TRUST_PROXY=true` 才能按真实 IP 限流。
- **边界**：当前仍缺 CORS/CSRF、真实 PostgreSQL/Redis 多节点验证、Redis presence/房间注册表，以及 `seq`/速度校验/断线恢复；在线状态、房间占用、聊天与舞台同步仍在进程内。

### D12 自定义化身模型的读取与切换（2027-01-01）

- 浏览器 / Electron 不直接扫描本地目录：服务端按请求扫描 `LHS_AVATAR_DIR`（默认 `content/avatars/custom/`），每个模型子目录根级需有 `model3.json` 或 `*.model3.json`，通过登录后的 `/api/avatar-models` 与 `/api/avatar-models/:modelId/files/*` 提供列表和文件；读取用 `realpath` 约束在模型目录内，模型文件不入库。
- 设置页「化身模型」保留内置默认模型并列出可刷新、可一键切换的自定义模型；选择保存在浏览器 localStorage（`lhs.avatar-selection.v1`）。它只改变本机的本地化身，不修改 WebSocket 协议、不写入数据库、不向其他玩家同步，远端角色仍使用默认模型。
- 后续若要做模型包上传/共享，需要另设授权、审核、签名 manifest 与同步协议；当前不上传模型文件或模型 ID。

## 4. 开发环境

### 4.1 Windows 本机（当前）

- Node.js 26 LTS、pnpm 12、Git 已就绪；仓库已配置本地提交身份（`git user.name` / `user.email`）。
- 编辑器 VS Code，推荐 Biome 扩展；浏览器用 Chrome / Edge（WebGL2、WebRTC 完整）。
- 本地依赖：Docker Desktop 可选，用于本地起 PostgreSQL / Redis / LiveKit；也可以直接连测试 Ubuntu。
- 麦克风/摄像头需要安全上下文：`http://localhost` 可直接开发；局域网调试需 HTTPS。
- 环境变量统一走仓库根目录 `.env`（已 gitignore），可参考 `.env.example`；服务端入口与背景加密脚本会自动加载该文件，已有进程环境变量优先。数据库/Redis/SMTP、`LHS_PUBLIC_URL`、`LHS_TRUST_PROXY`、`LIVEKIT_*`、`LHS_ASSET_KEY`、可选的 `LHS_SCENE_TIMEZONE` 与 `LHS_AVATAR_DIR` 都通过环境变量或 `.env` 配置；生产环境强制要求 `DATABASE_URL`、`REDIS_URL`、`LHS_PUBLIC_URL`、`LHS_SMTP_URL`。

### 4.2 官服与自托管（Ubuntu）

- 全新服务器执行 `sudo ./deploy/bootstrap.sh`（脚本/模板已提供；尚未在全新主机实测）自动安装 Docker/Compose、生成配置、准备镜像并启动。
- 安装 Docker Engine + Compose 插件；只暴露必要端口。
- 反代与静态资源由 Nginx 承担，Web 客户端与 API 同域，减少跨域与 Cookie 问题。
- LiveKit 独立容器，媒体端口与 TURN 按官方要求配置。
- 数据库迁移命令纳入发布脚本；部署前自动备份。

### 4.3 代码约定

- TypeScript strict；所有网络输入用 zod 校验。
- 业务逻辑不跨端复制：协议/世界格式以 `packages/*` 为唯一来源。
- 协议与世界格式的版本号进入消息信封/清单文件，破坏性变更必须升版本。
- 不提交构建产物、密钥或未经许可的原始素材；已获授权加密入库的背景只提交密文与清单，原始图片和 `LHS_ASSET_KEY` 不入库。公开 Live2D 模型源文件必须带许可证与署名，运行时生成副本通过脚本/构建产生并入 gitignore。示例素材需注明许可证来源。

## 5. 暂缓 / 备选

- Tauri 2 套壳（降低安装包体积）。
- LiveKit 云服务（仅测试或海外节点，不作为官服默认）。
- S3/MinIO + CDN（UGC 上量后）。
- 移动端 Web 优化、移动原生客户端。
- HD-2D 世界模式（P3 评估，不阻塞 MVP）。
- 其他化身运行时：Inochi2D、Spine、PNGTuber。
