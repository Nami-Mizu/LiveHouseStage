# apps

已创建：

- `web/` — React + Vite + PixiJS Web 客户端：已接入官服账号/大厅/好友/房间/聊天与 LiveKit 语音，支持邮箱验证、密码找回与个人中心账号状态；包含个人中心、快捷操作页和浏览器本地通知；保留预览场景（背景密文由官服登录后解密下发）与 Live2D 默认化身「若叶温水」（表情切换、挥手动作、加载失败回退占位）。个人中心「化身模型」可读取服务器 `content/avatars/custom` 目录并一键切换本地自定义模型（仅影响本机显示，选择保存在当前浏览器）；已支持 20 Hz 舞台位置/动作/表情同步、基于位置的空间音频与按服务器时间切换的房间背景；编辑器、PTT 等仍待接入。
- `server/` — 官服 Fastify + WebSocket 服务（PostgreSQL + Redis，本地可回退内存）：账号/session、邮箱验证与密码找回、昵称 24 小时限改、好友与在线状态、客厅/卧室房间池与匹配、房间成员与聊天、LiveKit token 签发、加密背景解密下发、按服务器时间切换场景（`room.scene`）、本地自定义化身模型目录扫描与鉴权读取，以及固定窗口限流。本地 SFU 双客户端语音回归已通过；部署脚本与模板已提供，Docker 全栈实际部署与真实多节点验证仍待完成；见 [server/README.md](server/README.md)。
- `desktop/` — Electron 套壳（Windows / Linux），打包版内置官服 `https://livehousestage.top`（开发版默认本地 `http://127.0.0.1:5173`），登录页与设置页支持输入其他服务器 IP/地址切换；最小权限窗口，远端页面仅获准打开受信任的本地服务器选择器；桌面壳已实机加载 Web 客户端验证，安装包验证待完成，见 [desktop/README.md](desktop/README.md)。
- 本地一键启动位于仓库根 `start.bat` / `start.ps1` / `start.sh`（内部调用 `scripts/start.mjs`），不传参数默认只启动 Web；可传 `all`、`server`、`web`、`desktop` 选择目标。
- 部署脚本与模板位于仓库根 [deploy/](../deploy/README.md)：Docker Compose、Nginx、LiveKit、证书与自托管脚本。
