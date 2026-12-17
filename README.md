<p align="center">
  <img width="100%" src="https://raw.githubusercontent.com/pddamq/antigravity-byok/main/docs/cover.png" alt="Antigravity BYOK · Lullaby — Your models. Antigravity’s tools.">
</p>

<h1 align="center">Antigravity BYOK · Lullaby</h1>
<p align="center"><strong>Bring your own API key. Let Antigravity handle the tools.</strong></p>

<p align="center">
  <a href="https://github.com/pddamq/antigravity-byok/releases/download/v0.8.3/antigravity-byok-0.8.3.vsix"><strong>Download VSIX · v0.8.3</strong></a> ·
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
> **v0.8.3 removes a duplicate panel refresh when switching back.** If the Agent panel is blank or recent turns are missing, stop sending messages. Save your work and choose **恢复官方服务** (recover the original service) under the moon icon. After confirmation the current window's extension host restarts. Other extensions and debugging tasks may be interrupted.

## What the gateway does

- **Manage providers.** Each model can use its own base URL and key. Fetch a catalog or enter a model ID manually.
- **Route by model ID.** Select the models to expose. The first model you check handles auxiliary tasks. Unknown IDs never fall back to a different provider.
- **Switch in place.** The switch starts a local `agy` backend and restores the previous backend when turned off. Global sign-in settings and other workspaces stay unchanged.

## Quick start

### 1. Install the gateway

[Download the v0.8.3 VSIX](https://github.com/pddamq/antigravity-byok/releases/download/v0.8.3/antigravity-byok-0.8.3.vsix) or [read the release notes](https://github.com/pddamq/antigravity-byok/releases/tag/v0.8.3). Upgrading from an earlier version preserves your model profiles.

<details>
<summary>Build from source with Git and Node.js 22.13+</summary>

```sh
git clone --branch v0.8.3 --depth 1 https://github.com/pddamq/antigravity-byok.git
cd antigravity-byok
npm ci
npm run package
```

</details>

In Antigravity IDE, choose **Extensions → ⋯ → Install from VSIX...** and select the file. Open a local project and click the **moon** in the Activity Bar. The moon in the Agent title bar and **安眠曲** in the status bar also open the full dashboard. Upgrades retain saved profiles.

Click **检查更新** (check for updates) in the sidebar or dashboard to compare your installed version with the latest stable GitHub Release. Daily checks are opt-in. Only public release metadata is requested, with no API keys, project files or prompts. A newer release offers a link to its VSIX, if available. Install it manually; the extension never replaces itself or downgrades a local build.

### 2. Save a model

Pick a preset or [enter a custom endpoint](#connect-a-model). Check **接口协议** (protocol), add your key, click **获取列表** (list models), select a model and click **保存并设为默认** (save as default). If your provider doesn't expose a catalog, type the model ID manually.

### 3. Check tool support before switching

Click **检测能力** (test capabilities) on a model card, or choose **检测并启用** (test and enable) when turning on the gateway. The preflight checks only selected models without fresh results. You can explicitly skip the test. **获取列表** only checks discovery. Each test costs up to two potentially billable requests with a combined 30-second timeout. It uses a simulated function and random values, never executes commands, reads project files or sends conversation history.

- **Agent 可用**: the model streamed both turns, called the requested function with the expected arguments, and returned a random code from the simulated tool result.
- **仅返回文本 / 工具验证未通过**: the test did not receive a valid call, the expected result or SSE. A failed check alone does not prove a model can never call tools.
- **检测异常**: check the HTTP status, network or protocol. Failed results trigger a warning before switching; choose **仍然启用** only if you want to proceed anyway.

Passing results expire after 24 hours, others after 10 minutes. Changes to endpoint, key, model, protocol or output cap invalidate the cache. Manual tests always run again. First-delta latency and average tokens per second are indicative; the rate includes request latency and requires provider usage data.

### 4. Verify a tool call

Check the models you want, review the **辅助任务** (auxiliary tasks) label and turn on **本次使用自定义 API** (use custom API for this session). Confirm the endpoints. When the status bar shows **已连接** (connected), check the model in the native Agent panel and try this read-only task:

> Read this project's package.json. Tell me which commands run the tests and build the extension. Don't run any commands or change any files.

In this repository, look for a file read in the Agent's activity and `npm test` and `npm run package` in the answer. **A model appearing in the picker verifies discovery. A file read followed by an answer verifies a tool round trip.**

Turn the switch off to restore the previous backend. After gateway activity, choose **重启扩展宿主并恢复** (restart extension host and restore) to reload locally saved turns. **仅切回** (switch only) leaves the old backend running and may show stale history. Cancel keeps the gateway active. Do not commit the temporary loopback `antigravity.serverUrl` workspace setting. After an unexpected exit, the extension attempts to restore the old value on the next launch.

## Connect a model

Choose the **protocol exposed by the endpoint**, not the model brand. A Claude model served through a Chat Completions proxy still uses Chat Completions. You can mix protocols in one session with distinct model IDs.

- **OpenAI Chat Completions** — `/chat/completions`, Bearer auth. Default for older profiles, OpenAI, DeepSeek, OpenRouter and Ollama. Requests and replies pass through unchanged.
- **OpenAI Responses API** — choose **Responses** for `https://api.openai.com/v1/responses`. Uses Bearer auth and `store: false`; history is sent as input items. The optional output cap limits the Agent's `max_output_tokens`.
- **Anthropic Messages** — choose **Anthropic** for `https://api.anthropic.com/v1/messages`. Uses `x-api-key` and `anthropic-version: 2023-06-01`. The default `max_tokens` cap is 8,192. Set **最大输出 Token** to override it.

Use the versioned base URL (e.g. `https://api.example.com/v1`) or the full path matching the selected protocol. Remote endpoints require direct HTTPS. Turn the gateway off before editing, save and re-enable it. Adding a preset does not test inference or consume model tokens.

**Local Ollama.** Start [Ollama](https://ollama.com/) and run `ollama list`. Select the Ollama preset, keep `http://127.0.0.1:11434/v1`, and enter the exact local model name. A default local installation needs no key.

**Adapter scope.** Antigravity still connects to the local Chat Completions gateway. It translates text, image input, function tools, parallel calls, tool outputs, SSE and JSON replies. Choose a provider that supports streaming function calls. Provider-hosted tools, audio, persistent Responses sessions and provider-specific reasoning traces are outside this adapter.

## Where does a request go?

Lullaby uses [Antigravity's gateway configuration](https://docs.cloud.google.com/gemini/enterprise/docs/ai-developer-tools/connect-enterprise-gateway) without patching the IDE. Here's what happens when you ask about `package.json`:

1. **Antigravity** fetches the enabled models from the local gateway and sends the prompt and available tools to the selected model.
2. **The model** requests `read_file`. Antigravity applies its permission settings and reads the file.
3. **The gateway** sends the tool result back to that model and streams the reply to the native panel.

The gateway listens on `127.0.0.1` only. The background `agy` service gets a temporary credential. The extension keeps provider keys in the editor's `SecretStorage`. **A local gateway doesn't make remote inference local.** Your provider may receive prompts, code, context and tool results, and may bill your account.

## Troubleshooting

<details>
<summary><strong>Can't see your conversation after switching?</strong></summary>

With the gateway off, save your work and click **恢复官方服务** if the panel is blank or turns are missing. A panel refresh alone does not clear a running backend's cache. After the extension host restarts, Lullaby tries to reopen the same local thread without resending messages. Use **找回对话** (recover conversation) to pick another thread by title, time or ID prefix. Verify the most recent turns and selected model before continuing.

For trusted local workspaces, Lullaby reads the workspace's last conversation ID and local Antigravity index in read-only mode. It saves only the ID as a workspace bookmark, never copies transcripts or edits the databases. This depends on the IDE's local schema and built-in SQLite support. If unavailable, use the native conversation search. Cloud-only or deleted conversations cannot be recovered from the local index. Force-stopping a running task may lose unfinished output.

</details>

<details>
<summary><strong>Why is the switch unavailable?</strong></summary>

Save and check at least one model. Use a trusted local folder with a native extension that supports `antigravity.serverUrl` and `agy` installed under `~/.gemini/bin`. Remote workspaces and backends pinned by `ANTIGRAVITY_SERVER_URL` are not supported. Administrator gateway settings take precedence.

</details>

<details>
<summary><strong>The model is listed. Why does chat fail?</strong></summary>

Discovery calls `GET /models`; inference uses the selected protocol's POST endpoint. For `401`, check the key and authentication scheme; `403`, model access; `404`, protocol, base path and model ID; `429`, quota or rate limits. If chat works but tools don't, try the read-only task above.

</details>

<details>
<summary><strong>How do I switch back?</strong></summary>

Turn off the switch. The Agent panel refreshes. If recovery fails, restore the previous `antigravity.serverUrl` workspace value manually. Closing the dashboard alone does not stop the gateway.

</details>

## Testing and contributing

On Windows, Antigravity IDE 1.107.0 requested the gateway's model catalog. In separate tests `agy 1.5.32` executed `read_file` and returned the result to **mock providers for all three protocols**. Live provider accounts were not used.

Run `npm test` for the regression suite. To include the real CLI with a local mock provider, first set `$env:LULLABY_TEST_AGY = "$HOME\.gemini\bin\agy.exe"` in PowerShell. Start with [request routing](https://github.com/pddamq/antigravity-byok/blob/main/src/gateway.ts), [native window lifecycle](https://github.com/pddamq/antigravity-byok/blob/main/src/native.ts) or [tests](https://github.com/pddamq/antigravity-byok/tree/main/test).

**Did your model pass the read-only task?** [Share a compatibility report](https://github.com/pddamq/antigravity-byok/issues/new) with your OS, IDE version, model ID and whether the tool actually ran. Leave out keys, private URLs and project code.

<p align="center"><sub>Lullaby is an independent project, not affiliated with Google. If it saved you a late night, a GitHub star helps others find it. 🌙</sub></p>
