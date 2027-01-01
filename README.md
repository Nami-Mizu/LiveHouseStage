# LiveHouseStage

**2.5D Live2D 虚拟社交空间** —— 不用 VR，浏览器或桌面端即开：用 Live2D 化身在可自定义的 2.5D 舞台里语音、文字、闲逛和办活动。

仓库：<https://github.com/Nami-Mizu/LiveHouseStage>

> 当前阶段：P1 技术验证 · Web 客户端已接入官服：账号/session、邮箱验证与密码找回、好友/在线状态、客厅/卧室房间池、房间成员与 WebSocket 聊天、昵称 24 小时限改、LiveKit 语音接入（需配置自托管 SFU）；同时提供个人中心/快捷操作页、同房间成员音量（本机）与浏览器本地通知。服务端已支持 PostgreSQL 持久化、Redis 限流、账号邮件与生产配置校验；Electron 套壳与生产部署脚本/模板已补齐（打包版内置官服 `https://livehousestage.top`，登录页与设置页可切换服务器；桌面壳已加载 Web 客户端验证；Electron 打包、Docker 全栈尚未实机验证）。公开默认 Live2D 化身「若叶温水」已接入；用户协议、模型签发与水印方案为草案；20 Hz 舞台位置/动作/表情同步与基于 LiveKit 的空间音频已完成双客户端本地回归，尚无 `seq`、速度校验或断线状态恢复。客厅背景由合作画师 考拉Koala 提供，界面已署名；背景图以 AES-256-GCM 密文入库，由官服在登录后解密下发，并会按服务器时间在 day / night / midnight 三个光周期自动切换。个人中心「化身模型」可从服务端配置的自定义模型目录读取本地 Live2D 模型并一键切换（选择仅影响本机显示，模型文件不入库）。仓库根目录提供 `start.bat` / `start.ps1` / `start.sh` 一键启动脚本。

## 已定方向

- **形态**：A（横版舞台 + 景深）为主，C（HD-2D：正交 3D 场景 + 2D 立牌）作为进阶模式。
- **项目名**：LiveHouseStage，短称 LHS。
- **客户端**：Web 为主；PC 客户端用 Electron 套壳。桌面端支持 Windows / Linux，macOS 暂不做（Web 版在 macOS 浏览器仍可用）。
- **服务端**：只做鉴权（账号与好友）、房间匹配、状态中转、文字聊天和语音 token 签发，不做渲染；官服跑在公网 Ubuntu 上，并提供一键自托管脚本（P2），方便他人开非商业社区服。
- **聊天**：语音与文字都做；文字气泡、贴纸等主题资产支持自定义。
- **许可证**：代码 PolyForm Noncommercial 1.0.0，内容 CC-BY-NC-SA 4.0（默认化身等单独许可除外；已定，见 [LICENSING.md](docs/LICENSING.md)）。
- **官服多人模式**：房间分客厅（12 人）和卧室（6 人），配置上限客厅 50 / 卧室 200（可调小，首发实际数量待定）；好友卧室指好友当前所在卧室；无空卧室时只能去好友卧室或客厅；账号与好友只在官服生效，社区服可沿用或不用（设计见 [MULTIPLAYER.md](docs/MULTIPLAYER.md)）。

## 当前骨架

已用本地素材搭起第一版可运行的 Web 骨架，并接入项目公开的默认 Live2D 化身「若叶温水」：

- **场景**：5 张 4K 卧室静帧（白昼 / 黄昏 / 深夜 / 小夜灯 / 顶灯）与 4 张客厅背景插画（白昼 / 晚霞 / 深夜暖光 / 深夜）；客厅背景由合作画师 **考拉Koala** 提供。背景原图不入库，仓库保存 AES-256-GCM 密文，由官服在登录后解密下发。
- **舞台**：PixiJS 铺满视口；背景轻微视差；点击地面可行走；鼠标移动带动视角。
- **化身**：公开默认模型「若叶温水」：表情切换（默认 / 脸红 / 星星眼 / 阴郁 / 吃 / 光环）、挥手动作、朝向翻转、按脚底位置缩放与柔和阴影；模型或 Live2D 运行时加载失败时回退到 SVG 占位。模型当前没有循环待机动作。个人中心「化身模型」可读取服务端 `content/avatars/custom`（可用 `LHS_AVATAR_DIR` 覆盖）中的自定义模型并一键切换；自定义模型按 `model3.json` / `*.model3.json` 识别，选择只保存在当前浏览器，不会同步给其他玩家。
- **Live2D 运行时**：[untitled-pixi-live2d-engine](https://github.com/Untitled-Story/untitled-pixi-live2d-engine) 1.5.3 接入 PixiJS 8 原生渲染管线，官方 Cubism Core 5.1 随仓库提供；许可声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- **聊天与界面**：进入房间后通过官服 WebSocket 进行房间聊天，消息会同时在化身头顶显示文字气泡；登录/注册、官服大厅、个人中心（资料 / 化身模型 / 昵称 / 隐私 / 语音 / 通知 / 关于与署名）与快捷操作页已接入，主页面右上角只保留主菜单。通知偏好、历史与自定义通知只保存在当前浏览器。
- **布局**：桌面与窄屏均有基础适配。

> **默认化身**：`content/avatars/ruoyewenshui/` 随仓库公开，采用[自定义有限许可](content/avatars/ruoyewenshui/LICENSE.md)，不适用 content 的 CC-BY-NC-SA 4.0；禁止单独再分发模型文件。运行时目录由 `pnpm assets:sync` 从源文件生成到 `apps/web/public/models/`（已 gitignore）。自定义模型请放进 `content/avatars/custom/`（模型文件不入库，授权由使用者自行确认）；服务端只经登录后的 API 提供扫描结果与文件，选择只影响本机，不会改变其他人看到的化身。
>
> **背景素材**：卧室 4K 静帧为购买素材，客厅 4 张背景插画由合作画师 考拉Koala 提供。项目方确认已获得加密后上传/分发的许可；仓库只保存 `content/backgrounds/` 下的 AES-256-GCM 密文与 `manifest.json`，原始图片和密钥不入库，按 [LICENSING.md](docs/LICENSING.md) 单独许可使用。当前已入库 4 张客厅 + 5 张卧室，共 9 张。此前用于测试的「大肥鱼」模型也只保存在本地，不入库。

## 协议与防滥用（草案）

用户协议、创作者授权、隐私政策和多人风险告知目前都是 **待律师审阅的内部草案**，尚未接入注册或上传流程：

- [法务文件索引](docs/legal/README.md)
- [用户协议](docs/legal/USER_AGREEMENT.md) · [创作者上传与授权协议](docs/legal/CREATOR_AGREEMENT.md) · [隐私政策](docs/legal/PRIVACY_POLICY.md) · [多人模式风险告知](docs/legal/MULTIPLAYER_RISK_NOTICE.md)
- [初始/默认化身授权清单](docs/legal/INITIAL_AVATAR_RIGHTS_CHECKLIST.md)：归档当前自有模型的权利文件、或后续物色额外默认模型时的授权谈判工具。
- [模型签发与水印方案](docs/WATERMARKING.md)：`copyId` 签发日志、不可见纹理水印、检测与证据流程的分阶段设计。

原则是：默认不允许模型二次分发；模型进入多人房间时必须向用户和上传者显著告知客户端提取风险；对用户不可见但已在协议中告知的水印只作为追责线索，不替代法律授权。

## 多人模式与服务端（首版已实现，Web 已接入）

官方多人模式的设计见 [MULTIPLAYER.md](docs/MULTIPLAYER.md)。首版 Fastify + WebSocket 服务端位于 `apps/server/`，共享协议在 `packages/protocol/`，当前已实现并通过自动化测试：

- **账号与会话**：邮箱 + 密码（Argon2id）、HttpOnly / SameSite 会话 Cookie（`lhs_session`，30 天）、注册 / 登录 / 登出 / 会话查询；邮箱验证（24 小时一次性令牌，注册即发送）与密码找回（1 小时一次性令牌，重置后撤销全部会话）；昵称（2–24 字）与 8 位好友码；昵称修改有 24 小时冷却。
- **好友与在线状态**：好友码申请 / 同意 / 拒绝 / 删除、拉黑与解除、隐身与“允许好友加入我的卧室”；通过个人 WebSocket 频道推送在线状态、所在房间与请求变化。账号、好友、拉黑、设置与一次性令牌持久化在 PostgreSQL（本地可回退内存）；在线状态、房间占用与聊天仍是进程内状态。
- **大厅与房间池**：默认 3 个客厅（12 人）+ 12 个卧室（6 人），配置上限 50 / 200；客厅自动选人数最多且未满的房间或指定编号，卧室自动只进空房，好友卧室按好友当前所在房间校验；房间 ID 如 `living-01`、`bedroom-001`，场景键按服务器时间在 day / night / midnight 三个光周期自动切换（`LHS_SCENE_TIMEZONE` 可指定 IANA 时区），同周期内的叠加背景变体按房间编号轮换。
- **房间 WebSocket**：`/ws` 使用 MessagePack + zod；客户端可发 `lobby.join`（`living-auto` / `living-specific` / `bedroom-empty` / `bedroom-friend`）、`room.leave`、`chat.send`、`stage.update`（20Hz 舞台位置/朝向/移动/表情）和 `stage.action`（动作）；服务端发 `lobby.snapshot`、`room.joined`、`room.members`、`room.left`、`room.scene`（服务器时间周期切换时通知房内成员）、`room.state`（20Hz 舞台快照）、`stage.action`、`chat.message`、`error`。同一账号只保留一条连接，聊天单条上限 300 字并有基础频率限制；阶段更新频率限制为每秒 45 次、动作每 2 秒 10 次。
- **语音**：`GET /api/voice/status` 返回是否配置；`POST /api/voice/token` 为房间成员签发 LiveKit 凭证（未配置返回 503 `VOICE_UNAVAILABLE`，未进房返回 409 `NOT_IN_ROOM`）。Web 客户端用 `livekit-client` 连接，默认开启麦克风，支持静音与只听模式，并可按同房间成员调节音量（0%–200%，只保存在当前浏览器）；语音按舞台位置计算距离衰减与左右声像（自定义 AudioContext 的 GainNode + StereoPannerNode）。
- **Web 客户端**：登录 / 会话、大厅选择客厅或卧室、好友请求与应答、房间切换与聊天、房间成员与共享场景、个人中心与快捷操作页、浏览器本地通知 / 自定义通知。开发服务器将 `/api` 与 `/ws` 代理至 8787。
- **运行配置**：`LHS_HOST`、`LHS_PORT` / `PORT`、`LHS_LIVING_ROOMS`、`LHS_BEDROOM_ROOMS`、`LHS_SCENE_TIMEZONE`（场景切换时区，默认服务器本地时区）、`LHS_SECURE_COOKIE`；`LHS_TRUST_PROXY`、`DATABASE_URL`、`REDIS_URL`、`LHS_PUBLIC_URL`、`LHS_SMTP_URL`、`LHS_EMAIL_FROM`（`NODE_ENV=production` 时数据库、Redis、公开 URL、SMTP 必填）；语音可选的 `LIVEKIT_URL`、`LIVEKIT_API_KEY`、`LIVEKIT_API_SECRET`（三项必须同时配置，URL 以 `ws://` 或 `wss://` 开头）；背景可选的 `LHS_ASSET_KEY`、`LHS_BACKGROUND_DIR`（未配置背景密钥时客户端回退渐变背景）；自定义化身可选的 `LHS_AVATAR_DIR`（默认 `content/avatars/custom`）。详细说明与测试见 [apps/server/README.md](apps/server/README.md)。

**当前边界**：账号、好友、拉黑、设置与一次性令牌可持久化到 PostgreSQL，限流可切换到 Redis；未配置 `DATABASE_URL` / `REDIS_URL` 时本地开发回退内存，生产环境强制要求 PostgreSQL、Redis、公开 Web URL 与 SMTP。在线状态、房间占用、聊天、房间内位置/表情同步与 WebSocket 连接仍是进程内状态，重启会清空；CORS / CSRF 防护、真实 PostgreSQL/Redis 多节点部署测试、`seq`/速度校验/断线恢复和社区服账号开关尚未完成；Docker 全栈与 Electron 安装包也尚未实机验证。LiveKit 媒体服务器需单独部署并配置 `LIVEKIT_*`；未配置时客户端显示语音不可用。通知偏好、历史与自定义提醒仅保存在当前浏览器，不会跨设备同步或向其他玩家广播。自定义化身模型由登录后的服务端从配置目录扫描并通过 `/api/avatar-models` 与 `/api/avatar-models/:modelId/files/*` 提供；模型选择只保存在当前浏览器、只改变本机本地化身，不会同步给房间里的其他人（远端角色仍显示默认模型），也不上传文件。官方房间背景以密文随仓库分发，由官服在登录后通过 `/api/backgrounds/:filename` 解密下发；原始图片和 `LHS_ASSET_KEY` 不入库。客厅背景由画师 考拉Koala 提供，加密后上传的许可已确认。

## 技术栈

TypeScript 全栈 · Node.js 26 LTS · pnpm workspace · React + Vite + PixiJS + Live2D Cubism Core（原型使用 untitled-pixi-live2d-engine）· Electron · Fastify + WebSocket + MessagePack · LiveKit SFU · PostgreSQL + Redis · Docker Compose on Ubuntu 24.04。

## 本地运行

环境：Node.js 26 LTS（验证于 26.13.0）+ pnpm 12.23.0。

**一键启动**（三个脚本不传参数时默认只启动 Web 开发服务器）：

```text
start.bat                 # Windows 命令提示符
.\start.ps1               # Windows PowerShell；执行策略受限时可用
                           # powershell -ExecutionPolicy Bypass -File .\start.ps1
./start.sh                # Linux / macOS（若失去可执行位可用 sh start.sh）
```

也可以指定启动目标，例如 `start.bat all`、`.\start.ps1 server web`、`./start.sh desktop`（可用目标：`all`、`server`、`web`、`desktop`；三个脚本不传参数默认 `web`）。只启动 Web 时需要已有服务端提供 API / WebSocket；要本地启动完整三端，请传入 `all`。脚本会检查 Node / pnpm 版本、端口和依赖，并等待服务端与 Web 就绪；按 Ctrl+C 时统一停止已启动的进程。Linux 下启动桌面端需要图形会话（`DISPLAY` 或 `WAYLAND_DISPLAY`）。

手动分步启动仍然可用：

```bash
pnpm install
pnpm dev            # Web：自动同步运行时素材并启动 http://127.0.0.1:5173
pnpm dev:server     # 另开终端：Fastify + WebSocket，默认 http://127.0.0.1:8787
```

- `pnpm dev` 与 `pnpm build` 会先运行 `pnpm assets:sync`；它现在只把默认化身源文件转换为 ASCII 运行时路径，生成物写入已 gitignore 的 `apps/web/public/models/`。
- 背景原图从 `../asset`（可用 `LHS_ASSET_DIR` 覆盖）读取，用 `pnpm backgrounds:encrypt` 加密到 `content/backgrounds/`；加密脚本与服务端入口都会自动加载仓库根目录 `.env`（已 gitignore，可从 `.env.example` 复制）。`LHS_ASSET_KEY` 是标准 base64 的 32 字节密钥，只放本机/服务器，不入库；使用仓库现有密文时必须配置加密时的同一把密钥。轮换密钥后用 `--force` 重新运行脚本，并同时替换密文与服务器密钥。
- 仓库已有 4 张客厅 + 5 张卧室的加密背景；服务端在登录后经 `/api/backgrounds/:filename` 解密下发，缺密钥或素材不可用时页面回退渐变。默认化身源文件随仓库提供，运行时生成或加载失败时回退 SVG 占位。
- 背景映射在 `apps/web/src/scenes.ts` 与 `scripts/encrypt-backgrounds.mjs`；默认化身映射在 `apps/web/avatar.config.json`，源文件位于 `content/avatars/ruoyewenshui/`，自定义模型目录位于 `content/avatars/custom/`（目录说明见 [content/avatars/custom/README.md](content/avatars/custom/README.md)），可用 `LHS_AVATAR_DIR` 覆盖。模型文件不入库；改动目录后可在个人中心「化身模型」点击刷新读取。
- 服务端本地默认使用内存存储与内存限流，适合联调与自动化测试；配置 `DATABASE_URL`、`REDIS_URL` 后启用 PostgreSQL（启动时自动执行迁移）与 Redis，`NODE_ENV=production` 时强制要求数据库、Redis、`LHS_PUBLIC_URL` 和 `LHS_SMTP_URL`。邮箱验证/重置邮件在未配置 SMTP 时输出到服务端日志。默认 3 个客厅 / 12 个卧室，可用 `LHS_LIVING_ROOMS`、`LHS_BEDROOM_ROOMS` 调整（上限 50 / 200），`LHS_PORT` 覆盖端口，生产环境默认启用 Secure Cookie。Web 开发服务器把 `/api`、`/ws` 代理到 8787，浏览器打开 `http://127.0.0.1:5173` 即可注册/登录官服。启用语音时按 [apps/server/README.md](apps/server/README.md) 配置 `LIVEKIT_URL`、`LIVEKIT_API_KEY`、`LIVEKIT_API_SECRET` 并部署 LiveKit SFU；未配置时界面会显示语音不可用。
- Electron 桌面壳：最简单的方式是用上述一键脚本同时启动三端；手动方式是先启动 Web，再在另一终端运行 `pnpm dev:desktop`。开发版默认加载 `http://127.0.0.1:5173`，打包版在没有任何覆盖时加载内置官服 `https://livehousestage.top`；`LHS_DESKTOP_WEB_URL` 可固定覆盖默认地址。登录页与个人中心「关于」中都提供「切换服务器」按钮：桌面端打开原生选择器，浏览器端打开地址弹窗，输入其他服务器的 IP 或 `http(s)` 地址即可切换并在新服务器重新登录。详细命令、优先级、打包、当前未验证项与受限工作区下的启动排查见 [apps/desktop/README.md](apps/desktop/README.md)。
- 房间背景：服务器按当前小时（默认服务器本地时区，可用 `LHS_SCENE_TIMEZONE` 指定 IANA 时区）映射为 06:00–17:00 `day`、17:00–23:00 `night`、23:00–06:00 `midnight`。客厅使用 `livingroom-day` / `livingroom-night`，午夜在 `livingroom-midnight` 与 `livingroom-midnight-light` 间轮换；卧室使用 `modern-day` / `modern-dusk`，午夜在 `modern-midnight`、`modern-midnight-lamp`、`modern-midnight-ceiling` 间轮换。周期切换时服务端向房内发送 `room.scene`，并刷新大厅快照。
- 校验：`pnpm typecheck`、`pnpm test`、`pnpm lint`、`pnpm build`。

## 仓库结构

```text
docs/                       产品、路线图、技术栈、架构、许可证、水印方案
docs/legal/                 用户/创作者协议、隐私政策、风险告知等草案
apps/web/                   Web 客户端（React + PixiJS + Live2D；官服接入、语音、通知）
apps/desktop/               Electron 套壳（Windows/Linux，加载官方 Web 地址）
apps/server/                Fastify + WebSocket 服务（账号/session、邮箱验证/密码找回、好友、房间池、WS 加入/聊天、LiveKit token、自定义化身模型读取；PostgreSQL 持久化、Redis 限流）
packages/protocol/          前后端共享协议与 schema（账号、大厅、房间、聊天、语音凭证、化身模型摘要）
packages/world-format/      2.5D 世界包、气泡主题格式与校验（规划）
packages/avatar-runtime/    化身运行时接口 + Live2D 实现（规划）
content/avatars/            公开默认 Live2D 化身源文件与本地自定义模型目录（模型文件不入库）
content/backgrounds/        已加密背景密文与 manifest（原图/密钥不入库）
content/worlds/             官方示例世界（规划）
content/bubble-themes/      官方示例气泡主题（规划）
deploy/                     官服 Docker Compose、Nginx、LiveKit 与自托管脚本
```

## 文档

- [路线图与 TODO](docs/TODO.md)
- [架构设计](docs/ARCHITECTURE.md)
- [多人房间、账号与好友设计](docs/MULTIPLAYER.md)
- [技术栈与开发环境](docs/TECH_STACK.md)
- [部署与一键自托管](docs/DEPLOYMENT.md)
- [部署运维脚本与快速开始](deploy/README.md)
- [许可证与授权](docs/LICENSING.md)
- [法务文件草案](docs/legal/README.md)
- [模型签发与水印方案](docs/WATERMARKING.md)
- [第三方组件声明](THIRD_PARTY_NOTICES.md)

## 下一步

- 把当前预览场景收进 `world.json`：分层视差、前景遮挡、世界包校验。
- 补全 Live2D 原型：默认化身的待机动作、口型 / 眨眼 / 物理回归、12 个化身同屏性能压测（客厅上限，可按 16 留余量），并把运行时抽取到 `packages/avatar-runtime`。
- 把 Web 浏览器回归自动化：将注册 / 大厅 / 房间 / 聊天 / 通知 / 移动端检查收进仓库，再补客户端并发、重连与房间满员测试，并完善错误边界与样式细节。
- 自定义化身模型目前只支持本机目录读取与本地显示；后续再评估模型包上传、授权/水印、签名 manifest 与跨端同步。
- 服务端下一阶段：真实 PostgreSQL/Redis 部署压测与多节点、CORS / CSRF 防护与更完整的账号风控，以及实时同步的容量/重连/序号与速度校验；20 Hz 位置/动作/表情同步与空间音频首版已实现。
- 部署生产环境 LiveKit SFU 并压测：本地 SFU 已完成双客户端语音回归（房间连接、自动开麦、静音、成员音量、空间音频）；生产仍需覆盖麦克风权限、跨网络 / TURN 与多节点容量，再评估设备切换与 PTT。
- 其余 P1 验证：面捕、气泡主题；Electron 套壳的安装包验证。
- 通知目前只在本浏览器保存；若要跨设备或向其他玩家定向发送，再设计服务端通知协议。
- 协议与技术草案定稿：补充运营者信息与保存期限，律师审阅法务文本；服务端上线前实现 `copyId` 签发记录、签名 manifest 与独立的风险告知确认。
- 背景素材已齐全（4 张客厅 + 5 张卧室，共 9 张，均已加密入库）；正式部署前归档授权凭证，并把 `LHS_ASSET_KEY` 放入服务器密钥托管（不入库）。背景加密不改变著作权授权。
- 归档默认化身「若叶温水」的原始权利文件与署名约定；如需更多初始/默认化身，再按[初始/默认化身授权清单](docs/legal/INITIAL_AVATAR_RIGHTS_CHECKLIST.md)物色。
