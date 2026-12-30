# LiveHouseStage

**2.5D Live2D 虚拟社交空间** —— 不用 VR，浏览器或桌面端即开：用 Live2D 化身在可自定义的 2.5D 舞台里语音、文字、闲逛和办活动。

仓库：<https://github.com/Nami-Mizu/LiveHouseStage>

> 当前阶段：P1 技术验证 · 前端骨架可本地运行；Live2D 测试模型已接入，服务端与语音尚未接入。

## 已定方向

- **形态**：A（横版舞台 + 景深）为主，C（HD-2D：正交 3D 场景 + 2D 立牌）作为进阶模式。
- **项目名**：LiveHouseStage，短称 LHS。
- **客户端**：Web 为主；PC 客户端用 Electron 套壳。桌面端支持 Windows / Linux，macOS 暂不做（Web 版在 macOS 浏览器仍可用）。
- **服务端**：只做鉴权、房间状态中转、文字聊天和 WebRTC 信令，不做渲染；官服跑在公网 Ubuntu 上，并提供一键自托管脚本（P2），方便他人开非商业社区服。
- **聊天**：语音与文字都做；文字气泡、贴纸等主题资产支持自定义。
- **许可证**：代码 PolyForm Noncommercial 1.0.0，内容 CC-BY-NC-SA 4.0（已定，见 [LICENSING.md](docs/LICENSING.md)）。

## 当前骨架

已用本地素材搭起第一版可运行的 Web 骨架，并接入 Live2D 测试模型：

- **场景**：现代公寓 5 张 4K 静帧（白昼 / 黄昏 / 深夜 / 小夜灯 / 顶灯），窗边书房 3 段 1080p 循环视频（白昼 / 午后 / 夜晚）。
- **舞台**：PixiJS 铺满视口；背景轻微视差；点击地面可行走；鼠标移动带动视角。
- **化身**：已接入测试模型「大肥鱼」：待机动作、8 个表情切换（默认 / 脸红 / 爱心眼 / 圈圈眼 / 流冷汗 / 流泪 / ＞＜ / 黑框眼镜）、朝向翻转、按脚底位置缩放与柔和阴影；模型或 Live2D 运行时加载失败时回退到 SVG 占位。
- **Live2D 运行时**：[untitled-pixi-live2d-engine](https://github.com/Untitled-Story/untitled-pixi-live2d-engine) 1.5.3 接入 PixiJS 8 原生渲染管线，官方 Cubism Core 5.1 随仓库提供；许可声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- **聊天**：右侧本地聊天面板；发消息会同时在化身头顶显示文字气泡；默认不连接服务器。
- **布局**：桌面与窄屏均有基础适配。

> 背景图 / 视频与 Live2D 测试模型均为购买素材，只放本地 `apps/web/public/media/`、`apps/web/public/models/`（已 gitignore），不随仓库分发，也不在仓库许可证覆盖范围内。模型目录由 `avatar.config.json` 描述，并通过 `pnpm assets:sync` 生成。

## 技术栈

TypeScript 全栈 · Node.js 26 LTS · pnpm workspace · React + Vite + PixiJS + Live2D Cubism Core（原型使用 untitled-pixi-live2d-engine）· Electron · Fastify + WebSocket + MessagePack · LiveKit SFU · PostgreSQL + Redis · Docker Compose on Ubuntu 24.04。

## 本地运行

环境：Node.js 26 LTS（验证于 26.13.0）+ pnpm 12.23.0。

```bash
pnpm install
pnpm assets:sync   # 从 ../asset 同步背景素材与 Live2D 测试模型；也可用 LHS_ASSET_DIR 指定目录
pnpm dev           # http://127.0.0.1:5173
```

- 未同步素材时页面仍可打开：背景退化为渐变，Live2D 退化为 SVG 占位化身。
- 素材不随仓库分发；其他开发者需自备同名素材（或用 `LHS_ASSET_DIR` 指定位置）。背景映射在 `apps/web/src/scenes.ts` 与 `scripts/sync-assets.mjs`，Live2D 模型源路径与表情映射在 `apps/web/avatar.config.json`。
- 校验：`pnpm typecheck`、`pnpm lint`、`pnpm build`。

## 仓库结构

```text
docs/                       产品、路线图、技术栈、架构、许可证
apps/web/                   Web 客户端骨架（React + PixiJS + Live2D 原型）
apps/desktop/               Electron 套壳（规划）
apps/server/                Node 中转服务（规划）
packages/protocol/          前后端共享协议与 schema（规划）
packages/world-format/      2.5D 世界包、气泡主题格式与校验（规划）
packages/avatar-runtime/    化身运行时接口 + Live2D 实现（规划）
content/worlds/             官方示例世界（规划）
content/bubble-themes/      官方示例气泡主题（规划）
deploy/                     官服 Docker Compose、Nginx 等部署文件（规划）
```

## 文档

- [路线图与 TODO](docs/TODO.md)
- [架构设计](docs/ARCHITECTURE.md)
- [技术栈与开发环境](docs/TECH_STACK.md)
- [部署与一键自托管](docs/DEPLOYMENT.md)
- [许可证与授权](docs/LICENSING.md)
- [第三方组件声明](THIRD_PARTY_NOTICES.md)

## 下一步

- 把当前预览场景收进 `world.json`：分层视差、前景遮挡、世界包校验。
- 推进 Live2D 原型：口型 / 眨眼 / 物理回归、16 个化身同屏性能压测，并把运行时抽取到 `packages/avatar-runtime`。
- 最小 Fastify + WebSocket 房间服务，把本地聊天换成多人同步。
- 其余 P1 验证：语音、面捕、Electron 壳、气泡主题。
