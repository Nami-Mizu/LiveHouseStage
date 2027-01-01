# 自定义化身模型

把 Live2D 模型放在这个目录，登录后到「个人中心 → 化身模型」点击「刷新模型列表」即可读取并切换。

每个模型单独放在一个子目录里，子目录根级需要有一个 `model3.json`（或 `*.model3.json`）：

```text
content/avatars/custom/
├─ my-model/
│  ├─ model3.json
│  ├─ model.moc3
│  ├─ textures/…
│  └─ motions/…
└─ another-model/
   └─ another.model3.json
```

- 模型名称优先读取 `model3.json` 里的 `Name`，没有时使用子目录名称。
- 模型文件由服务端按需读取，浏览器/客户端不需要直接访问文件系统。
- 可用的模型目录可通过环境变量 `LHS_AVATAR_DIR` 覆盖，默认就是本目录。
- 模型文件不会提交到 Git（本目录只跟踪这份 README）。请自行确认模型的授权与使用范围。
- 模型选择只保存在当前浏览器，不会同步给房间里的其他人；其他玩家看到的仍是你本地的默认化身。
