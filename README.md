<h1 align="center">安眠曲 · Lullaby</h1>

<p align="center">
  <strong>选中那几行让你睡不着的代码，问问你自己的模型。</strong><br>
  在 Antigravity IDE 侧边栏用 DeepSeek、OpenAI、OpenRouter 或本机 Ollama，免去来回切窗口、贴代码。
</p>

<p align="center">
  <a href="https://github.com/pddamq/lullaby/releases/download/v0.2.0/lullaby-0.2.0.vsix"><strong>↓ 下载安眠曲 v0.2.0（VSIX）</strong></a>　·　
  <a href="#安装与连接">安装与连接</a>　·　
  <a href="#模型控制台">看控制台</a>　·　
  <a href="https://github.com/pddamq/lullaby/issues">反馈问题</a>
</p>

![安眠曲用法示意：选中两行 JavaScript，询问为什么 Ada 被漏掉、Max 却出现了，根据回复手动改用 includes](https://raw.githubusercontent.com/pddamq/lullaby/main/docs/demo.gif)

<p align="center"><sub>12 秒用法示意 · 示例回答用于演示，代码由你确认并修改。</sub></p>

## 安装与连接

1. **装插件。** [下载 VSIX](https://github.com/pddamq/lullaby/releases/download/v0.2.0/lullaby-0.2.0.vsix)，在 Antigravity IDE 按 `Ctrl + Shift + P`（macOS 用 `⌘ + ⇧ + P`），执行 `Extensions: Install from VSIX...`，选中刚下载的文件。
2. **选模型。** 点击左侧月牙图标 → **控制台**，按下面任一路径填写。找不到图标时，在命令面板运行 `安眠曲: 打开模型控制台`。
   - **已有 API Key**：点 OpenAI、DeepSeek 或 OpenRouter 预设，填入对应的密钥。用其他兼容服务时，选「自定义」，填写服务商提供的 Base URL，例如 `https://api.openai.com/v1`。
   - **想在本机运行**：先启动 [Ollama](https://ollama.com/)，确保 `ollama list` 中已有模型。点 Ollama 预设，地址为 `http://127.0.0.1:11434/v1`。默认本机服务的密钥留空即可。
3. **开始聊天。** 点 **获取列表** 选一个模型，或手填模型 ID。点击 **保存并使用 → 打开对话**。`Enter` 发送，`Shift + Enter` 换行。

> 安眠曲提供独立的聊天侧边栏，不替换 Antigravity 内置 Agent、代码补全或原生模型选择器。云端调用使用你自己的服务商账户和额度。

## 试试这两行代码

```js
const names = ['Ada', 'Lin'];
const has = n => !!names.indexOf(n);
```

选中这两行，右键点 **安眠曲: 引用选中代码提问**。代码会先放进草稿。补上这句话，再按发送：

> 为什么 `has('Ada')` 返回 `false`，`has('Max')` 反而返回 `true`？请用最小改动修好，再给我三个能覆盖边界的测试。

<details>
<summary>先猜一下，再展开看答案</summary>

`indexOf` 返回的是位置。Ada 在第一个位置，索引 `0` 转成布尔值是 `false`；找不到 Max 时返回 `-1`，转成布尔值却是 `true`。只判断是否存在时，直接用 `includes`。

```js
const names = ['Ada', 'Lin'];
const has = n => names.includes(n);
console.assert(has('Ada') === true);  // 第一个元素
console.assert(has('Lin') === true);  // 其余元素
console.assert(has('Max') === false); // 不存在
```

</details>

## 模型控制台

把常用的云端和本地模型分别保存好，之后在**聊天框底部**就能切换。切换时会清空对话上下文，上一段对话不会被带给下一个模型。

![安眠曲模型控制台：服务商预设、接口地址、密钥、模型列表和本窗口使用统计](https://raw.githubusercontent.com/pddamq/lullaby/main/docs/console.png)

- **想知道发给了谁？** 悬停在侧边栏的模型选择框上，查看当前接口地址。选中代码只会填入草稿，不会自动发送。
- **想知道等了多久？** 控制台显示本窗口的对话请求次数、平均首字耗时和累计 Token。仅统计服务返回的用量，`—` 表示没有上报，不代表免费。
- **想换个思路？** 流式回复可以随时停止，也可以一键复制。停止或失败的这一轮不会加入后续上下文。

## 常见问题

<details>
<summary><strong>代码和密钥会去哪儿？</strong></summary>

每次发送时，插件把本次输入（包括你保留在草稿里的代码）和最近 12 轮成功对话发给所选接口。插件不会自动附加整个仓库。会话仅保存在内存里，新建对话、切换模型或重载窗口即可清空。

配置和密钥通过编辑器的 `SecretStorage` 保存，不写进项目配置。更换 Base URL 后不会沿用原地址的密钥。使用云端模型时，数据也会按对应服务商的规则处理。

</details>

<details>
<summary><strong>能用自己的接口吗？为什么获取列表成功却没法聊天？</strong></summary>

安眠曲使用 OpenAI Chat Completions 协议。远程接口使用 HTTPS，本机回环地址可用 HTTP。填直达的 Base URL，不要把密钥写进 URL。

- **获取列表** 调用 `GET /models`，超时 20 秒。如果服务没提供这个接口，可直接手填模型 ID。
- **发送消息** 调用 `POST /chat/completions`，请求包含 `stream: true`，超时 180 秒。支持 SSE 文本流和标准 JSON 回复。仅提供 Responses 或 Anthropic Messages 的接口不能直接接入。
- `401` 检查密钥；`403` 检查模型权限；`404` 检查版本路径和模型 ID；`429` 检查配额和请求频率。

</details>

<details>
<summary><strong>用过 Orbit 0.1.0，需要重新配置吗？</strong></summary>

直接安装新版即可。安眠曲沿用 `local-tools.orbit-model-chat` 扩展 ID，能读取同一编辑器配置下的旧版模型设置。

</details>

<details>
<summary><strong>如何从源码运行测试、打包？</strong></summary>

使用 Node.js 22，在项目根目录执行：

```sh
npm ci
npm test
npm run package
```

安装包生成在项目根目录。只想看界面？编译后运行 `node test/preview.cjs`，打开终端给出的本机地址。预览使用模拟数据，不读取密钥，5 分钟后自动关闭。

</details>

---

**你最想接入哪个模型？** [告诉我们你的使用场景](https://github.com/pddamq/lullaby/issues/new)。反馈连接问题时，请附上插件版本、服务商和错误码，记得遮住密钥和私人代码。

如果安眠曲帮你早点收工，欢迎给项目点一颗 **Star**。晚安，明天见。🌙
