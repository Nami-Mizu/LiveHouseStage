# apps

已创建：

- `web/` — React + Vite + PixiJS Web 客户端骨架：预览场景、可行走占位化身、本地聊天与文字气泡。Live2D 运行时、语音、编辑器仍待接入。

规划中：

- `desktop/` — Electron 套壳（Windows / Linux），默认加载官方 Web 地址，支持切换服务器。
- `server/` — Node 中转服务：HTTP API、WebSocket 房间网关、LiveKit token、聊天与审核。
