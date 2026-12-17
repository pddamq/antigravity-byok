<p align="center">
  <img width="100%" src="https://raw.githubusercontent.com/pddamq/antigravity-byok/main/docs/cover.png" alt="Antigravity BYOK · Lullaby — Your models. Antigravity’s tools.">
</p>

<h1 align="center">Antigravity BYOK · Lullaby</h1>
<p align="center"><strong>Bring your own API key. Let Antigravity handle the tools.</strong></p>

<p align="center">
  <a href="https://github.com/pddamq/antigravity-byok/releases"><strong>Releases</strong></a> ·
  <a href="#quick-start">Quick start</a> ·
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

**Lullaby is a local model gateway for Antigravity IDE.** Click the moon in the Activity Bar, save your endpoint, API key and model ID, then enable your API in the current window. Antigravity handles the conversation, tool calls and permission prompts.

> [!IMPORTANT]
> **v0.6.0 tries to reopen the same conversation after switching in either direction.** Wait for active tasks to finish first. If the old model is unavailable, choose an enabled model in the existing conversation. Continuing a thread may send its earlier context to your new provider.

## What the gateway does

- **Manage providers.** Each model can use its own base URL and key. Fetch a catalog or enter a model ID manually.
- **Route by model ID.** Select the models to expose. The first model you check handles auxiliary tasks. Unknown IDs never fall back to a different provider.
- **Switch in place.** The switch starts a local `agy` backend and restores the previous backend when turned off. Global sign-in settings and other workspaces stay unchanged.

## Quick start

### 1. Install the gateway

Check [Releases](https://github.com/pddamq/antigravity-byok/releases) for a VSIX. If the release is still v0.5.0, build `main` for conversation recovery.

<details>
<summary>Build from source with Git and Node.js 22.13+</summary>

```sh
git clone --depth 1 https://github.com/pddamq/antigravity-byok.git
cd antigravity-byok
npm ci
npm run package
```

</details>

In Antigravity IDE, choose **Extensions → ⋯ → Install from VSIX...** and select the file. Open a local project and click the **moon** in the Activity Bar. The moon in the Agent title bar and **安眠曲** in the status bar also open the full dashboard. Upgrades retain saved profiles.

### 2. Save a model

Pick a preset or [enter a custom endpoint](#connect-a-model). Add your key, click **获取列表** (list models), select a model and click **保存并设为默认** (save as default). If your provider doesn't expose a catalog, type the model ID manually.

### 3. Verify a tool call

Check the models you want, review the **辅助任务** (auxiliary tasks) label and turn on **本次使用自定义 API** (use custom API for this session). Confirm the endpoints. When the status bar shows **已连接** (connected), check the model in the native Agent panel and try this read-only task:

> Read this project's package.json. Tell me which commands run the tests and build the extension. Don't run any commands or change any files.

In this repository, look for a file read in the Agent's activity and `npm test` and `npm run package` in the answer. **A model appearing in the picker verifies discovery. A file read followed by an answer verifies a tool round trip.**

Turn the switch off to restore the previous backend or edit your model selection. The switch temporarily sets `antigravity.serverUrl` in workspace settings to a loopback URL, never a provider key. Do not commit this temporary setting. After an unexpected exit, the extension attempts to restore it the next time you open that workspace.

## Connect a model

**Hosted API.** Select OpenAI, DeepSeek or OpenRouter and enter the corresponding key. For a different OpenAI Chat Completions service, choose **自定义** (custom) and enter a base URL such as `https://api.example.com/v1`. Remote endpoints require HTTPS and must not redirect.

**Local Ollama.** Start [Ollama](https://ollama.com/) and run `ollama list`. Select the Ollama preset, keep `http://127.0.0.1:11434/v1`, and enter the exact local model name. A default local installation needs no key.

**Native Agent requirements.** Select distinct model IDs. Both the model and endpoint must support streaming `tools` and `tool_calls`. Responses-only or Anthropic Messages-only services need a Chat Completions adapter.

## Where does a request go?

Lullaby uses [Antigravity's gateway configuration](https://docs.cloud.google.com/gemini/enterprise/docs/ai-developer-tools/connect-enterprise-gateway) without patching the IDE. Here's what happens when you ask about `package.json`:

1. **Antigravity** fetches the enabled models from the local gateway and sends the prompt and available tools to the selected model.
2. **The model** requests `read_file`. Antigravity applies its permission settings and reads the file.
3. **The gateway** sends the tool result back to that model and streams the reply to the native panel.

The gateway listens on `127.0.0.1` only. The background `agy` service gets a temporary credential. The extension keeps provider keys in the editor's `SecretStorage`. **A local gateway doesn't make remote inference local.** Your provider may receive prompts, code, context and tool results, and may bill your account.

## Troubleshooting

<details>
<summary><strong>Can't see your conversation after switching?</strong></summary>

Click **找回对话** (recover conversation) under the moon icon. Pick the thread by title, time or ID prefix. This asks the native panel to open it; it does not create another chat or resend messages. Select a model available on the current backend before continuing.

For trusted local workspaces, Lullaby reads the workspace's last conversation ID and local Antigravity index in read-only mode. It saves only the ID as a workspace bookmark, never copies transcripts or edits the databases. This depends on the IDE's local schema and built-in SQLite support. If unavailable, use the native conversation search. Cloud-only or deleted conversations cannot be recovered from the local index. Force-stopping a running task may lose unfinished output.

</details>

<details>
<summary><strong>Why is the switch unavailable?</strong></summary>

Save and check at least one model. Use a trusted local folder with a native extension that supports `antigravity.serverUrl` and `agy` installed under `~/.gemini/bin`. Remote workspaces and backends pinned by `ANTIGRAVITY_SERVER_URL` are not supported. Administrator gateway settings take precedence.

</details>

<details>
<summary><strong>The model is listed. Why does chat fail?</strong></summary>

Discovery calls `GET /models`; inference calls `POST /chat/completions`. For `401`, check the key; `403`, model access; `404`, base path and model ID; `429`, quota or rate limits. If chat works but tools don't, try the read-only task above to check whether the endpoint returns tool calls.

</details>

<details>
<summary><strong>How do I switch back?</strong></summary>

Turn off the switch. The Agent panel refreshes. If recovery fails, restore the previous `antigravity.serverUrl` workspace value manually. Closing the dashboard alone does not stop the gateway.

</details>

## Testing and contributing

On Windows, Antigravity IDE 1.107.0 requested the gateway's model catalog. In a separate test, `agy 1.5.32` selected a model, executed `read_file` and returned the result to a **mock provider**. End-to-end GUI sessions with live providers still need verification.

Run `npm test` for the regression suite. To include the real CLI with a local mock provider, first set `$env:LULLABY_TEST_AGY = "$HOME\.gemini\bin\agy.exe"` in PowerShell. Start with [request routing](https://github.com/pddamq/antigravity-byok/blob/main/src/gateway.ts), [native window lifecycle](https://github.com/pddamq/antigravity-byok/blob/main/src/native.ts) or [tests](https://github.com/pddamq/antigravity-byok/tree/main/test).

**Did your model pass the read-only task?** [Share a compatibility report](https://github.com/pddamq/antigravity-byok/issues/new) with your OS, IDE version, model ID and whether the tool actually ran. Leave out keys, private URLs and project code.

<p align="center"><sub>Lullaby is an independent project, not affiliated with Google. If it saved you a late night, a GitHub star helps others find it. 🌙</sub></p>
