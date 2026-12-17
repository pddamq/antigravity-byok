import { spawn, ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import * as vscode from 'vscode';
import { Profile } from './client';
import { startGateway, Traffic } from './gateway';
import { ConversationBusy, Conversations } from './conversations';

type Gateway = Awaited<ReturnType<typeof startGateway>>;
type Binding = { url: string; previous?: string };
const bindingKey = 'lullaby.workspaceHub';
const config = () => vscode.workspace.getConfiguration('antigravity');
const workspaceUrl = () => config().inspect<string>('serverUrl')?.workspaceValue;

export function launchEnv(base: NodeJS.ProcessEnv, gateway: Gateway) {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) {
    if (!/^(?:VSCODE_|CURSOR_|ELECTRON_|AGY_LLM_GATEWAY_|ANTIGRAVITY_SERVER_URL$)/i.test(key)) env[key] = value;
  }
  const bypass = [base.NO_PROXY || base.no_proxy, '127.0.0.1', 'localhost'].filter(Boolean).join(',');
  return { ...env, ...gateway.env, NO_PROXY: bypass, no_proxy: bypass, ANTIGRAVITY_VSCODE_HOST: '1', AGY_ENABLE_HUB: '1' };
}

async function freePort(): Promise<number> {
  const server = createServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(err => {
        if (err || !address || typeof address === 'string') reject(err || new Error('无法分配本地端口。'));
        else resolve(address.port);
      });
    });
  });
}

async function launchHub(gateway: Gateway, folders: string[], signal: AbortSignal) {
  const binary = join(homedir(), '.gemini', 'bin', process.platform === 'win32' ? 'agy.exe' : 'agy');
  if (!existsSync(binary)) throw new Error('未找到 agy，请先在本机安装 Antigravity CLI。');
  const port = await freePort();
  signal.throwIfAborted();
  const url = `http://127.0.0.1:${port}`;
  const child = spawn(binary, ['--hub', '--hub-port', String(port), '--app_data_dir=antigravity',
    ...folders.map(folder => `--add-dir=${folder}`)], {
    cwd: folders[0], env: launchEnv(process.env, gateway), windowsHide: true, stdio: 'ignore'
  });
  let failed = false;
  child.once('error', () => { failed = true; });
  const deadline = Date.now() + 15000;
  try {
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      if (failed || child.exitCode !== null || child.signalCode !== null) throw new Error('agy 后台服务启动失败，请检查 CLI 版本。');
      try {
        const response = await fetch(url + '/healthz', { signal: AbortSignal.timeout(700), redirect: 'error' });
        if (response.ok && (await response.json() as {status?: string}).status === 'ok' && child.exitCode === null) {
          signal.throwIfAborted();
          return { child, url };
        }
      } catch { /* The Hub can take several seconds to start listening. */ }
      await delay(150, undefined, { signal });
    }
    throw new Error('agy 后台服务启动超时，未切换当前窗口。');
  } catch (error) {
    child.kill();
    throw error;
  }
}

export class NativeSession {
  private gateway?: Gateway;
  private hub?: ChildProcess;
  private controller?: AbortController;
  private pending?: Promise<void>;
  private stopping?: Promise<void>;
  private discoveryTimer?: NodeJS.Timeout;
  private closed = false;
  private info = '自定义 API 已关闭';
  private requests = 0;
  private discovered = false;
  private selected: string[] = [];
  private resumeController?: AbortController;
  private resumeId?: string;
  private warnedModel = false;
  private returning = false;
  private readonly conversations: Conversations;

  constructor(private context: vscode.ExtensionContext, private changed: () => void,
    private confirm = (detail: string) => vscode.window.showInformationMessage('在当前工作区启用自定义 API？',
      { modal: true, detail }, '启用'),
    private confirmRecovery = (recover: boolean) => vscode.window.showWarningMessage(recover ? '恢复官方 Agent 面板？' : '切回官方并重新读取对话？', {
      modal: true,
      detail: '重启当前窗口的扩展宿主可清除本机官方后端的旧缓存，其他扩展和调试任务也会短暂中断。请先保存工作。仅切回可能显示旧消息，历史不全时不要继续发送。'
    }, '重启扩展宿主并恢复', ...(recover ? [] : ['仅切回']))) {
    this.conversations = new Conversations(context);
  }

  async pickConversation() {
    this.resumeController?.abort();
    this.resumeId = undefined;
    await this.conversations.pick();
  }

  private resume(id?: string) {
    this.resumeController?.abort();
    if (!id || this.closed) return;
    const controller = this.resumeController = new AbortController();
    void this.conversations.resume(id, controller.signal).catch(() => {
      if (!controller.signal.aborted) void vscode.window.showWarningMessage('请点击安眠曲「找回对话」重新打开会话。');
    });
  }

  get state() {
    return { running: !!this.hub, starting: !!this.controller && !this.hub, stopping: !!this.stopping || this.returning,
      ids: this.selected, info: this.info, requests: this.requests, discovered: this.discovered };
  }

  private event(event: Traffic, status?: number) {
    clearTimeout(this.discoveryTimer);
    this.discovered = true;
    if (event === 'catalog') {
      this.info = '原生 Agent 已获取模型列表';
      this.resumeWhenReady();
    } else if (event === 'modelUnavailable') {
      this.info = '原模型不可用，请在原会话里选择已启用的模型。';
      if (!this.warnedModel) {
        this.warnedModel = true;
        void vscode.window.showWarningMessage(this.info);
      }
    } else if (event === 'request') {
      this.resumeId = undefined;
      this.resumeController?.abort();
      this.requests++;
      this.info = '正在转发 Agent 请求…';
    } else if (event === 'success') this.info = '已转发模型响应';
    else this.info = `上次请求失败 · HTTP ${status}`;
    this.changed();
  }

  private resumeWhenReady() {
    if (!this.discovered || !this.resumeId || !this.hub) return;
    const id = this.resumeId;
    this.resumeId = undefined;
    this.resume(id);
  }

  // Never undo an independent edit made while the gateway was active.
  async restore() {
    const binding = this.context.workspaceState.get<Binding>(bindingKey);
    if (!binding) return;
    if (workspaceUrl() === binding.url) {
      await config().update('serverUrl', binding.previous, vscode.ConfigurationTarget.Workspace);
    }
    await this.context.workspaceState.update(bindingKey, undefined);
  }

  async afterActivation() {
    await this.restore();
    const id = await this.conversations.takeResume();
    if (id && !this.controller && !this.closed) this.resume(id);
  }

  async onBackendChange() {
    if (!this.hub || this.stopping) return;
    const binding = this.context.workspaceState.get<Binding>(bindingKey);
    if (binding && config().get('serverUrl') !== binding.url) {
      await this.stop('工作区后端已更改，已停止转发。');
    }
  }

  async start(profiles: (Profile & { id: string })[], checkCurrent?: () => Promise<void>,
    preflight?: (detail: string, signal: AbortSignal) => Promise<boolean>) {
    if (this.closed || this.controller || this.stopping || this.returning) return;
    if (!profiles.length) throw new Error('请先选择至少一个模型。');
    if (!vscode.workspace.isTrusted) throw new Error('请先确认工作区可信，再启用网关。');
    const folders = vscode.workspace.workspaceFolders ?? [];
    if (vscode.env.remoteName || !folders.length || folders.some(folder => folder.uri.scheme !== 'file')) {
      throw new Error('请先打开本机项目文件夹。');
    }
    if (process.env.ANTIGRAVITY_SERVER_URL) throw new Error('当前环境已指定 Antigravity 后端，无法通过工作区切换。');
    if (!config().inspect('serverUrl')) throw new Error('当前 IDE 缺少 Antigravity 后端地址设置，请更新反重力。');
    const controller = this.controller = new AbortController();
    this.changed();
    const endpoints = profiles.map(p => `${p.model} (${p.protocol ?? 'chat'}) → ${p.base}`).join('\n');
    try {
      const detail = `将切换后端并尝试继续当前对话。续聊时，已有上下文、代码和工具结果可能发往以下接口并产生费用。请先结束当前任务。关闭后恢复工作区原后端。\n\n${endpoints}`;
      const accepted = preflight ? await preflight(detail, controller.signal) : await this.confirm(detail);
      if (controller.signal.aborted) return;
      if (!accepted) { this.controller = undefined; this.changed(); return; }
      const work = this.connect(profiles, folders.map(folder => folder.uri.fsPath), controller.signal, checkCurrent);
      this.pending = work;
      await work;
    } catch (error) {
      if (controller.signal.aborted) return;
      this.pending = undefined;
      await this.stop('启用失败，已停止转发。');
      throw error;
    } finally {
      if (this.controller === controller) this.pending = undefined;
    }
  }

  private async connect(profiles: (Profile & { id: string })[], folders: string[], signal: AbortSignal, checkCurrent?: () => Promise<void>) {
    this.resumeController?.abort();
    this.warnedModel = false;
    await this.restore();
    await checkCurrent?.();
    signal.throwIfAborted();
    this.requests = 0;
    this.discovered = false;
    this.selected = profiles.map(p => p.id);
    this.gateway = await startGateway(profiles, (event, status) => {
      if (!signal.aborted) this.event(event, status);
    });
    signal.throwIfAborted();
    const { child, url } = await launchHub(this.gateway, folders, signal);
    this.hub = child;
    child.once('exit', () => {
      if (!signal.aborted) void this.stop('后台服务已退出，已停止转发。').catch(() => {});
    });
    signal.throwIfAborted();
    this.resumeId = await this.conversations.capture();
    signal.throwIfAborted();
    const binding: Binding = { url, previous: workspaceUrl() };
    await this.context.workspaceState.update(bindingKey, binding);
    signal.throwIfAborted();
    if (workspaceUrl() !== binding.previous) throw new Error('后端设置已变化，请确认后重新启用。');
    await config().update('serverUrl', url, vscode.ConfigurationTarget.Workspace);
    signal.throwIfAborted();
    if (config().get('serverUrl') !== url) throw new Error('当前工作区未接受新的后端地址。');
    if (child.exitCode !== null || child.signalCode !== null) throw new Error('后台服务已退出。');
    if (!this.discovered) this.info = '等待原生 Agent 获取模型列表…';
    this.changed();
    await vscode.commands.executeCommand('antigravity.panel.focus');
    if (!signal.aborted) this.resumeWhenReady();
    if (!signal.aborted && !this.discovered) {
      this.discoveryTimer = setTimeout(() => {
        if (signal.aborted || this.discovered) return;
        void this.stop('原生面板未连接，已停止转发。').then(
          () => vscode.window.showWarningMessage('30 秒内未收到反重力的模型请求，已恢复原设置。请检查 agy 版本或管理员网关策略。'),
          () => vscode.window.showWarningMessage(this.info)
        );
      }, 30000);
    }
  }

  async switchBack(recover = false) {
    if (this.closed || this.returning || this.stopping) return;
    if (this.gateway?.inFlight) throw new ConversationBusy('自定义 API 仍在生成，请等待完成或先在原生面板停止任务。');
    if (this.pending || this.state.starting) return this.stop();
    if (!this.hub && !recover) return;
    const current = this.controller;
    this.returning = true;
    this.changed();
    try {
      let restart = recover;
      if (recover || this.requests > 0) {
        const choice = await this.confirmRecovery(recover);
        if (!choice || current !== this.controller || this.closed) return;
        restart = choice === '重启扩展宿主并恢复';
      }
      const id = await this.conversations.capture();
      if (current !== this.controller || this.closed) return;
      if (this.gateway?.inFlight) throw new ConversationBusy('仍有请求正在转发，请稍后再切换。');
      if (this.hub) await this.stop();
      else await this.restore();
      if (this.closed || this.controller) return;
      // Restoring serverUrl already refreshes the native view. Calling
      // antigravity.reconnect here would create a second competing iframe.
      if (restart) {
        await this.conversations.armResume(id);
        try {
          await vscode.commands.executeCommand('workbench.action.restartExtensionHost');
        } catch {
          await this.conversations.armResume();
          throw new Error('无法重启扩展宿主。请保存工作并重新加载窗口，再核对最近的消息。');
        }
      } else if (id) this.resume(id);
    } finally {
      this.returning = false;
      if (!this.closed) this.changed();
    }
  }

  stop(info = this.hub ? '已关闭自定义 API' : '已取消启动。'): Promise<void> {
    if (this.stopping) return this.stopping;
    clearTimeout(this.discoveryTimer);
    this.resumeController?.abort();
    this.resumeId = undefined;
    this.controller?.abort();
    this.controller = undefined;
    this.stopping = this.disconnect(info).finally(() => {
      this.stopping = undefined;
      if (!this.closed) this.changed();
    });
    if (!this.closed) this.changed();
    return this.stopping;
  }

  private async disconnect(info: string) {
    await this.pending?.catch(() => {});
    this.pending = undefined;
    this.gateway?.dispose();
    this.gateway = undefined;
    const child = this.hub;
    this.hub = undefined;
    this.selected = [];
    this.discovered = false;
    this.info = info;
    try { await this.restore(); }
    catch (error) {
      this.info = '恢复失败，请检查工作区 antigravity.serverUrl 设置。';
      throw error;
    } finally {
      // Disconnect the panel before reaping the Hub. Let its final writes settle.
      if (child && !this.closed && child.exitCode === null && child.signalCode === null) await delay(450);
      if (child && child.exitCode === null && child.signalCode === null) child.kill();
    }
  }

  dispose() { this.closed = true; return this.stop(); }
}
