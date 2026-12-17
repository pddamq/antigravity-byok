<p align="center">
  <img width="100%" src="https://raw.githubusercontent.com/pddamq/antigravity-byok/main/docs/cover.png" alt="Antigravity BYOK · Lullaby — Your models. Antigravity’s tools.">
</p>

<h1 align="center">Antigravity BYOK · Lullaby</h1>
<p align="center"><strong>Bring your own API key. Let Antigravity handle the tools.</strong></p>

<p align="center">
  <a href="#quick-start"><strong>Build for the native Agent</strong></a> ·
  <a href="https://github.com/pddamq/antigravity-byok/releases/download/v0.2.0/lullaby-0.2.0.vsix">Download sidebar only</a> ·
  <a href="#connect-a-model">Model setup</a> ·
  <a href="https://github.com/pddamq/antigravity-byok/issues">Issues</a> ·
  <a href="https://github.com/pddamq/antigravity-byok/blob/main/README.md">简体中文</a>
</p>
<p align="center">
  <a href="https://github.com/pddamq/antigravity-byok/tree/main"><img alt="Source version" src="https://img.shields.io/github/package-json/v/pddamq/antigravity-byok?label=source&amp;style=flat-square&amp;color=8065d8"></a>
  <a href="https://github.com/pddamq/antigravity-byok/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/pddamq/antigravity-byok?label=release&amp;style=flat-square&amp;color=4979bb"></a>
  <a href="https://github.com/pddamq/antigravity-byok/releases"><img alt="Total GitHub release asset downloads" src="https://img.shields.io/github/downloads/pddamq/antigravity-byok/total?style=flat-square&amp;color=358777"></a>
  <img alt="Native mode tested on Windows" src="https://img.shields.io/badge/tested_on-Windows-52526e?style=flat-square">
</p>

**Lullaby is a local model gateway for Antigravity IDE.** Save an endpoint, API key and model ID, then choose that model in a separate Antigravity window. Your provider runs inference. Antigravity handles the conversation, tool calls and permission prompts.

> [!IMPORTANT]
> **For the native Agent, build v0.3.1 from `main`.** The [v0.2.0 release](https://github.com/pddamq/antigravity-byok/releases/tag/v0.2.0) is a standalone chat sidebar only. Both versions appear as **安眠曲** in the editor. The UI is in Chinese, so the steps below include the exact labels.

## One model library, two ways to work

- **Give the Agent a task.** Choose which models to expose and open a native window. It uses separate IDE settings but opens the same local project. Edits affect your actual files. Your original window keeps its sign-in and settings.
- **Ask about a selection.** Right-click **安眠曲: 引用选中代码提问** to put selected code into an editable draft. The sidebar streams replies and lets you stop or copy them.
- **Choose where each request goes.** Save profiles for different providers. The gateway routes by model ID and marks the first model you check for auxiliary tasks. An unknown model ID produces an error instead of silently falling back to another provider.

![Illustrated sidebar workflow: select JavaScript, ask about a failed name lookup, then check the suggested fix](https://raw.githubusercontent.com/pddamq/antigravity-byok/main/docs/demo.gif)
<p align="center"><sub>12-second sidebar illustration. You apply the fix yourself; this is not a recording of native Agent edits.</sub></p>

## Quick start

### 1. Install the version you need

For the **native Agent**, install Git and Node.js 22, then run:

```sh
git clone https://github.com/pddamq/antigravity-byok.git
cd antigravity-byok
npm ci
npm run package
```

The package is `安眠曲-0.3.1.vsix` in the project root. For **sidebar chat only**, skip the build and [download v0.2.0](https://github.com/pddamq/antigravity-byok/releases/download/v0.2.0/lullaby-0.2.0.vsix).

In Antigravity IDE, press <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd>, run `Extensions: Install from VSIX...` and select the file. Click the crescent moon → **控制台** (dashboard), or run `安眠曲: 打开模型控制台` from the Command Palette.

### 2. Save a model

Pick a preset or [enter a custom endpoint](#connect-a-model). Add your key, click **获取列表** (list models), select a model and click **保存并使用** (save and use). If your provider doesn't expose a catalog, type the model ID manually.

### 3. Verify a tool call

Check the models you want, review the **辅助任务** (auxiliary tasks) label, and click **启动原生窗口** (launch native window). Leave the original window open. In the new window, start an Antigravity conversation, select a model and try this read-only task:

> Read this project's package.json. Tell me which commands run the tests and build the extension. Don't run any commands or change any files.

In this repository, look for a file read in the Agent's activity and `npm test` and `npm run package` in the answer. **A model appearing in the picker verifies discovery. A file read followed by an answer verifies a tool round trip.**

Save your work and exit the new instance when you're done. **停止网关** (stop gateway) in the original window cuts off forwarding without closing the editor. Close the old native window before changing the model selection and launching again.

## Connect a model

**Hosted API.** Select OpenAI, DeepSeek or OpenRouter and enter the corresponding key. For a different OpenAI Chat Completions service, choose **自定义** (custom) and enter a base URL such as `https://api.example.com/v1`. Remote endpoints require HTTPS and must not redirect.

**Local Ollama.** Start [Ollama](https://ollama.com/) and run `ollama list`. Select the Ollama preset, keep `http://127.0.0.1:11434/v1`, and enter the exact local model name. A default local installation needs no key.

**Native Agent requirements.** Select distinct model IDs. Both the model and endpoint must support streaming `tools` and `tool_calls`. Text-only models can still work in the sidebar. Responses-only or Anthropic Messages-only services need a Chat Completions adapter.

<p align="center">
  <img width="700" src="https://raw.githubusercontent.com/pddamq/antigravity-byok/main/docs/console.png" alt="Lullaby v0.2.0 dashboard showing provider presets, base URL, key and model ID">
  <br><sub>Model setup in v0.2.0. In v0.3.1, saving a model also reveals the native window controls.</sub>
</p>

## Where does a request go?

Lullaby uses [Antigravity's gateway configuration](https://docs.cloud.google.com/gemini/enterprise/docs/ai-developer-tools/connect-enterprise-gateway) without patching the IDE. Here's what happens when you ask about `package.json`:

1. **Antigravity** fetches the enabled models from the local gateway and sends the prompt and available tools to the selected model.
2. **The model** requests `read_file`. Antigravity applies its permission settings and reads the file.
3. **The gateway** sends the tool result back to that model and streams the reply to the native panel.

The gateway listens on `127.0.0.1` only. The new instance gets a temporary credential. The original extension keeps provider keys in the editor's `SecretStorage`. **A local gateway doesn't make remote inference local.** Your provider may receive prompts, code, context and tool results, and may bill your account.

## Troubleshooting

<details>
<summary><strong>Why can't I find the native launch button?</strong></summary>

Check that you installed v0.3.1 and saved at least one model. Use a trusted local workspace in the standalone Antigravity IDE. Launch from the original window, not a remote session or an existing gateway window. Administrator gateway settings take precedence.

</details>

<details>
<summary><strong>The model is listed. Why does chat fail?</strong></summary>

Discovery calls `GET /models`; inference calls `POST /chat/completions`. For `401`, check the key; `403`, model access; `404`, base path and model ID; `429`, quota or rate limits. If chat works but tools don't, try the read-only task above to check whether the endpoint returns tool calls.

</details>

<details>
<summary><strong>What happens to drafts, history and usage counters?</strong></summary>

The sidebar sends your current message and up to 12 previous successful turns. Switching models clears history but keeps the unsent draft. Hover over the picker to verify the destination before sending. The dashboard's time to first text and token counters cover only sidebar chat. A dash means the provider didn't report usage. Antigravity manages the native Agent's context separately.

</details>

## Testing and contributing

On Windows, Antigravity IDE 1.107.0 requested the gateway's model catalog. In a separate test, `agy 1.5.32` selected a model, executed `read_file` and returned the result to a **mock provider**. End-to-end GUI sessions with live providers still need verification.

Run `npm test` for the regression suite. To include the real CLI with a local mock provider, first set `$env:LULLABY_TEST_AGY = "$HOME\.gemini\bin\agy.exe"` in PowerShell. Start with [request routing](https://github.com/pddamq/antigravity-byok/blob/main/src/gateway.ts), [native window lifecycle](https://github.com/pddamq/antigravity-byok/blob/main/src/native.ts) or [tests](https://github.com/pddamq/antigravity-byok/tree/main/test).

**Did your model pass the read-only task?** [Share a compatibility report](https://github.com/pddamq/antigravity-byok/issues/new) with your OS, IDE version, model ID and whether the tool actually ran. Leave out keys, private URLs and project code.

<p align="center"><sub>Lullaby is an independent project, not affiliated with Google. If it saved you a late night, a GitHub star helps others find it. 🌙</sub></p>
