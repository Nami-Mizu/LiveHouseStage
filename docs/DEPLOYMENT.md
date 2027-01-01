# 部署与一键自托管

状态：设计已定；`deploy/` 脚本、Compose、Nginx/LiveKit 模板与快速开始已提供（2026-12-31）。实际部署步骤、参数与当前限制以 [deploy/README.md](../deploy/README.md) 为准；Docker 全栈、全新服务器实测与 GHCR 发布流水线尚未完成。
目标：把仓库或发行包放到一台全新 Linux 服务器上，一条命令完成环境安装、配置生成、镜像拉取、启动与自检；自托管者不需要预先安装 Node、Docker，也不需要手工改配置。

## 1. 目标体验

从仓库首次部署（交互式）：

```bash
git clone https://github.com/Nami-Mizu/LiveHouseStage.git
cd LiveHouseStage
sudo ./deploy/bootstrap.sh
```

首次运行只问三件事：部署模式（公网域名 / 本地局域网）、域名与邮箱（公网模式）、数据目录。也可以用参数一次跑完：

```bash
sudo ./deploy/bootstrap.sh \
  --mode public --domain chat.example.com --email admin@example.com \
  --data-dir /var/lib/livehousestage
```

脚本完成后打印：

- Web 地址、普通用户注册方式（部署不创建管理员账号）
- 数据、日志、备份目录
- 需要放行的端口清单
- 后续升级命令

发行后还会提供不依赖 git 的方式：从 GitHub Release 下载带 SHA256 校验的发行包或 `bootstrap.sh`，直接 `sudo bash bootstrap.sh`。不推荐长期把 `curl | bash` 作为唯一入口。

两种模式：

| 模式 | 用途 | 访问方式 | HTTPS |
|---|---|---|---|
| `public` | 公网官服 / 社区服 | 域名（DNS 指向本机） | Let's Encrypt 自动签发与续期 |
| `local` | 本机 / 局域网测试 | localhost 或局域网 IP | 自签证书；localhost 可仅 HTTP |

桌面客户端（打包版）没有任何覆盖时默认连接内置官服 `http://203.135.99.141`，开发版连接本地 Web；用户可在登录页或设置页切换服务器。若正式官服实际使用 HTTPS 域名或其他地址，需要在打包时设置 `LHS_DESKTOP_WEB_URL`，或更新 `apps/desktop/src/config.ts` 中的 `OFFICIAL_WEB_URL`，并确保客户端的 scheme/host 与部署证书一致。公网部署本身仍要求 HTTPS（否则麦克风与 Secure Cookie 不可用）。

## 2. 脚本流程

`deploy/bootstrap.sh` 按以下顺序执行，任一步失败都立即停止并给出可执行的修复提示：

1. **预检**：系统（Ubuntu 22.04/24.04、Debian 12，x86_64/arm64）、root/sudo、内存与磁盘、80/443 端口占用、公网模式 DNS 解析、是否已有旧数据。
2. **安装必要环境**：缺少时从 Docker 官方 apt 仓库安装 Docker Engine 与 Compose 插件，启动并设置开机自启；同时补齐 `curl`、`ca-certificates`、`openssl`、`tar`、`gzip`。已有 Docker 时只检查版本，不重装。
3. **生成配置与密钥**：写入 `.env`、LiveKit 配置、Nginx 配置和 Compose 覆盖文件；随机生成数据库密码、Redis 密码、LiveKit API key/secret 等，权限设为 `600`。背景解密密钥 `LHS_ASSET_KEY` 必须与仓库内 `content/backgrounds` 密文配套：由发布方在加密阶段生成并安全导入服务器，不能在安装时随机生成；轮换时需用 `pnpm backgrounds:encrypt --force` 重新加密并同时发布密文与密钥。
4. **准备证书**：公网模式用 certbot 签发/续期；本地模式生成自签证书，并在浏览器安全提示中说明原因。
5. **准备镜像**：从 GHCR 拉取或按部署配置本地构建固定版本的 server、web 与配套镜像；第三方镜像同样锁定版本。GHCR 镜像发布流水线尚未接入。
6. **启动与迁移**：`docker compose up -d`，等待健康检查通过，并执行数据库迁移（服务启动时也会自动执行）。管理员创建与官方示例内容初始化尚未实现。
7. **收尾**：可选写入防火墙规则提示、备份定时任务；输出访问信息与日志位置。

幂等与安全要求：

- 重复执行不覆盖已有密钥、数据库和用户上传内容；已有安装走升级路径。
- 所有秘密只保存在服务器本地，不进 Git、不写入日志；`.env` 和证书权限最小化。
- PostgreSQL、Redis 不暴露到公网；公网只开放 80/443，以及 LiveKit 必需的 UDP/TURN 端口。
- 支持 `--dry-run`（只打印计划）、`--non-interactive`、`--version`（指定版本）、`--skip-pull`（离线/自定义镜像）等参数。
- 公网模式必须通过 HTTPS；`local` 模式也需提示：非 localhost 访问时，浏览器要求 HTTPS 才能使用麦克风/摄像头。
- 脚本不静默修改已有 Nginx/防火墙规则；需要时给出明确命令或经确认后执行。

## 3. 升级、备份与回滚

- `sudo ./deploy/update.sh --version X.Y.Z`：先备份数据库与配置，再拉取新镜像、执行迁移、重启并健康检查。
- 升级失败可回退到上一镜像版本；涉及破坏性迁移时先确认，不自动删除数据卷。
- 每日 PostgreSQL dump + 资产目录备份；初期落本机磁盘，后续可选对象存储。备份保留策略可配置。
- 版本号与镜像 tag 由 Release 固定，避免自托管者误用 `latest`。

## 4. 镜像发布

GitHub Actions 计划负责：

- lint / typecheck / test / build；
- 构建并推送 `ghcr.io/nami-mizu/livehousestage-server`、`ghcr.io/nami-mizu/livehousestage-web` 等镜像，按 semver 与 commit sha 打 tag；
- 生成 Release 发行包（含 `deploy/` 模板、`bootstrap.sh` 与校验文件）。

镜像公开可拉取，源码仍受 [LICENSING.md](LICENSING.md) 约束。这样社区服主只需一台装有 Docker 的 Linux 服务器，而不需要 Node/pnpm 构建链。

## 5. 安全与合规

- 无默认密码；当前没有管理员角色或默认管理员账号，普通用户通过 Web 注册。
- 容器以最小权限运行，限制网络与挂载；依赖镜像锁定版本。
- 自托管同样受 PolyForm Noncommercial 1.0.0 与 CC-BY-NC-SA 4.0 约束：不得用于商业用途；官服另受服务条款约束。
- 社区服需要清楚标注「非官方」并遵守商标与内容规范；相关细则待 P2 制定。

## 6. P2 交付状态

- [x] `deploy/bootstrap.sh`、`deploy/update.sh`、`deploy/backup.sh`、`deploy/restore.sh`
- [x] `deploy/docker-compose.yml`、`deploy/.env.example`、LiveKit/Nginx 模板
- [ ] GitHub Actions 镜像与 Release 发布流水线
- [x] 面向自托管者的快速开始、端口说明、升级/备份与故障排查文档（[deploy/README.md](../deploy/README.md)）
- [ ] 一条实际验证记录：全新 Ubuntu 24.04 云主机从零执行到可登录进房

脚本已通过 `bash -n` 与 `--dry-run`；本开发环境没有 Docker，完整容器栈与实际部署尚未实测。

## 7. 待定细节

- GHCR 镜像与包的具体命名、可见性。
- 是否支持 rootless Docker；初版按 root/sudo 设计。
- 管理员创建流程：随机密码 / 邮件邀请 / 首次访问引导。
- TURN/TLS 与 Nginx 443 的端口方案。
- 默认数据目录（建议 `/var/lib/livehousestage`）与备份目标。
- 是否对 Release 产物做签名，以及离线安装包的需求。
- 支持系统范围是否扩展到 Ubuntu 22.04；Windows Server 不在范围内。

非目标：Kubernetes、Windows 服务器、多节点一键部署、托管式 PaaS。详见 [TODO.md](TODO.md) 的 P2「官服与运维」。
