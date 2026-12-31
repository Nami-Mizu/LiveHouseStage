# apps

已创建：

- `web/` — React + Vite + PixiJS Web 客户端骨架：预览场景、可行走 Live2D 默认化身「若叶温水」（表情切换、挥手动作、加载失败回退占位）、本地聊天与文字气泡。语音、编辑器仍待接入。
- `server/` — 首版 Fastify + WebSocket 服务（进程内存储）：账号/session、好友/在线状态、客厅/卧室房间池与匹配、房间成员与聊天。Web 客户端、LiveKit/语音与持久化仍待接入；见 [server/README.md](server/README.md)。

规划中：

- `desktop/` — Electron 套壳（Windows / Linux），默认加载官方 Web 地址，支持切换服务器。
