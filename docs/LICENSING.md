# 许可证与授权

状态：已定（2026-12-30；2026-12-31 增补默认化身例外、LiveKit 组件、合作画师署名与背景加密上传许可）
**最终方案：A — 代码与内容分轨——代码用 PolyForm Noncommercial 1.0.0，内容/资产用 CC-BY-NC-SA 4.0（默认化身等单独许可除外）。**
曾考虑整体走 CC-BY-NC，已否决，原因见第 2 节。

版权：除非另有说明，© 2026 Nami-Mizu 及 LiveHouseStage 贡献者。

## 1. 最终方案

| 范围 | 许可证 | 说明 |
|---|---|---|
| 代码（`apps/`、`packages/`） | PolyForm Noncommercial 1.0.0 | 源码可见、禁止商业使用；比 CC 更贴合软件；非 OSI 开源 |
| 美术、示例 Live2D 模型、世界、气泡主题、音频、文档 | CC-BY-NC-SA 4.0 | 署名 + 非商业 + 相同方式共享；`content/avatars/ruoyewenshui/` 与 `content/backgrounds/` 为单独许可例外，见 §3 |
| 官方服务 | 单独的 ToS / 隐私政策 / 社区准则 | 许可证替代不了服务条款 |
| 第三方代码 / 素材 / SDK | 各自原许可证 | 不得整体再许可为 CC-BY-NC |

许可证全文：
- 代码：[../LICENSE](../LICENSE)（PolyForm Noncommercial 1.0.0）
- 内容：[../content/LICENSE](../content/LICENSE)（CC-BY-NC-SA 4.0）
- 默认化身：[../content/avatars/ruoyewenshui/LICENSE.md](../content/avatars/ruoyewenshui/LICENSE.md)（自定义有限许可，非 CC-BY-NC-SA）
- 版权与 Required Notice：[../NOTICE](../NOTICE)

单一 CC-BY-NC 的替代方案已否决，原因见下文。

## 2. 为什么不建议代码用 CC-BY-NC

- Creative Commons 官方建议不要将 CC 许可用于软件。
- 缺少软件许可常见条款：专利授权、源代码/目标代码区分、链接与组合作品定义、反 DRM 条款等。
- 「非商业」在平台场景下边界模糊：捐赠、广告、付费装扮、场地租用、官服运营、社区服主机费……都容易产生争议。
- CC 不是 OSI 认可的开源许可，部分公司/贡献者会直接回避；GitHub 等平台会识别为 "Other"。
- 若未来要商业化或双许可：版权分散在贡献者手里时，必须有 CLA / DCO 才能合法重新授权。
- 与 MIT / Apache 依赖混用本身没问题，但项目整体无法作为一个标准开源项目被再分发。

## 3. 内容与资产

- 除单独标注许可的资产外，官方美术、模型、世界、气泡主题、音乐等采用 CC-BY-NC-SA 4.0：
  - 必须署名；不得商业使用；改编作品需同许可；不得用 DRM/TPM 限制他人权利。
  - 若希望更宽松：CC-BY-NC-4.0（不要求相同方式共享）。
- **默认化身（项目自有）**：`content/avatars/ruoyewenshui/` 由项目维护者公开，采用[自定义有限许可](../content/avatars/ruoyewenshui/LICENSE.md)：允许为 LiveHouseStage 及其非商业修改版本使用，禁止单独再分发模型文件。它不适用 CC-BY-NC-SA 4.0。原始买断 / 再许可文件与作者署名约定仍需归档。
- **Live2D 模型**：平台不拥有用户上传模型的版权；上传者必须确认拥有或获得允许在平台公开展示的授权；用户授予平台托管/展示/转码的有限许可；必须提供举报与下架流程。
- **字体**：只引入 OFL / Apache 2.0 / 自制等可再分发字体，并在主题包中附带许可文件；不要打包系统字体。
- **「Live2D」是 Live2D Inc. 的商标**：项目名 LiveHouseStage 已避开；宣传物料中不要暗示官方背书；按商标使用规范标注。
- **Cubism SDK**：SDK 源码/运行时受 Live2D 单独许可约束；发布前必须核对授权档位、营收门槛、署名要求；SDK 文件不能以本项目许可再许可，需列入第三方声明。
- **当前原型**：Web 端已随仓库放入官方 Cubism Core 5.1（`apps/web/public/vendor/live2dcubismcore.min.js`），文件头声明其为 Live2D 协议中的 “Redistributable Code”；该文件按 Live2D 单独许可使用，不在本项目许可范围内，详见 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。默认化身「若叶温水」源文件已在仓库内，按上述自定义许可使用；此前用过的测试模型「大肥鱼」仅本地保留。
- **模型 EULA**：不得转售/再分发付费或委托模型；平台只托管用户自己上传的模型。
- **卧室背景**：项目方确认已获许可，条件是先加密再上传/分发。当前 5 张卧室静帧已加密入库 `content/backgrounds/`；另有 4 张已授权卧室背景待文件补齐后按同一流程加密。原始图片和密钥不入库，不纳入 CC-BY-NC-SA 4.0 默认许可。
- **客厅背景（合作画师）**：4 张客厅背景插图由画师 **考拉Koala** 提供；项目方确认已获加密后上传/分发许可，现已加密入库 `content/backgrounds/`。界面与文档已署名；原始图片和密钥不入库，不纳入 CC-BY-NC-SA 4.0 默认许可。

## 4. 官方服务与商业化

- 许可证只约束代码/内容的复制与分发，不能替代服务条款。
- 官服若商业化（订阅、装扮、抽成等）：版权人需保留商用权利。建议 CLA（贡献者授予项目方更广许可），或项目方保留部分权利后对外发非商业许可（双许可）。
- 非商业许可不必然禁止项目方自己商业化（版权人可另授许可），但第三方贡献者需要同意，因此 CLA 很关键。
- 商业收入模式与非商业许可的边界建议找专业律师确认。

## 5. 仓库落地与待办

- [x] 根 `LICENSE`：PolyForm Noncommercial 1.0.0
- [x] `content/LICENSE`：CC-BY-NC-SA 4.0
- [x] `NOTICE`：版权与 PolyForm `Required Notice`
- [x] 默认化身「若叶温水」源文件与自定义许可（`content/avatars/ruoyewenshui/`，2026-12-31）
- [~] `THIRD_PARTY_NOTICES.md`：已列出当前 Web 原型的 Cubism Core、前端运行时、LiveKit 客户端/服务端 SDK 与服务端依赖；字体、模型来源随对应组件引入补充
- [ ] 归档「若叶温水」的原始买断 / 再许可凭证与作者署名约定
- [x] 核对购买背景素材的公开分发授权（项目方确认：先加密后上传；当前 5 张已加密入库，另 4 张已授权待补齐）
- [x] 与画师 考拉Koala 确认 4 张客厅背景的公开再分发范围（项目方确认：要求先加密；4 张已加密入库）
- [ ] 归档背景授权的书面/聊天凭证与版本记录，正式部署前复核
- [ ] 每个世界 / 气泡主题 / 模型声明自己的 license 字段
- [ ] CLA / DCO 文件（若开放贡献）
- [~] 官服 ToS、隐私政策、社区准则、侵权投诉流程（用户 / 创作者 / 隐私 / 风险告知已有草案，见 [legal/](legal/README.md)；社区准则与投诉流程待写）

> 以上为工程建议，不构成法律意见；涉及 Live2D 授权与商业化的部分以官方条款和专业律师意见为准。
