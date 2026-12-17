<p align="center">
  <img src="https://raw.githubusercontent.com/pddamq/antigravity-byok/main/media/icon.png" width="76" alt="Lullaby">
</p>
<h1 align="center">Antigravity BYOK</h1>
<p align="center">
  <a href="https://github.com/pddamq/antigravity-byok/blob/main/README.md">简体中文</a> · <strong>English</strong>
</p>
<p align="center">
  <strong>Keep your editor. Bring your own model.</strong><br>
  Ask DeepSeek about a bug, then switch to Ollama for code you want to keep on your machine.
</p>
<p align="center">
  <a href="https://github.com/pddamq/antigravity-byok/releases/download/v0.2.0/lullaby-0.2.0.vsix"><img alt="Download the v0.2.0 sidebar extension" src="https://img.shields.io/badge/Download_VSIX-v0.2.0-7255cc?style=for-the-badge"></a>
  <a href="#quick-start"><img alt="Quick start" src="https://img.shields.io/badge/Quick_start-282844?style=for-the-badge"></a>
  <a href="#native-agent-preview"><img alt="Native Agent preview" src="https://img.shields.io/badge/Native_Agent-Preview-406b89?style=for-the-badge"></a>
</p>

**Antigravity BYOK** (Bring Your Own Key) is an independent Antigravity IDE extension. Look for **安眠曲** (Lullaby) in the editor. The UI is in Chinese; the steps below use the exact button labels.

> **Which version do I need?** [v0.2.0](https://github.com/pddamq/antigravity-byok/releases/tag/v0.2.0) provides a separate chat sidebar. The [native Agent gateway](#native-agent-preview) is in development and isn't included in that download.

![Illustrated sidebar workflow: select JavaScript, ask why a name lookup fails, and review the suggested fix](https://raw.githubusercontent.com/pddamq/antigravity-byok/main/docs/demo.gif)

<p align="center"><sub>12-second illustration · You review the draft before sending and apply the fix yourself.</sub></p>

## Quick start

1. [Download the VSIX](https://github.com/pddamq/antigravity-byok/releases/download/v0.2.0/lullaby-0.2.0.vsix). In Antigravity IDE, open the Command Palette with <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd> (macOS: <kbd>⌘</kbd> + <kbd>⇧</kbd> + <kbd>P</kbd>). Run `Extensions: Install from VSIX...` and select the file.
2. Click the **crescent moon → 控制台** (dashboard), or run `安眠曲: 打开模型控制台` from the Command Palette.
3. Choose a connection below. Click **获取列表** (list models) or type the exact model ID, then **保存并使用** (save and use) → **打开对话** (open chat).

### Use an API key you already have

Pick **OpenAI**, **DeepSeek**, or **OpenRouter** to fill in the URL. Paste your key into **API Key**. For another OpenAI Chat Completions service, choose **自定义** (custom) and enter its base URL, such as `https://api.example.com/v1`. The extension appends `/chat/completions`.

### Use a local model without a cloud key

Start [Ollama](https://ollama.com/) and run `ollama list`. If the list is empty, download a model first, for example `ollama pull qwen2.5-coder:7b`. Choose **Ollama**, keep `http://127.0.0.1:11434/v1`, leave the key blank for a default local installation, and use the model name shown by `ollama list`.

## Try a bug you can verify

```js
const names = ['Ada', 'Lin'];
const has = name => !!names.indexOf(name);
```

Select both lines, right-click **安眠曲: 引用选中代码提问** (ask about the selection), and add this to the draft:

> Why does `has('Ada')` return false while `has('Max')` returns true? Give me a one-line fix and three tests that would catch this bug.

<details>
<summary>Check the answer</summary>

`indexOf` returns `0` for the first item and `-1` for a missing item. In JavaScript, `0` is falsy and `-1` is truthy. Use `includes` for a membership test.

```js
const names = ['Ada', 'Lin'];
const has = name => names.includes(name);
console.assert(has('Ada') === true);
console.assert(has('Lin') === true);
console.assert(has('Max') === false);
```

</details>

## One shortcut worth remembering

**Hover over the model picker before you send.** It shows the endpoint that will receive your next message. Save a cloud model and a local one, then switch at the bottom of the sidebar. Switching clears the conversation history. Check any unsent draft before sending it to a different provider.

<details>
<summary>See the model dashboard and usage counters</summary>

![Lullaby dashboard with provider presets, endpoint, API key, model ID and usage counters](https://raw.githubusercontent.com/pddamq/antigravity-byok/main/docs/console.png)

The dashboard counts requests in the current window and measures average time to first text. Token totals include only usage reported by the provider. A dash means no usage was reported, not that the request was free.

</details>

## Native Agent preview

**In development · not in v0.2.0.** The goal is to let Antigravity handle file reads, tool calls and permission prompts while your own API handles inference.

The prototype launches a separate Antigravity IDE window on the same local project. A loopback gateway lists the selected models and forwards requests by model ID using [Antigravity's gateway protocol](https://docs.cloud.google.com/gemini/enterprise/docs/ai-developer-tools/connect-enterprise-gateway). It doesn't hot-swap the Agent in your current window. The original window must stay open, and edits in the new window affect the same files.

On Windows, Antigravity IDE 1.107.0 requested the model catalog. In a separate test, `agy 1.5.32` selected a model and completed a `read_file` round trip against a **mock provider**. This does not establish end-to-end GUI compatibility with a live provider. Native mode needs streaming tool calls, not just text responses.

[Follow releases](https://github.com/pddamq/antigravity-byok/releases) · [Tell us which model and tool you want to use](https://github.com/pddamq/antigravity-byok/issues/new)

## Before you connect

<details>
<summary>What leaves my machine?</summary>

The v0.2.0 sidebar sends your message, including any code in the draft, and up to 12 previous successful turns to the selected endpoint. It doesn't attach the whole repository. Chat history is held in memory. Profiles and keys are saved through the editor's `SecretStorage`. Changing the base URL does not carry the old key over.

With a remote provider, its pricing and data policies apply. Native Agent mode can also send workspace context and tool results. A local gateway alone does not make inference local.

</details>

<details>
<summary>Why does listing models work but chat fail, or vice versa?</summary>

The sidebar calls `GET /models` to populate the picker and `POST /chat/completions` with `stream: true` for chat. You can enter the model ID manually if listing is unavailable. A successful listing doesn't prove that your key can use a particular model.

Use a direct HTTPS endpoint, or HTTP on loopback. Responses-only and Anthropic Messages-only endpoints need a Chat Completions adapter. For `401` check the key, `403` model access, `404` the base path and model ID, and `429` quota or rate limits.

</details>

<details>
<summary>Build the published sidebar from source</summary>

With Node.js 22 and Git installed:

```sh
git clone --branch v0.2.0 --depth 1 https://github.com/pddamq/antigravity-byok.git
cd antigravity-byok
npm ci
npm test
npm run package
```

The VSIX appears in the project root. For a UI-only preview, run `node test/preview.cjs` after compilation and open the local URL it prints.

</details>

---

**Found a model that works well?** [Share the provider, model ID and what you tried](https://github.com/pddamq/antigravity-byok/issues/new). Leave out keys, private URLs and proprietary code. If this saved you a late night, a ⭐ helps other developers find it.

Antigravity BYOK is an independent project, not affiliated with or endorsed by Google.
