# 第三方组件声明

本文件列出当前 Web 原型与服务端使用的第三方组件；Web 侧组件随仓库或构建产物分发，服务端依赖通过包管理器安装（不随仓库直接分发）。它们不因出现在本项目中而改变原许可，也不受本项目的 PolyForm Noncommercial 1.0.0（代码）或 CC-BY-NC-SA 4.0（内容）约束。其余尚未直接列入的传递依赖，以其各自包内的 LICENSE 文件为准。

## Live2D Cubism Core for Web

- **文件**：`apps/web/public/vendor/live2dcubismcore.min.js`
- **版权**：© 2019 Live2D Inc.
- **许可**：Live2D Proprietary Software License Agreement —— <https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_en.html>
- **来源**：Live2D 官方 Core 下载地址 <https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js>（2026-12-30 取得）。
- **说明**：文件头声明其为上述协议中的 “Redistributable Code”。它受 Live2D 单独许可约束，不得按本项目许可再许可；发布、商业化或面向最终用户分发前，需按 [docs/LICENSING.md](docs/LICENSING.md) 核对授权档位与署名要求。

## 前端运行时（均为 MIT License）

| 组件 | 版本 | 版权声明 | 项目地址 |
|---|---|---|---|
| untitled-pixi-live2d-engine | 1.5.3 | Copyright (c) 2026 GuangChen2333 | <https://github.com/Untitled-Story/untitled-pixi-live2d-engine> |
| PixiJS (`pixi.js`) | 8.24.0 | Copyright (c) 2013-2023 Mathew Groves, Chad Engler | <https://github.com/pixijs/pixijs> |
| React / React DOM | 19.3.1 | Copyright (c) Meta Platforms, Inc. and affiliates. | <https://github.com/facebook/react> |

### MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## LiveKit 组件（Apache License 2.0）

| 组件 | 版本 | 说明 | 项目地址 |
|---|---|---|---|
| `livekit-client` | 2.26.3 | Web 客户端语音连接、麦克风控制与同房间成员音量 | <https://github.com/livekit/client-sdk-js> |
| `livekit-server-sdk` | 2.21.0 | 服务端签发 LiveKit 房间 JWT | <https://github.com/livekit/server-sdk-js> |

以上组件适用 Apache License 2.0；完整文本见各包内 LICENSE，也可在 <https://www.apache.org/licenses/LICENSE-2.0> 查阅。分发包含这些组件的构建产物时应随附许可证文本；具体版权与署名以各包内 LICENSE / NOTICE 为准。

## 服务端依赖（除注明外均为 MIT License）

| 组件 | 版本 | 版权声明 | 项目地址 |
|---|---|---|---|
| fastify | 5.12.10 | Copyright (c) 2016-present The Fastify team | <https://github.com/fastify/fastify> |
| @fastify/cookie | 11.1.6 | Copyright (c) 2017-present The Fastify team | <https://github.com/fastify/fastify-cookie> |
| @fastify/websocket | 11.3.8 | Copyright (c) 2017-present The Fastify team | <https://github.com/fastify/fastify-websocket> |
| @node-rs/argon2 | 2.2.2 | Copyright (c) 2020-present LongYinan | <https://github.com/napi-rs/node-rs> |
| ws | 8.23.4 | Copyright (c) 2011 Einar Otto Stangvik; 2013 Arnout Kazemier and contributors; 2016 Luigi Pinca and contributors | <https://github.com/websockets/ws> |
| zod | 4.6.7 | Copyright (c) 2025 Colin McDonnell | <https://github.com/colinhacks/zod> |

以上 MIT 组件适用上文的 MIT License 文本。`@msgpack/msgpack` 使用 ISC License，见下。

### ISC License（@msgpack/msgpack 3.1.3）

Copyright 2019 The MessagePack Community.

Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

## 本地测试模型

此前用于验证的 Live2D 测试模型「大肥鱼」为购买素材，仅保存在本地 `asset/l2d/` 及其 gitignored 的 `apps/web/public/models/` 目录中，不随本仓库分发，也不属于本项目任何许可的授权范围。

## 项目自有默认化身

`content/avatars/ruoyewenshui/` 是项目维护者公开的默认 Live2D 化身「若叶温水」，不属于第三方组件。该模型采用[单独的自定义有限许可](content/avatars/ruoyewenshui/LICENSE.md)，不适用 content 的 CC-BY-NC-SA 4.0，禁止单独再分发模型文件。
