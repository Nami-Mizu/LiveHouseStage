# backgrounds

本目录保存已获授权并加密的官方房间背景密文（AES-256-GCM）以及 `manifest.json`：

- 客厅 4 张（合作画师 考拉Koala 提供）
- 卧室 5 张（购买素材；另有 4 张已授权卧室背景待补齐）

原始图片和 `LHS_ASSET_KEY` 不入库。使用仓库内密文时必须配置加密时的同一把密钥；换钥需用原图重新加密并同时替换密文。官服在登录后通过 `/api/backgrounds/:filename` 解密下发；未配置密钥或素材不可用时，客户端回退渐变。

授权与署名见 [docs/LICENSING.md](../../docs/LICENSING.md)。这些背景不适用 `content/` 的 CC-BY-NC-SA 4.0 默认许可，应按原权利人许可使用。
