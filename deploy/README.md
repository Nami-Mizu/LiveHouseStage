# deploy

官服与社区自托管部署文件（P2 阶段实现）。设计见 [docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md)。

计划包含：

- `bootstrap.sh`：全新 Ubuntu/Debian 一键初始化——安装 Docker/Compose、生成密钥与配置、拉取镜像、启动并做健康检查
- `update.sh`：备份、升级镜像、执行迁移、失败回滚
- `docker-compose.yml`：nginx、server、livekit、postgres、redis
- Nginx / LiveKit 配置模板与 TLS（Let's Encrypt 或本地自签）
- 数据库迁移、备份与恢复脚本
- `.env.example`（不含真实密钥）与版本锁文件
