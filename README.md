<p align="center">
  <img width="100%" src="https://raw.githubusercontent.com/pddamq/antigravity-byok/main/docs/cover.png" alt="Antigravity BYOK · Lullaby — Your models. Antigravity’s tools.">
</p>

<h1 align="center">Antigravity BYOK · Lullaby</h1>
<p align="center"><strong>Bring your own API key. Let Antigravity handle the tools.</strong></p>

<p align="center">
  <a href="#quick-start"><strong>Install and launch</strong></a> ·
  <a href="#connect-a-model">Model setup</a> ·
  <a href="https://github.com/pddamq/antigravity-byok/issues">Issues</a> ·
  <a href="https://github.com/pddamq/antigravity-byok/blob/main/README.zh-CN.md">简体中文</a>
</p>
<p align="center">
  <a href="https://github.com/pddamq/antigravity-byok/tree/main"><img alt="Source version" src="https://img.shields.io/github/package-json/v/pddamq/antigravity-byok?label=source&amp;style=flat-square&amp;color=8065d8"></a>
  <a href="https://github.com/pddamq/antigravity-byok/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/pddamq/antigravity-byok?label=release&amp;style=flat-square&amp;color=4979bb"></a>
  <a href="https://github.com/pddamq/antigravity-byok/releases"><img alt="Total GitHub release asset downloads" src="https://img.shields.io/github/downloads/pddamq/antigravity-byok/total?style=flat-square&amp;color=358777"></a>
  <img alt="Native mode tested on Windows" src="https://img.shields.io/badge/tested_on-Windows-52526e?style=flat-square">
</p>

**Lullaby is a local model gateway for Antigravity IDE.** Save an endpoint, API key and model ID, then choose that model in a separate Antigravity window. Your provider runs inference. Antigravity handles the conversation, tool calls and permission prompts.

> [!IMPORTANT]
> **v0.4.0 is a gateway only.** Lullaby manages API connections and forwards requests. Use Antigravity's native Agent in the new window for all conversations. The legacy v0.2.0 package has no gateway. The UI is in Chinese; the instructions below include the exact labels.

## What the gateway does

- **Manage providers.** Each model can use its own base URL and key. Fetch a catalog or enter a model ID manually.
- **Route by model ID.** Select the models to expose. The first model you check handles auxiliary tasks. Unknown IDs never fall back to a different provider.
- **Launch a native window.** The new window uses separate IDE settings but opens the same local project. Edits affect your actual files. Your original window keeps its sign-in and settings.

## Quick start

### 1. Install the gateway

If you have `安眠曲-0.4.0.vsix`, install it directly. To build from source, install Git and Node.js 22, then run:

```sh
git clone https://github.com/pddamq/antigravity-byok.git
cd antigravity-byok
npm ci
npm run package
```

In Antigravity IDE, press <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd>, run `Extensions: Install from VSIX...` and select the file. Click **安眠曲** in the bottom status bar, or run `安眠曲: 打开模型控制台` from the Command Palette. The extension ID is unchanged so upgrades retain saved profiles.

### 2. Save a model

Pick a preset or [enter a custom endpoint](#connect-a-model). Add your key, click **获取列表** (list models), select a model and click **保存并设为默认** (save as default). If your provider doesn't expose a catalog, type the model ID manually.

### 3. Verify a tool call

Check the models you want, review the **辅助任务** (auxiliary tasks) label, and click **启动原生窗口** (launch native window). Leave the original window open. In the new window, start an Antigravity conversation, select a model and try this read-only task:

> Read this project's package.json. Tell me which commands run the tests and build the extension. Don't run any commands or change any files.

In this repository, look for a file read in the Agent's activity and `npm test` and `npm run package` in the answer. **A model appearing in the picker verifies discovery. A file read followed by an answer verifies a tool round trip.**

Save your work and exit the new instance when you're done. **停止网关** (stop gateway) in the original window cuts off forwarding without closing the editor. Close the old native window before changing the model selection and launching again.

## Connect a model

**Hosted API.** Select OpenAI, DeepSeek or OpenRouter and enter the corresponding key. For a different OpenAI Chat Completions service, choose **自定义** (custom) and enter a base URL such as `https://api.example.com/v1`. Remote endpoints require HTTPS and must not redirect.

**Local Ollama.** Start [Ollama](https://ollama.com/) and run `ollama list`. Select the Ollama preset, keep `http://127.0.0.1:11434/v1`, and enter the exact local model name. A default local installation needs no key.

**Native Agent requirements.** Select distinct model IDs. Both the model and endpoint must support streaming `tools` and `tool_calls`. Responses-only or Anthropic Messages-only services need a Chat Completions adapter.

## Where does a request go?

Lullaby uses [Antigravity's gateway configuration](https://docs.cloud.google.com/gemini/enterprise/docs/ai-developer-tools/connect-enterprise-gateway) without patching the IDE. Here's what happens when you ask about `package.json`:

1. **Antigravity** fetches the enabled models from the local gateway and sends the prompt and available tools to the selected model.
2. **The model** requests `read_file`. Antigravity applies its permission settings and reads the file.
3. **The gateway** sends the tool result back to that model and streams the reply to the native panel.

The gateway listens on `127.0.0.1` only. The new instance gets a temporary credential. The original extension keeps provider keys in the editor's `SecretStorage`. **A local gateway doesn't make remote inference local.** Your provider may receive prompts, code, context and tool results, and may bill your account.

## Troubleshooting

<details>
<summary><strong>Why can't I find the native launch button?</strong></summary>

Save at least one model and return to **模型管理** (model management). Use a trusted local workspace in the standalone Antigravity IDE. Launch from the original window, not a remote session or an existing gateway window. Administrator gateway settings take precedence.

</details>

<details>
<summary><strong>The model is listed. Why does chat fail?</strong></summary>

Discovery calls `GET /models`; inference calls `POST /chat/completions`. For `401`, check the key; `403`, model access; `404`, base path and model ID; `429`, quota or rate limits. If chat works but tools don't, try the read-only task above to check whether the endpoint returns tool calls.

</details>

<details>
<summary><strong>Why keep the original window open?</strong></summary>

The gateway runs in the original window's extension host. Closing the dashboard tab is fine, but closing or reloading the original window interrupts forwarding. Antigravity manages conversation history and tool permissions.

</details>

## Testing and contributing

On Windows, Antigravity IDE 1.107.0 requested the gateway's model catalog. In a separate test, `agy 1.5.32` selected a model, executed `read_file` and returned the result to a **mock provider**. End-to-end GUI sessions with live providers still need verification.

Run `npm test` for the regression suite. To include the real CLI with a local mock provider, first set `$env:LULLABY_TEST_AGY = "$HOME\.gemini\bin\agy.exe"` in PowerShell. Start with [request routing](https://github.com/pddamq/antigravity-byok/blob/main/src/gateway.ts), [native window lifecycle](https://github.com/pddamq/antigravity-byok/blob/main/src/native.ts) or [tests](https://github.com/pddamq/antigravity-byok/tree/main/test).

**Did your model pass the read-only task?** [Share a compatibility report](https://github.com/pddamq/antigravity-byok/issues/new) with your OS, IDE version, model ID and whether the tool actually ran. Leave out keys, private URLs and project code.

<p align="center"><sub>Lullaby is an independent project, not affiliated with Google. If it saved you a late night, a GitHub star helps others find it. 🌙</sub></p>
