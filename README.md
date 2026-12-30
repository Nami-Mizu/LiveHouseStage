# LiveHouseStage

**2.5D Live2D 虚拟社交空间** —— 不用 VR，浏览器或桌面端即开：用 Live2D 化身在可自定义的 2.5D 舞台里语音、文字、闲逛和办活动。

仓库：<https://github.com/Nami-Mizu/LiveHouseStage>

> 当前阶段：立项与方案设计（Pre-Alpha），仓库暂无可运行代码。

## 已定方向

- **形态**：A（横版舞台 + 景深）为主，C（HD-2D：正交 3D 场景 + 2D 立牌）作为进阶模式。
- **项目名**：LiveHouseStage，短称 LHS。
- **客户端**：Web 为主；PC 客户端用 Electron 套壳。桌面端支持 Windows / Linux，macOS 暂不做（Web 版在 macOS 浏览器仍可用）。
- **服务端**：只做鉴权、房间状态中转、文字聊天和 WebRTC 信令，不做渲染；官服跑在公网 Ubuntu 上，并提供一键自托管脚本（P2），方便他人开非商业社区服。
- **聊天**：语音与文字都做；文字气泡、贴纸等主题资产支持自定义。
- **许可证**：代码 PolyForm Noncommercial 1.0.0，内容 CC-BY-NC-SA 4.0（已定，见 [LICENSING.md](docs/LICENSING.md)）。

## 技术栈

TypeScript 全栈 · Node.js 26 LTS · pnpm workspace · React + Vite + PixiJS + Live2D Cubism SDK for Web · Electron · Fastify + WebSocket + MessagePack · LiveKit SFU · PostgreSQL + Redis · Docker Compose on Ubuntu 24.04。

## 仓库结构

```text
docs/                       产品、路线图、技术栈、架构、许可证
apps/web/                   Web 客户端（React + PixiJS + Live2D）
apps/desktop/               Electron 套壳（Windows / Linux）
apps/server/                Node 中转服务（HTTP API + WebSocket + LiveKit token）
packages/protocol/          前后端共享协议与 schema
packages/world-format/      2.5D 世界包、气泡主题格式与校验
packages/avatar-runtime/    化身运行时接口 + Live2D 实现
content/worlds/             官方示例世界
content/bubble-themes/      官方示例气泡主题
deploy/                     官服 Docker Compose、Nginx 等部署文件
```

## 文档

- [路线图与 TODO](docs/TODO.md)
- [架构设计](docs/ARCHITECTURE.md)
- [技术栈与开发环境](docs/TECH_STACK.md)
- [部署与一键自托管](docs/DEPLOYMENT.md)
- [许可证与授权](docs/LICENSING.md)

## 下一步

P1 技术验证：Live2D × PixiJS 合成、状态中转、语音、面捕、Electron 壳、气泡主题、世界格式。
