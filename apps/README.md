# apps

规划中的应用（P1 spike 后创建各自 package）：

- `web/` — React + Vite Web 客户端：2.5D 场景、Live2D 化身、聊天、语音、编辑器。
- `desktop/` — Electron 套壳（Windows / Linux），默认加载官方 Web 地址，支持切换服务器。
- `server/` — Node 中转服务：HTTP API、WebSocket 房间网关、LiveKit token、聊天与审核。
