# apps

已创建：

- `web/` — React + Vite + PixiJS Web 客户端骨架：预览场景、可行走 Live2D 默认化身「若叶温水」（表情切换、挥手动作、加载失败回退占位）、本地聊天与文字气泡。语音、编辑器仍待接入。

规划中：

- `desktop/` — Electron 套壳（Windows / Linux），默认加载官方 Web 地址，支持切换服务器。
- `server/` — Node 中转服务：HTTP API、WebSocket 房间网关、LiveKit token、聊天与审核。
