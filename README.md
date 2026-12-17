<p align="center">
  <img width="100%" src="https://raw.githubusercontent.com/pddamq/antigravity-byok/main/docs/cover.png" alt="Antigravity BYOK · 安眠曲 — 你的模型，反重力的工具">
</p>

<h1 align="center">Antigravity BYOK · 安眠曲</h1>
<p align="center"><strong>用自己的 API，让反重力读代码、调工具、做任务。</strong></p>

<p align="center">
  <a href="#快速开始"><strong>安装与启动</strong></a> ·
  <a href="#模型配置">模型配置</a> ·
  <a href="https://github.com/pddamq/antigravity-byok/issues">反馈问题</a> ·
  <a href="https://github.com/pddamq/antigravity-byok/blob/main/README.en.md">English</a>
</p>
<p align="center">
  <a href="https://github.com/pddamq/antigravity-byok/tree/main"><img alt="主分支源码版本" src="https://img.shields.io/github/package-json/v/pddamq/antigravity-byok?label=source&amp;style=flat-square&amp;color=8065d8"></a>
  <a href="https://github.com/pddamq/antigravity-byok/releases/latest"><img alt="最新发行版" src="https://img.shields.io/github/v/release/pddamq/antigravity-byok?label=release&amp;style=flat-square&amp;color=4979bb"></a>
  <a href="https://github.com/pddamq/antigravity-byok/releases"><img alt="GitHub Release 附件累计下载量" src="https://img.shields.io/github/downloads/pddamq/antigravity-byok/total?style=flat-square&amp;color=358777"></a>
  <img alt="原生模式验证平台：Windows" src="https://img.shields.io/badge/tested_on-Windows-52526e?style=flat-square">
</p>

**安眠曲是 Antigravity IDE 的本地模型网关。** 把已有的 API Key、接口地址和模型 ID 存进控制台，就可以在新的反重力窗口里选择模型。你在原生 Agent 面板下任务，工具调用和权限确认仍由反重力处理。

> [!IMPORTANT]
> **v0.4.0 只做 API 接入。** 安眠曲负责配置和转发，不提供独立对话框。请在启动后的新窗口里使用反重力原生 Agent。旧的 v0.2.0 安装包不含网关。

## 网关负责什么？

- **管理接口。** 每个模型可以配置独立的 Base URL 和 API Key，支持获取模型列表或手填模型 ID。
- **按模型路由。** 启动时勾选要提供给反重力的模型。第一个勾选的模型带有「辅助任务」标记，未启用的模型不会被转给其他供应商。
- **启动原生窗口。** 新窗口使用独立的 IDE 设置，打开同一份本地项目，修改会直接写到原项目中。原窗口保留原来的登录和设置。

## 快速开始

### 1. 安装网关插件

已有 `安眠曲-0.4.0.vsix` 可直接安装。如果从源码构建，请使用 Git 和 Node.js 22，在终端运行：

```sh
git clone https://github.com/pddamq/antigravity-byok.git
cd antigravity-byok
npm ci
npm run package
```

在 Antigravity IDE 按 <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd>，执行 `Extensions: Install from VSIX...`，选择安装包。点击底部状态栏的 **安眠曲**，也可以运行命令 `安眠曲: 打开模型控制台`。升级时保留原扩展 ID，已保存的模型配置可以继续使用。

### 2. 连接一个模型

选择预设或填写[自定义地址](#模型配置)，输入密钥，点击 **获取列表**，选中模型后点 **保存并设为默认**。服务商不提供列表时，手填模型 ID 即可。

### 3. 试一次真正的工具调用

在主窗口勾选模型，确认「辅助任务」标记，点击 **启动原生窗口**。保留主窗口，在新窗口的 Antigravity 面板里新建对话、选模型，试试这条只读任务：

> 请读取当前项目的 package.json，列出实际存在的测试和打包命令。只读文件，不执行命令，也不修改代码。

如果打开的是本仓库，预期能看到原生文件读取记录，回答中应包含 `npm test` 和 `npm run package`。**看到模型列表只说明目录可用，成功读到文件并回答才验证了这次工具调用。**

用完后保存工作并退出新窗口，或在主窗口点 **停止网关** 中断转发。停止网关不会关闭编辑器。更改模型组合前，请先退出旧的原生窗口。

## 模型配置

**云端 API**　选择 OpenAI、DeepSeek 或 OpenRouter 预设，再填写对应密钥。其他服务选「自定义」，填写兼容 OpenAI Chat Completions 的 Base URL，例如 `https://api.example.com/v1`。远程地址需要直达的 HTTPS 接口。

**本机 Ollama**　启动 [Ollama](https://ollama.com/)，运行 `ollama list`。选择 Ollama 预设，地址保留 `http://127.0.0.1:11434/v1`，默认本机服务的密钥留空。模型 ID 必须与本机列表一致。

**原生 Agent**　勾选的模型 ID 不能重复。请确认模型和服务端都支持流式 `tools` / `tool_calls`。仅提供 Responses 或 Anthropic Messages 的接口需要先适配 Chat Completions。

## 一次请求经过哪里？

安眠曲使用 [Antigravity 网关配置](https://docs.cloud.google.com/gemini/enterprise/docs/ai-developer-tools/connect-enterprise-gateway)，无需修改 IDE 安装文件。以读取 `package.json` 为例：

1. **原生 Agent** 从本机网关获取已勾选的模型，把问题和可用工具发给选定模型。
2. **模型** 返回 `read_file` 调用。反重力按自己的权限设置处理请求，读取文件。
3. **本机网关** 把工具结果转发给同一模型，再把模型的流式回答传回原生面板。

网关只监听 `127.0.0.1`。新实例拿到临时连接凭据，服务商密钥由主窗口通过编辑器的 `SecretStorage` 保存。**网关在本机，不代表推理也在本机。** 远程服务可能收到提示词、代码、上下文和工具结果，并按你的账户计费。

## 使用边界与排错

<details>
<summary><strong>为什么没有「启动原生窗口」？</strong></summary>

请先保存至少一个模型并回到「模型管理」。需要本机独立版 Antigravity IDE 和可信工作区。请从主窗口启动，不要从远程开发窗口或已经启动的原生子窗口再次启动。管理员设置的网关策略优先。

</details>

<details>
<summary><strong>模型能列出来，但请求失败怎么办？</strong></summary>

控制台用 `GET /models` 获取列表。原生 Agent 发起推理时，网关转发 `POST /chat/completions`。`401` 检查密钥，`403` 检查模型权限，`404` 检查版本路径和模型 ID，`429` 检查配额或请求频率。

</details>

<details>
<summary><strong>为什么需要保留主窗口？</strong></summary>

网关运行在主窗口的扩展进程中。可以关闭控制台标签页，但退出或重载主窗口会中断转发。对话历史与工具权限由 Antigravity 管理。

</details>

## 验证与贡献

已在 Windows 上验证 Antigravity IDE 1.107.0 能向网关请求模型目录。另一次测试使用 `agy 1.5.32` 和**模拟上游**完成了模型选择、读取文件与结果回传。真实第三方 API 在图形界面中的完整工具调用仍待更多验证。

运行 `npm test` 执行回归测试。要加跑真实 `agy` 与本机模拟服务的联测，先在 PowerShell 设置 `$env:LULLABY_TEST_AGY = "$HOME\.gemini\bin\agy.exe"`。入口代码：[请求转发](https://github.com/pddamq/antigravity-byok/blob/main/src/gateway.ts) · [原生窗口](https://github.com/pddamq/antigravity-byok/blob/main/src/native.ts) · [回归测试](https://github.com/pddamq/antigravity-byok/tree/main/test)。

**你的模型通过了上面的只读任务吗？** [分享兼容性结果](https://github.com/pddamq/antigravity-byok/issues/new)，请注明系统、IDE 版本、模型 ID，以及工具是否实际执行。不要贴密钥、私人接口地址或项目源码。

<p align="center"><sub>安眠曲是独立开发的第三方项目，与 Google 无隶属关系。喜欢它的话，欢迎在 GitHub 上点一颗 Star。🌙</sub></p>
