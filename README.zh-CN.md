<p align="center">
  <img width="100%" src="https://raw.githubusercontent.com/pddamq/antigravity-byok/main/docs/cover.png" alt="Antigravity BYOK · 安眠曲 — 你的模型，反重力的工具">
</p>

<h1 align="center">Antigravity BYOK · 安眠曲</h1>
<p align="center"><strong>用自己的 API，让反重力读代码、调工具、做任务。</strong></p>

<p align="center">
  <a href="https://github.com/pddamq/antigravity-byok/releases"><strong>下载版本</strong></a> ·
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
> **v0.6.0 在开启和关闭自定义 API 时都会尝试重新打开原对话。** 请先等当前任务完成。如果旧模型不可用，在原对话中选择可用模型。继续发送时，新服务可能收到之前的对话上下文。

## 网关负责什么？

- **管理接口。** 每个模型可以配置独立的 Base URL 和 API Key，支持获取模型列表或手填模型 ID。
- **按模型路由。** 启动时勾选要提供给反重力的模型。第一个勾选的模型带有「辅助任务」标记，未启用的模型不会被转给其他供应商。
- **仅对当前工作区启用。** 开关启动本机 `agy` 后台服务，关闭后恢复原后端。其他工作区和全局登录设置保持不变。

## 快速开始

### 1. 安装网关插件

在 [Releases](https://github.com/pddamq/antigravity-byok/releases) 下载 VSIX。若安装包仍是 v0.5.0，请从 `main` 构建带有会话恢复功能的新版。

<details>
<summary>使用 Git 和 Node.js 22.13+ 从源码构建</summary>

```sh
git clone --depth 1 https://github.com/pddamq/antigravity-byok.git
cd antigravity-byok
npm ci
npm run package
```

</details>

在 Antigravity IDE 的扩展面板点 **⋯ → 从 VSIX 安装**，选择安装包。打开本地项目，点左侧活动栏的**月牙图标**直接配置。原生 Agent 标题栏的月牙和底部状态栏的「安眠曲」都能打开大控制台。升级保留模型配置。

### 2. 连接一个模型

选择预设或填写[自定义地址](#模型配置)，输入密钥，点击 **获取列表**，选中模型后点 **保存并设为默认**。服务商不提供列表时，手填模型 ID 即可。

### 3. 试一次真正的工具调用

勾选模型，确认「辅助任务」标记，打开 **本次使用自定义 API**。确认接口后等待状态栏显示「已连接」，在原生面板检查模型，试试这条只读任务：

> 请读取当前项目的 package.json，列出实际存在的测试和打包命令。只读文件，不执行命令，也不修改代码。

如果打开的是本仓库，预期能看到原生文件读取记录，回答中应包含 `npm test` 和 `npm run package`。**看到模型列表只说明目录可用，成功读到文件并回答才验证了这次工具调用。**

用完后关闭开关即可恢复。更改模型组合时先关开关，改好再打开。启用期间会在工作区设置中临时写入 `antigravity.serverUrl`（本机地址，不含密钥），请勿提交该字段。异常退出后，下次打开同一工作区会尝试恢复原值。

## 模型配置

**云端 API**　选择 OpenAI、DeepSeek 或 OpenRouter 预设，再填写对应密钥。其他服务选「自定义」，填写兼容 OpenAI Chat Completions 的 Base URL，例如 `https://api.example.com/v1`。远程地址需要直达的 HTTPS 接口。

**本机 Ollama**　启动 [Ollama](https://ollama.com/)，运行 `ollama list`。选择 Ollama 预设，地址保留 `http://127.0.0.1:11434/v1`，默认本机服务的密钥留空。模型 ID 必须与本机列表一致。

**原生 Agent**　勾选的模型 ID 不能重复。请确认模型和服务端都支持流式 `tools` / `tool_calls`。仅提供 Responses 或 Anthropic Messages 的接口需要先适配 Chat Completions。

## 一次请求经过哪里？

安眠曲使用 [Antigravity 网关配置](https://docs.cloud.google.com/gemini/enterprise/docs/ai-developer-tools/connect-enterprise-gateway)，无需修改 IDE 安装文件。以读取 `package.json` 为例：

1. **原生 Agent** 从本机网关获取已勾选的模型，把问题和可用工具发给选定模型。
2. **模型** 返回 `read_file` 调用。反重力按自己的权限设置处理请求，读取文件。
3. **本机网关** 把工具结果转发给同一模型，再把模型的流式回答传回原生面板。

网关只监听 `127.0.0.1`。后台 `agy` 拿到临时连接凭据，服务商密钥保存在编辑器的 `SecretStorage`。**网关在本机，不代表推理也在本机。** 远程服务可能收到提示词、代码、上下文和工具结果，并按你的账户计费。

## 使用边界与排错

<details>
<summary><strong>切回后列表里找不到对话怎么办？</strong></summary>

点击左侧月牙 → **找回对话**，按标题、时间或 ID 前缀选择。安眠曲会请求原生面板打开这条会话，不另建聊天、不自动重发消息。继续提问前，请确认所选模型在当前后端可用。

仅在可信本地工作区读取反重力的会话游标和本地索引，工作区书签只保存 ID，不复制聊天正文、不修改数据库。自动恢复依赖 IDE 的本地存储格式和内置 SQLite 支持，索引不可用时改用原生搜索。仅在云端保存或已删除的对话无法通过本地索引找回。强制关闭可能丢失未完成的输出。

</details>

<details>
<summary><strong>开关为什么不可用？</strong></summary>

请先保存至少一个模型并勾选。需要可信的本地项目、支持 `antigravity.serverUrl` 的原生扩展和 `~/.gemini/bin/agy.exe`。不支持远程工作区或已由 `ANTIGRAVITY_SERVER_URL` 固定的后端。管理员网关设置优先。

</details>

<details>
<summary><strong>模型能列出来，但请求失败怎么办？</strong></summary>

控制台用 `GET /models` 获取列表。原生 Agent 发起推理时，网关转发 `POST /chat/completions`。`401` 检查密钥，`403` 检查模型权限，`404` 检查版本路径和模型 ID，`429` 检查配额或请求频率。

</details>

<details>
<summary><strong>如何确认恢复了之前的后端？</strong></summary>

关闭开关后原生面板会刷新。若恢复失败，请检查工作区设置中的 `antigravity.serverUrl`，恢复到切换前的值。关闭配置页本身不会关闭网关。

</details>

## 验证与贡献

已在 Windows 上验证 Antigravity IDE 1.107.0 能向网关请求模型目录。另一次测试使用 `agy 1.5.32` 和**模拟上游**完成了模型选择、读取文件与结果回传。真实第三方 API 在图形界面中的完整工具调用仍待更多验证。

运行 `npm test` 执行回归测试。要加跑真实 `agy` 与本机模拟服务的联测，先在 PowerShell 设置 `$env:LULLABY_TEST_AGY = "$HOME\.gemini\bin\agy.exe"`。入口代码：[请求转发](https://github.com/pddamq/antigravity-byok/blob/main/src/gateway.ts) · [原生窗口](https://github.com/pddamq/antigravity-byok/blob/main/src/native.ts) · [回归测试](https://github.com/pddamq/antigravity-byok/tree/main/test)。

**你的模型通过了上面的只读任务吗？** [分享兼容性结果](https://github.com/pddamq/antigravity-byok/issues/new)，请注明系统、IDE 版本、模型 ID，以及工具是否实际执行。不要贴密钥、私人接口地址或项目源码。

<p align="center"><sub>安眠曲是独立开发的第三方项目，与 Google 无隶属关系。喜欢它的话，欢迎在 GitHub 上点一颗 Star。🌙</sub></p>
