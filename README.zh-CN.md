<p align="center">
  <img width="100%" src="https://raw.githubusercontent.com/pddamq/antigravity-byok/main/docs/cover.png" alt="Antigravity BYOK · 安眠曲 — 你的模型，反重力的工具">
</p>

<h1 align="center">Antigravity BYOK · 安眠曲</h1>
<p align="center"><strong>用自己的 API，让反重力读代码、调工具、做任务。</strong></p>

<p align="center">
  <a href="https://github.com/pddamq/antigravity-byok/releases/download/v0.8.3/antigravity-byok-0.8.3.vsix"><strong>下载 VSIX · v0.8.3</strong></a> ·
  <a href="#快速开始">安装与启动</a> ·
  <a href="#模型配置">模型配置</a> ·
  <a href="https://github.com/pddamq/antigravity-byok/issues">反馈问题</a> ·
  <a href="https://github.com/pddamq/antigravity-byok/blob/main/README.md">English</a>
</p>
<p align="center">
  <a href="https://github.com/pddamq/antigravity-byok/tree/main"><img alt="主分支源码版本" src="https://img.shields.io/github/package-json/v/pddamq/antigravity-byok?label=source&amp;style=flat-square&amp;color=8065d8"></a>
  <a href="https://github.com/pddamq/antigravity-byok/releases/latest"><img alt="最新发行版" src="https://img.shields.io/github/v/release/pddamq/antigravity-byok?label=release&amp;style=flat-square&amp;color=4979bb"></a>
  <a href="https://github.com/pddamq/antigravity-byok/releases"><img alt="GitHub Release 附件累计下载量" src="https://img.shields.io/github/downloads/pddamq/antigravity-byok/total?style=flat-square&amp;color=358777"></a>
  <img alt="原生模式验证平台：Windows" src="https://img.shields.io/badge/tested_on-Windows-52526e?style=flat-square">
</p>

**安眠曲是 Antigravity IDE 的本地模型网关。** 点左侧月牙，保存 API Key、接口地址和模型 ID，打开「本次使用自定义 API」即可在当前窗口的原生 Agent 面板选择模型。工具调用和权限确认仍由反重力处理。

> [!IMPORTANT]
> **v0.8.3 移除了切回官方时的重复刷新。** 如果面板空白或缺少最近的消息，先不要继续发送。保存工作，点击月牙 → **恢复官方服务**，确认后重启当前窗口的扩展宿主。无需另开 IDE，其他扩展和调试任务会短暂中断。

## 网关负责什么？

- **管理接口。** 每个模型可以配置独立的 Base URL 和 API Key，支持获取模型列表或手填模型 ID。
- **按模型路由。** 启动时勾选要提供给反重力的模型。第一个勾选的模型带有「辅助任务」标记，未启用的模型不会被转给其他供应商。
- **仅对当前工作区启用。** 开关启动本机 `agy` 后台服务，关闭后恢复原后端。其他工作区和全局登录设置保持不变。

## 快速开始

### 1. 安装网关插件

[直接下载 v0.8.3 安装包](https://github.com/pddamq/antigravity-byok/releases/download/v0.8.3/antigravity-byok-0.8.3.vsix) 或[查看更新说明](https://github.com/pddamq/antigravity-byok/releases/tag/v0.8.3)。可覆盖安装，保留已有模型配置。

<details>
<summary>使用 Git 和 Node.js 22.13+ 从源码构建</summary>

```sh
git clone --branch v0.8.3 --depth 1 https://github.com/pddamq/antigravity-byok.git
cd antigravity-byok
npm ci
npm run package
```

</details>

在 Antigravity IDE 的扩展面板点 **⋯ → 从 VSIX 安装**，选择安装包。打开本地项目，点左侧活动栏的**月牙图标**直接配置。原生 Agent 标题栏的月牙和底部状态栏的「安眠曲」都能打开大控制台。升级保留模型配置。

在侧栏或控制台点击 **检查更新**，可比较当前安装版本和 GitHub 最新正式版。每日自动检查默认关闭，可自行勾选。检测只请求公开发行信息，不发送 API Key、项目或对话。发现更新时可打开发布页，若有对应附件则可直接下载 VSIX。安装仍由你手动完成，不会自动替换或降级插件。

### 2. 连接一个模型

选择预设或填写[自定义地址](#模型配置)，确认 **接口协议**，输入密钥，点击 **获取列表**，选中模型后点 **保存并设为默认**。服务商不提供列表时，手填模型 ID 即可。

### 3. 启用前检测工具能力

点模型卡片的 **检测能力**，或开启网关时选择 **检测并启用**。仅检测未验证或缓存已过期的所选模型，也可以明确跳过。**获取列表** 只检查目录，不会发起推理。每个模型的检测最多发两次可能计费的请求，合计超时 30 秒。只发送临时随机值与模拟工具定义，不执行命令、不读项目文件、不发送对话。

- **Agent 可用**：两轮均返回 SSE；模型按要求调用模拟函数，并正确复述工具返回的随机确认码。
- **仅返回文本 / 工具验证未通过**：本次没有收到有效工具调用、正确的回传确认码或 SSE。单次失败不代表模型永久不支持。
- **检测异常**：查看 HTTP 错误码、网络或协议提示。未通过时会在切换前警告，只有明确选择「仍然启用」才继续。

通过结果保留 24 小时，其他结果保留 10 分钟。改动模型、地址、协议、密钥或输出上限后失效。可手动复测。首包和平均速率仅供参考，速率包含等待时间，依赖上游返回的 Token 用量。

### 4. 试一次真正的工具调用

勾选模型，确认「辅助任务」标记，打开 **本次使用自定义 API**。确认接口后等待状态栏显示「已连接」，在原生面板检查模型，试试这条只读任务：

> 请读取当前项目的 package.json，列出实际存在的测试和打包命令。只读文件，不执行命令，也不修改代码。

如果打开的是本仓库，预期能看到原生文件读取记录，回答中应包含 `npm test` 和 `npm run package`。**看到模型列表只说明目录可用，成功读到文件并回答才验证了这次工具调用。**

关闭开关后会恢复原后端地址。如代理期间转发过请求，可选择 **重启扩展宿主并恢复**，让本机官方后端重新读取已保存的对话；**仅切回** 不重启扩展，可能仍显示旧缓存，取消则保持原连接。启用期间会在工作区临时写入 `antigravity.serverUrl`（本机地址，不含密钥），请勿提交该字段。异常退出后，下次打开同一工作区会尝试恢复原值。

## 模型配置

**按服务商实际提供的接口选协议，不要只看模型名。** 例如，某个中转站通过 `/chat/completions` 提供 Claude，就选 Chat Completions。同一个工作区可以勾选不同协议的模型，但模型 ID 不能重复。

- **OpenAI Chat Completions**：请求 `/chat/completions`，使用 Bearer 鉴权，原样透传。旧配置、OpenAI、DeepSeek、OpenRouter 和 Ollama 预设默认使用此协议。
- **OpenAI Responses API**：点 **Responses**，对应 `https://api.openai.com/v1/responses`，使用 Bearer 鉴权。网关设置 `store: false`，把会话历史转为输入项。可设置「最大输出 Token」限制 `max_output_tokens`。
- **Anthropic Messages**：点 **Anthropic**，对应 `https://api.anthropic.com/v1/messages`，使用 `x-api-key` 和 `anthropic-version: 2023-06-01`。默认 `max_tokens` 上限为 8192，可在「最大输出 Token」中更改。

地址可填带版本号的根路径（例如 `https://api.example.com/v1`），也可以填与协议匹配的完整接口地址。远程服务必须使用直达的 HTTPS 接口。修改已有配置时先关闭网关，保存后再打开。

**本机 Ollama**　启动 [Ollama](https://ollama.com/)，运行 `ollama list`。选择 Ollama 预设，地址保留 `http://127.0.0.1:11434/v1`，默认本机服务的密钥留空。模型 ID 必须与本机列表一致。

**适配范围**　反重力仍通过本机 Chat Completions 网关连接。网关负责转换文本、图片输入、函数工具、并行调用、工具结果、SSE 和 JSON 回复。请选择支持流式函数调用的模型。暂不适配厂商托管工具、音频、Responses 云端会话和厂商专有推理轨迹。

## 一次请求经过哪里？

安眠曲使用 [Antigravity 网关配置](https://docs.cloud.google.com/gemini/enterprise/docs/ai-developer-tools/connect-enterprise-gateway)，无需修改 IDE 安装文件。以读取 `package.json` 为例：

1. **原生 Agent** 从本机网关获取已勾选的模型，把问题和可用工具发给选定模型。
2. **模型** 返回 `read_file` 调用。反重力按自己的权限设置处理请求，读取文件。
3. **本机网关** 把工具结果转发给同一模型，再把模型的流式回答传回原生面板。

网关只监听 `127.0.0.1`。后台 `agy` 拿到临时连接凭据，服务商密钥保存在编辑器的 `SecretStorage`。**网关在本机，不代表推理也在本机。** 远程服务可能收到提示词、代码、上下文和工具结果，并按你的账户计费。

## 使用边界与排错

<details>
<summary><strong>切回后列表里找不到对话怎么办？</strong></summary>

开关已关闭时，如果面板空白或消息不完整，先保存工作并点 **恢复官方服务**。只刷新面板不会清除常驻进程的会话缓存。重启扩展宿主后插件会尝试重开同一工作区的原会话，不重发消息。若没有选中目标对话，点 **找回对话**，按标题、时间或 ID 前缀选择。继续提问前请核对最近的消息和当前模型。

仅在可信本地工作区读取反重力的会话游标和本地索引，工作区书签只保存 ID，不复制聊天正文、不修改数据库。自动恢复依赖 IDE 的本地存储格式和内置 SQLite 支持，索引不可用时改用原生搜索。仅在云端保存或已删除的对话无法通过本地索引找回。强制关闭可能丢失未完成的输出。

</details>

<details>
<summary><strong>开关为什么不可用？</strong></summary>

请先保存至少一个模型并勾选。需要可信的本地项目、支持 `antigravity.serverUrl` 的原生扩展和 `~/.gemini/bin/agy.exe`。不支持远程工作区或已由 `ANTIGRAVITY_SERVER_URL` 固定的后端。管理员网关设置优先。

</details>

<details>
<summary><strong>模型能列出来，但请求失败怎么办？</strong></summary>

控制台用 `GET /models` 获取列表。推理请求使用所选协议对应的 POST 接口。`401` 检查密钥与鉴权方式，`403` 检查模型权限，`404` 检查协议、版本路径和模型 ID，`429` 检查配额或请求频率。

</details>

<details>
<summary><strong>如何确认恢复了之前的后端？</strong></summary>

关闭开关后原生面板会刷新。若恢复失败，请检查工作区设置中的 `antigravity.serverUrl`，恢复到切换前的值。关闭配置页本身不会关闭网关。

</details>

## 验证与贡献

已在 Windows 上验证 Antigravity IDE 1.107.0 能向网关请求模型目录。使用 `agy 1.5.32` 和**三种协议的模拟上游**分别完成了读取文件与结果回传。尚未使用真实供应商账户联测。

运行 `npm test` 执行回归测试。要加跑真实 `agy` 与本机模拟服务的联测，先在 PowerShell 设置 `$env:LULLABY_TEST_AGY = "$HOME\.gemini\bin\agy.exe"`。入口代码：[请求转发](https://github.com/pddamq/antigravity-byok/blob/main/src/gateway.ts) · [原生窗口](https://github.com/pddamq/antigravity-byok/blob/main/src/native.ts) · [回归测试](https://github.com/pddamq/antigravity-byok/tree/main/test)。

**你的模型通过了上面的只读任务吗？** [分享兼容性结果](https://github.com/pddamq/antigravity-byok/issues/new)，请注明系统、IDE 版本、模型 ID，以及工具是否实际执行。不要贴密钥、私人接口地址或项目源码。

<p align="center"><sub>安眠曲是独立开发的第三方项目，与 Google 无隶属关系。喜欢它的话，欢迎在 GitHub 上点一颗 Star。🌙</sub></p>
