# 架构设计（草案）

版本：v0.2（2026-12-31；加入模型副本签发、水印与法务方向）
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

- **UI 层（React）**：大厅、房间列表、化身选择、设置、聊天面板、举报入口；后续的世界/气泡编辑器。
- **场景层（PixiJS）**：背景图层、视差、道具、座位、可交互物、深度排序、角色合成、文字气泡。
- **化身层**：`packages/avatar-runtime` 接口 + Live2D 实现；负责参数（表情、眨眼、口型、头部朝向）、物理、动作。
- **网络层**：WebSocket（msgpack + zod）、HTTP API、LiveKit 客户端。
- **本地计算**：面捕、语音口型、输入采样、插值。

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
- **尚未完成**：面捕与口型参数、自动呼吸/眨眼回归、分层前景遮挡、不可见暂停与远处降频；16 个化身同屏性能或前景遮挡需求确认后，再决定保留原生管线还是切回离屏方案。

### 2.3 面捕与降级

- 摄像头 → MediaPipe Face Landmarker（WASM，运行在 Web Worker 或主线程）→ blendshape → 映射到 Live2D 参数（头部角度、眼开合、嘴型、眉、微笑等）→ 平滑后以 10–15Hz 发给服务端。
- **隐私**：原始视频帧和关键点不上传、不落盘；仅发送归一化参数；默认关闭，需明确授权。
- 无摄像头降级：自动眨眼/呼吸/微动 + 鼠标视线 + 语音驱动口型；也可手动触发表情与动作。
- 同屏 16 人时，面捕与渲染的 CPU/GPU 占用纳入 S1/S5 验证。

### 2.4 文字气泡渲染

- 气泡挂在化身头顶，使用 9-slice 主题包绘制；文本自适应宽度、换行、最大行数、超出省略。
- 主题字段：贴图、九宫格边距、内边距、文字颜色、字体、最大宽度、尾部、出现/消失动画与存活时长。
- 气泡不进聊天记录；房间聊天由 UI 面板展示。

## 3. 中转服务

### 3.1 模块

- **api**：注册/登录/登出、用户资料、化身与世界元数据、房间目录、气泡主题、举报/屏蔽、LiveKit token、上传签名、资源包签发（`copyId` 与签名 manifest）。
- **gateway**：WebSocket 握手鉴权、加入/离开房间、20Hz tick、消息校验、广播、限流、重连恢复。
- **instances**：房间实例生命周期；初期进程内管理，后续用 Redis 注册表做跨节点分配。
- **media**：LiveKit 房间命名、token 签发、语音区映射。
- **storage**：PostgreSQL 元数据；Redis presence/限流；资源包经对象存储 + CDN + 短时签名 URL 分发（初期可本地磁盘/Nginx）；资源传输不经 SFU/LiveKit；模型副本签发与日志见 [WATERMARKING.md](WATERMARKING.md)。
- **moderation**：文本过滤、举报队列、屏蔽/禁言、下架。

### 3.2 数据模型（示意，后续以 Drizzle schema 为准）

- `users`：账号、昵称、角色、状态。
- `sessions`：会话与过期时间。
- `avatars`：拥有者、模型包哈希、名称、状态（审核中/正常/下架）。
- `avatar_copies` / `avatar_issuance_logs`：模型副本 `copyId`、用户/包/版本/房间、签名、水印层级与签发/下载事件（见 [WATERMARKING.md](WATERMARKING.md)）。
- `worlds` / `bubble_themes`：拥有者、包哈希、可见性、版本、许可证字段。
- `rooms`：持久化的房间配置；`instances` 为运行时实例，可放 Redis/内存。
- `chat_messages`：房间聊天记录（保留策略可配置）。
- `reports` / `blocks`：举报、屏蔽、封禁。

## 4. 实时协议

消息信封：`{ "v": 0, "t": "事件名", "seq": 123, ... }`；WebSocket 二进制用 msgpack，zod 校验。

```text
客户端 → 服务端
  room.join       { roomId, avatarId }
  self.state      { x, y, scale, facing, motion, params, seq }
  emote.play      { emoteId }
  chat.send       { channel, text, bubbleThemeId? }

服务端 → 客户端
  room.snapshot   { tick, entities: [...], roomMeta }
  room.delta      { tick, entities: [...] }
  chat.message    { id, userId, channel, text, createdAt, bubbleThemeId? }
  system          { code, message }
```

- 服务端校验：坐标边界、移动速度、字段长度、频率限制；不做物理模拟与渲染。
- 客户端插值 100–150ms；最大外推 250ms；误差超过阈值时校正。
- 状态频道与文字频道分开限流；文字与表情消息带服务端时间戳。
- 语音位置复用同一份快照；音频本身走 LiveKit。

## 5. 语音

- 每个世界实例对应一个 LiveKit 房间，命名如 `world:{worldId}:{instanceId}`。
- 服务端签发短期 token（身份、房间、权限）；客户端连 LiveKit 发布/订阅音频。
- 空间音频在客户端计算：根据自己与说话者的舞台位置计算距离衰减和左右声像；可设置音量下限与静音。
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

`world.json` 示例（stage 模式）：

```json
{
  "format": "lhs-world",
  "formatVersion": 0,
  "id": "official-cafe",
  "name": "小剧场咖啡馆",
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

- 密码用 argon2；会话用 httpOnly + Secure + SameSite Cookie；CSRF 防护；接口限流。
- 所有输入边界用 zod；上传做类型/大小/路径/图片解码校验，图片重编码并去 EXIF。
- UGC 脚本（后续）运行在沙盒（受限 JS/WASM），禁止文件系统与网络访问。
- 面捕全程本地；明确权限提示与一键关闭；隐私政策说明聊天记录与语音处理。
- Electron 壳：最小权限、CSP、禁用 Node 集成、限制导航源。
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

为方便官服与社区服开服，`deploy/bootstrap.sh`（P2 实现）承担首次部署编排：

1. 预检系统、资源、端口与域名/DNS。
2. 缺少时安装 Docker Engine + Compose 插件。
3. 生成 `.env` 与随机密钥，渲染 Nginx / LiveKit 配置，权限设为 `600`。
4. 公网模式签发 Let's Encrypt 证书；本地模式使用自签证书（localhost 可仅 HTTP）。
5. 从 GHCR 拉取固定版本镜像，启动 Compose，等待健康检查，执行数据库迁移。
6. 创建管理员、输出访问信息与端口清单。

脚本要求幂等（不覆盖已有密钥与数据）、支持 `--dry-run`/非交互模式、先备份再升级、失败可回滚镜像。详细流程见 [DEPLOYMENT.md](DEPLOYMENT.md)。社区服镜像由 CI 构建发布，自托管者无需 Node/pnpm 构建链。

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
