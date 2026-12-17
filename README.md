<p align="center">
  <img src="https://raw.githubusercontent.com/pddamq/antigravity-byok/main/media/icon.png" width="76" alt="安眠曲">
</p>
<h1 align="center">Antigravity BYOK · 安眠曲</h1>
<p align="center">
  <strong>简体中文</strong> · <a href="https://github.com/pddamq/antigravity-byok/blob/main/README.en.md">English</a>
</p>
<p align="center">
  <strong>编辑器不用换，模型自己选。</strong><br>
  在反重力里用 DeepSeek 查 Bug，遇到想留在本机的代码，切到 Ollama 再问。
</p>
<p align="center">
  <a href="https://github.com/pddamq/antigravity-byok/releases/download/v0.2.0/lullaby-0.2.0.vsix"><img alt="下载 v0.2.0 侧栏插件" src="https://img.shields.io/badge/下载_VSIX-v0.2.0-7255cc?style=for-the-badge"></a>
  <a href="#快速上手"><img alt="快速上手" src="https://img.shields.io/badge/快速上手-282844?style=for-the-badge"></a>
  <a href="#原生-agent-预览"><img alt="原生 Agent 预览" src="https://img.shields.io/badge/原生_Agent-开发中-406b89?style=for-the-badge"></a>
</p>

**BYOK 就是 Bring Your Own Key。** 已经有 API 额度，或者本机跑着模型？把接口地址和模型 ID 填进安眠曲，就能在 Antigravity IDE 里选中代码、直接提问。

> **下载前先看这一行：** [v0.2.0 安装包](https://github.com/pddamq/antigravity-byok/releases/tag/v0.2.0)提供独立聊天侧栏。想让自选模型驱动反重力读文件、调工具？看[原生 Agent 预览](#原生-agent-预览)，这部分还没发布。

![安眠曲侧栏用法示意：选中两行代码，问模型为什么漏掉 Ada，再手动验证修复](https://raw.githubusercontent.com/pddamq/antigravity-byok/main/docs/demo.gif)

<p align="center"><sub>12 秒看懂侧栏用法 · 右键引用只填入草稿，你决定发什么、改什么。</sub></p>

## 快速上手

1. **安装。** [点击下载 VSIX](https://github.com/pddamq/antigravity-byok/releases/download/v0.2.0/lullaby-0.2.0.vsix)。在 Antigravity IDE 按 <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd>（macOS 用 <kbd>⌘</kbd> + <kbd>⇧</kbd> + <kbd>P</kbd>），执行 `Extensions: Install from VSIX...`，选中刚下载的文件。
2. **打开控制台。** 点击左侧月牙图标 → **控制台**。找不到入口时，直接在命令面板搜索 `安眠曲: 打开模型控制台`。
3. **连接模型。** 按下面任一种方式填写，点 **获取列表** 选择模型，或手填模型 ID。然后点 **保存并使用 → 打开对话**。

### 我有 API Key

选 **OpenAI、DeepSeek 或 OpenRouter**，插件会自动填入地址。把对应密钥填到 **API Key**。如果你用的是其他兼容 OpenAI Chat Completions 的服务，选 **自定义**，填写服务商给出的 Base URL，例如 `https://api.example.com/v1`。插件会自动拼接 `/chat/completions`。

### 我想用本地模型

启动 [Ollama](https://ollama.com/)，在终端运行 `ollama list`。如果列表为空，先下载一个模型，例如 `ollama pull qwen2.5-coder:7b`。回到控制台选 **Ollama**，保留 `http://127.0.0.1:11434/v1`，默认本机服务的密钥留空，模型 ID 填 `ollama list` 里显示的名称。

## 第一问：两行代码，两个错判

```js
const names = ['Ada', 'Lin'];
const has = name => !!names.indexOf(name);
```

选中这两行，右键点 **安眠曲: 引用选中代码提问**。在草稿里加上这句话，按 `Enter` 发送：

> 为什么名单里的 Ada 查不到，没在名单里的 Max 反而查到了？只改一行，再给我三个能抓住这个 Bug 的测试。

<details>
<summary>点开对答案，看看模型有没有说对</summary>

`indexOf` 返回位置。Ada 排在第一位，索引 `0` 转成布尔值是 `false`；Max 不在名单里，返回的 `-1` 转成布尔值却是 `true`。要判断有没有，直接用 `includes`。

```js
const names = ['Ada', 'Lin'];
const has = name => names.includes(name);
console.assert(has('Ada') === true);
console.assert(has('Lin') === true);
console.assert(has('Max') === false);
```

</details>

## 发送前，先看一眼模型名

**把鼠标悬停在聊天框底部的模型选择器上，就能看到这条消息会发往哪个地址。** 可以把云端和本地模型各存一份，随时切换。切换会清空对话历史；未发送的草稿仍在，发送前记得检查。

<details>
<summary>查看模型控制台截图和用量统计</summary>

![安眠曲模型控制台：服务商预设、接口地址、密钥、模型名称与本窗口用量](https://raw.githubusercontent.com/pddamq/antigravity-byok/main/docs/console.png)

控制台统计当前窗口的请求次数、平均首字耗时和服务商返回的 Token 用量。`—` 表示没有收到用量数据，不代表免费。

</details>

## 原生 Agent 预览

**开发中，尚未包含在 v0.2.0。** 侧栏里，你把代码发给模型；原生模式下，你可以把任务交给反重力，让它负责读文件、调工具、向你申请操作权限，模型推理由你选的接口完成。

当前原型用独立的 Antigravity IDE 窗口打开同一个本地项目。安眠曲通过 [Antigravity 网关协议](https://docs.cloud.google.com/gemini/enterprise/docs/ai-developer-tools/connect-enterprise-gateway)列出你勾选的模型，按模型 ID 把请求转发给对应服务。原窗口需要保持开启，新窗口的文件改动会直接反映到同一份项目里。它不会热切换当前窗口里的 Agent。

在 Windows 上，Antigravity IDE 1.107.0 已向网关请求模型目录。另一次测试中，`agy 1.5.32` 选中模型，执行了 `read_file` 并把结果回传给**模拟服务**。真实第三方 API 的完整图形界面对话仍待验证。模型需要支持流式工具调用，仅能返回聊天文本还不够。

[关注版本发布](https://github.com/pddamq/antigravity-byok/releases) · [说说你想用哪个模型完成什么任务](https://github.com/pddamq/antigravity-byok/issues/new)

## 常见问题

<details>
<summary><strong>我的代码和密钥会去哪儿？</strong></summary>

v0.2.0 侧栏会将本次输入（包括草稿里的代码）和最近 12 轮成功对话发给所选接口，不会自动附上整个仓库。对话只保留在内存中。模型配置和密钥保存在编辑器的 `SecretStorage`，更换 Base URL 后不会沿用旧地址的密钥。

远程服务的费用和数据处理规则由服务商决定。原生 Agent 还能发送工作区上下文和工具结果。网关运行在本机，不等于模型推理也在本机。

</details>

<details>
<summary><strong>为什么能获取模型列表，却不能聊天？反过来呢？</strong></summary>

获取列表用 `GET /models`，发送消息用 `POST /chat/completions`，并请求 `stream: true`。服务没有列表接口时，直接手填模型 ID。能看到模型名，也不代表当前密钥有调用权限。

远程服务请用直达的 HTTPS 地址，本机回环地址支持 HTTP。仅提供 Responses 或 Anthropic Messages 的接口需要先适配 Chat Completions。遇到 `401` 检查密钥，`403` 检查模型权限，`404` 检查版本路径和模型 ID，`429` 检查配额和请求频率。

</details>

<details>
<summary><strong>如何从源码构建已发布的侧栏版本？</strong></summary>

准备 Git 和 Node.js 22，然后执行：

```sh
git clone --branch v0.2.0 --depth 1 https://github.com/pddamq/antigravity-byok.git
cd antigravity-byok
npm ci
npm test
npm run package
```

VSIX 会生成在项目根目录。只想预览界面？编译后运行 `node test/preview.cjs`，打开终端显示的本机地址即可。

</details>

---

**你跑通了哪个模型？** [分享服务商、模型 ID 和使用场景](https://github.com/pddamq/antigravity-byok/issues/new)，请隐去密钥、私人地址和项目代码。如果安眠曲帮你少熬了一次夜，欢迎点一颗 ⭐，让更多人找到它。

安眠曲是独立开发的第三方插件，与 Google 无隶属关系，未经 Google 背书。
