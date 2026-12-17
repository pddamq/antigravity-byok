# 安眠曲

在 Antigravity IDE 的独立侧边栏使用兼容 OpenAI Chat Completions 的模型。它不修改内置 Agent、补全或模型选择器。

## 安装与连接

1. 在 Antigravity IDE 按 `Ctrl+Shift+P`，选择 `Extensions: Install from VSIX...`，打开 `安眠曲-0.2.0.vsix`。
2. 点击活动栏的月牙图标，再点「控制台」，或运行命令 `安眠曲: 打开模型控制台`。
3. 填服务商的 Base URL（如 `https://api.openai.com/v1`）和 API Key。本机 Ollama 一般使用 `http://127.0.0.1:11434/v1`，无鉴权可留空。不要把 Key 写进 URL。
4. 点击“获取列表”选择模型，或手填服务商的模型 ID。列表请求是 `GET /models`，部分兼容接口只支持聊天，遇到这种情况直接手填。
5. 点击「保存并使用」，再点「打开对话」。Enter 发送，Shift+Enter 换行。右键选中的代码可以插入草稿，只有点发送或按 Enter 才会发送内容。

## 行为和限制

- 控制台可添加、编辑、切换或删除多个配置，侧边栏底部可快速切换。所有配置保存在编辑器 SecretStorage，沿用原扩展 ID 以兼容 Orbit 0.1.0。更换 Base URL 不会沿用旧地址的密钥。远程服务须使用 HTTPS，接口须为直达地址，不跟随重定向。
- 控制台显示本窗口请求次数、成功请求的平均首字耗时和服务上报的 Token 总数。服务未上报用量时显示「—」。获取列表只测试 `/models`，不代表已验证聊天权限。
- 聊天请求会向所选服务发送本次输入和最近 12 轮成功对话，使用 `POST /chat/completions` 和 `stream: true`。支持 SSE 文本和返回标准 JSON 的服务，不支持仅提供 Responses 或 Anthropic Messages 的接口。
- 仅在内存中保存会话，重载窗口、修改模型/地址/密钥或点击新对话会清空上下文。停止或失败的回答不加入后续请求。回复按纯文本显示，不执行模型返回的 HTML 或命令。
- 模型列表超时 20 秒，对话超时 180 秒。HTTP 401 检查密钥，404 检查版本路径和模型，429 检查配额或重试间隔。

## 从源码构建（Node.js 22）

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run package
```
