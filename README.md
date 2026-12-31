# LiveHouseStage

**2.5D Live2D 虚拟社交空间** —— 不用 VR，浏览器或桌面端即开：用 Live2D 化身在可自定义的 2.5D 舞台里语音、文字、闲逛和办活动。

仓库：<https://github.com/Nami-Mizu/LiveHouseStage>

> 当前阶段：P1 技术验证 · 前端骨架可本地运行；公开默认 Live2D 化身「若叶温水」已接入；用户协议、模型签发与水印方案已整理为草案；多人模式（客厅/卧室、账号与好友）已完成设计对齐，尚未接入服务端与语音。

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

- **场景**：现代公寓 5 张 4K 静帧（白昼 / 黄昏 / 深夜 / 小夜灯 / 顶灯；对应卧室 room 背景组），窗边书房 3 段 1080p 循环视频（白昼 / 午后 / 夜晚；对应客厅 livingroom 背景组）。
- **舞台**：PixiJS 铺满视口；背景轻微视差；点击地面可行走；鼠标移动带动视角。
- **化身**：公开默认模型「若叶温水」：表情切换（默认 / 脸红 / 星星眼 / 阴郁 / 吃 / 光环）、挥手动作、朝向翻转、按脚底位置缩放与柔和阴影；模型或 Live2D 运行时加载失败时回退到 SVG 占位。模型当前没有循环待机动作。
- **Live2D 运行时**：[untitled-pixi-live2d-engine](https://github.com/Untitled-Story/untitled-pixi-live2d-engine) 1.5.3 接入 PixiJS 8 原生渲染管线，官方 Cubism Core 5.1 随仓库提供；许可声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- **聊天**：右侧本地聊天面板；发消息会同时在化身头顶显示文字气泡；默认不连接服务器。
- **布局**：桌面与窄屏均有基础适配。

> **默认化身**：`content/avatars/ruoyewenshui/` 随仓库公开，采用[自定义有限许可](content/avatars/ruoyewenshui/LICENSE.md)，不适用 content 的 CC-BY-NC-SA 4.0；禁止单独再分发模型文件。运行时目录由 `pnpm assets:sync` 从源文件生成到 `apps/web/public/models/`（已 gitignore）。
>
> **预览背景**：背景图 / 视频为购买的本地素材，只放本地 `apps/web/public/media/`（已 gitignore），不随仓库分发；其公开分发授权仍待核对，当前不在仓库许可证覆盖范围内。此前用于测试的「大肥鱼」模型也只保存在本地，不入库。

## 协议与防滥用（草案）

用户协议、创作者授权、隐私政策和多人风险告知目前都是 **待律师审阅的内部草案**，尚未接入注册或上传流程：

- [法务文件索引](docs/legal/README.md)
- [用户协议](docs/legal/USER_AGREEMENT.md) · [创作者上传与授权协议](docs/legal/CREATOR_AGREEMENT.md) · [隐私政策](docs/legal/PRIVACY_POLICY.md) · [多人模式风险告知](docs/legal/MULTIPLAYER_RISK_NOTICE.md)
- [初始/默认化身授权清单](docs/legal/INITIAL_AVATAR_RIGHTS_CHECKLIST.md)：归档当前自有模型的权利文件、或后续物色额外默认模型时的授权谈判工具。
- [模型签发与水印方案](docs/WATERMARKING.md)：`copyId` 签发日志、不可见纹理水印、检测与证据流程的分阶段设计。

原则是：默认不允许模型二次分发；模型进入多人房间时必须向用户和上传者显著告知客户端提取风险；对用户不可见但已在协议中告知的水印只作为追责线索，不替代法律授权。

## 多人模式与服务端（设计，未实现）

- 官服使用本地账号与好友关系：邮箱 + 密码、服务端会话、好友码、Redis presence 和 WebSocket 推送；账号与好友不跨服，社区服可以开关这套模块。
- 大厅：选择客厅时优先进入人数最多的未满房间，也可指定编号；选择卧室时只自动匹配空房，已占用的卧室只能通过好友当前所在房间进入；没有空卧室时只能去好友卧室或客厅。
- 房间池：客厅与卧室按需实例化；配置上限为客厅 50 / 卧室 200，建议首个官服从 3 / 12 开始（待确认）。服务端不做渲染，LiveKit 只转发语音。
- 官方房间背景由官方客户端内置，服务器只下发场景键；社区服可用自己的背景包，房间不接收背景上传。完整规则、接口草案和容量假设见 [MULTIPLAYER.md](docs/MULTIPLAYER.md)。

## 技术栈

TypeScript 全栈 · Node.js 26 LTS · pnpm workspace · React + Vite + PixiJS + Live2D Cubism Core（原型使用 untitled-pixi-live2d-engine）· Electron · Fastify + WebSocket + MessagePack · LiveKit SFU · PostgreSQL + Redis · Docker Compose on Ubuntu 24.04。

## 本地运行

环境：Node.js 26 LTS（验证于 26.13.0）+ pnpm 12.23.0。

```bash
pnpm install
pnpm dev           # 自动同步运行时素材并启动 http://127.0.0.1:5173
```

- `pnpm dev` 与 `pnpm build` 会先运行 `pnpm assets:sync`。`assets:sync` 从 `../asset`（可用 `LHS_ASSET_DIR` 覆盖）复制背景素材，并把默认化身源文件转换为 ASCII 运行时路径；生成物写入已 gitignore 的 `apps/web/public/`。
- 背景素材不随仓库分发；缺失时页面仍可打开，背景退化为渐变。默认化身源文件随仓库提供；其运行时生成或加载失败时回退 SVG 占位。
- 背景映射在 `apps/web/src/scenes.ts` 与 `scripts/sync-assets.mjs`；默认化身映射在 `apps/web/avatar.config.json`，源文件位于 `content/avatars/ruoyewenshui/`。
- 校验：`pnpm typecheck`、`pnpm lint`、`pnpm build`。

## 仓库结构

```text
docs/                       产品、路线图、技术栈、架构、许可证、水印方案
docs/legal/                 用户/创作者协议、隐私政策、风险告知等草案
apps/web/                   Web 客户端骨架（React + PixiJS + Live2D 原型）
apps/desktop/               Electron 套壳（规划）
apps/server/                Node 中转服务（规划）
packages/protocol/          前后端共享协议与 schema（规划）
packages/world-format/      2.5D 世界包、气泡主题格式与校验（规划）
packages/avatar-runtime/    化身运行时接口 + Live2D 实现（规划）
content/avatars/            公开默认 Live2D 化身源文件（单独许可）
content/worlds/             官方示例世界（规划）
content/bubble-themes/      官方示例气泡主题（规划）
deploy/                     官服 Docker Compose、Nginx 等部署文件（规划）
```

## 文档

- [路线图与 TODO](docs/TODO.md)
- [架构设计](docs/ARCHITECTURE.md)
- [多人房间、账号与好友设计](docs/MULTIPLAYER.md)
- [技术栈与开发环境](docs/TECH_STACK.md)
- [部署与一键自托管](docs/DEPLOYMENT.md)
- [许可证与授权](docs/LICENSING.md)
- [法务文件草案](docs/legal/README.md)
- [模型签发与水印方案](docs/WATERMARKING.md)
- [第三方组件声明](THIRD_PARTY_NOTICES.md)

## 下一步

- 把当前预览场景收进 `world.json`：分层视差、前景遮挡、世界包校验。
- 补全 Live2D 原型：默认化身的待机动作、口型 / 眨眼 / 物理回归、12 个化身同屏性能压测（客厅上限，可按 16 留余量），并把运行时抽取到 `packages/avatar-runtime`。
- 搭最小 Fastify + WebSocket 服务：官服本地账号、好友与在线状态、客厅 / 卧室房间池和大厅匹配、房间状态同步，把本地聊天换成多人同步。
- 其余 P1 验证：语音、面捕、Electron 壳、气泡主题。
- 协议与技术草案定稿：补充运营者信息与保存期限，律师审阅法务文本；服务端上线前实现 `copyId` 签发记录、签名 manifest 与独立的风险告知确认。
- 核对背景素材的公开分发授权：确认原购买条款是否允许公开原始图片 / 视频；在取得明确许可前保持本地使用。加密传输不改变著作权授权。
- 归档默认化身「若叶温水」的原始权利文件与署名约定；如需更多初始/默认化身，再按[初始/默认化身授权清单](docs/legal/INITIAL_AVATAR_RIGHTS_CHECKLIST.md)物色。
