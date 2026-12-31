# apps

已创建：

- `web/` — React + Vite + PixiJS Web 客户端：已接入官服账号/大厅/好友/房间/聊天与 LiveKit 语音，包含个人中心、快捷操作页和浏览器本地通知；保留预览场景（背景密文由官服登录后解密下发）与 Live2D 默认化身「若叶温水」（表情切换、挥手动作、加载失败回退占位）。编辑器与 PTT/空间音频仍待接入。
- `server/` — 首版 Fastify + WebSocket 服务（进程内存储）：账号/session、好友/在线状态、客厅/卧室房间池与匹配、房间成员与聊天、昵称 24 小时限改、LiveKit token 签发与加密背景解密下发。本地 SFU 双客户端语音回归已通过；持久化与 LiveKit SFU 生产部署仍待完成；见 [server/README.md](server/README.md)。

规划中：

- `desktop/` — Electron 套壳（Windows / Linux），默认加载官方 Web 地址，支持切换服务器。
