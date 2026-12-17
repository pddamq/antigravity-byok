import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { Profile } from './client';
import { startGateway, Traffic } from './gateway';

type Gateway = Awaited<ReturnType<typeof startGateway>>;

export function launchEnv(base: NodeJS.ProcessEnv, gateway: Gateway) {
  // A new Electron main process must not inherit the extension host's IPC or Node mode.
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) {
    if (!/^(?:VSCODE_|CURSOR_|ELECTRON_|AGY_LLM_GATEWAY_|LULLABY_NATIVE$)/i.test(key)) env[key] = value;
  }
  const noProxy = [base.NO_PROXY || base.no_proxy, '127.0.0.1', 'localhost'].filter(Boolean).join(',');
  return { ...env, ...gateway.env, NO_PROXY: noProxy, no_proxy: noProxy, LULLABY_NATIVE: '1' };
}

export function launchIDE(executable: string, dataDir: string, gateway: Gateway, folder?: string) {
  const args = ['--user-data-dir', dataDir, '--extensions-dir', path.join(dataDir, 'extensions'),
    '--new-window', '--skip-welcome', '--skip-release-notes'];
  if (folder) args.push(folder);
  return spawn(executable, args, { env: launchEnv(process.env, gateway), stdio: 'ignore', windowsHide: false });
}

export class NativeSession {
  private gateway?: Gateway;
  private generation = 0;
  private starting = false;
  private closed = false;
  private info = '未启动';
  private requests = 0;
  private discovered = false;
  private selected: string[] = [];

  constructor(private context: vscode.ExtensionContext, private changed: () => void) {}

  get state() {
    return { running: !!this.gateway, starting: this.starting, ids: this.selected,
      info: this.info, requests: this.requests, discovered: this.discovered };
  }

  private event(event: Traffic, status?: number) {
    if (event === 'catalog') {
      this.discovered = true;
      this.info = '已向原生窗口返回模型列表';
    } else if (event === 'request') {
      this.requests++;
      this.info = '正在转发 Agent 请求…';
    } else if (event === 'success') {
      this.info = '已转发模型响应';
    } else {
      this.info = `上次请求失败 · HTTP ${status}`;
    }
    this.changed();
  }

  async start(profiles: (Profile & { id: string })[], checkCurrent?: () => Promise<void>) {
    if (this.closed || this.starting || this.gateway) return;
    if (!profiles.length) throw new Error('请先选择至少一个模型。');
    if (!vscode.workspace.isTrusted) throw new Error('请先确认工作区可信，再启动原生 Agent。');
    if (vscode.env.remoteName || process.env.LULLABY_NATIVE) throw new Error('请从本机的主窗口启动。');
    const exe = process.platform === 'win32'
      ? path.resolve(vscode.env.appRoot, '..', '..', 'Antigravity IDE.exe') : process.execPath;
    if (!existsSync(exe) || !/antigravity[ -]ide(?:\.exe)?$/i.test(path.basename(exe))) {
      throw new Error('请在独立版 Antigravity IDE 中启动原生窗口。');
    }
    const folders = vscode.workspace.workspaceFolders ?? [];
    const dir = vscode.workspace.workspaceFile ?? (folders.length === 1 ? folders[0].uri : undefined);
    if ((folders.length && !dir) || (dir && dir.scheme !== 'file')) throw new Error('请打开本地文件夹或已保存的本地工作区。');
    // A stopped session must not publish events or finish starting over a newer one.
    const generation = ++this.generation;
    this.starting = true;
    this.changed();
    try {
      const endpoints = profiles.map(p => `${p.model} → ${p.base}`).join('\n');
      const confirm = await vscode.window.showInformationMessage('用自定义 API 启动 Antigravity 原生 Agent？', {
        modal: true,
        detail: `新窗口会把 Agent 提示、代码、工具结果和辅助请求发送到以下接口，可能产生费用。首个模型也用于辅助任务。请保持当前窗口开启。\n\n${endpoints}`
      }, '启动原生窗口');
      if (!confirm || generation !== this.generation) return;
      await checkCurrent?.();
      if (generation !== this.generation) return;
      const gateway = await startGateway(profiles, (event, status) => {
        if (generation === this.generation) this.event(event, status);
      });
      if (generation !== this.generation) { gateway.dispose(); return; }
      this.gateway = gateway;
      this.selected = profiles.map(p => p.id);
      this.requests = 0;
      this.discovered = false;
      this.info = '网关已启动，等待原生窗口读取模型列表…';
      const dataDir = path.join(this.context.globalStorageUri.fsPath, 'native-ide');
      const child = launchIDE(exe, dataDir, gateway, dir?.fsPath);
      const started = Date.now();
      child.once('error', () => {
        if (this.gateway === gateway) this.stop('启动失败，请检查 Antigravity IDE 安装。');
      });
      child.once('exit', () => {
        if (this.gateway !== gateway) return;
        const early = !this.discovered && !this.requests && Date.now() - started < 12000;
        this.stop(early ? '未连接新窗口，请先关闭旧的安眠曲原生窗口再重试。' : '原生窗口已退出，网关已停止。');
      });
      child.unref();
    } catch (error) {
      if (generation !== this.generation) return;
      this.stop('启动失败');
      throw error;
    } finally {
      if (generation === this.generation) {
        this.starting = false;
        this.changed();
      }
    }
  }

  stop(info = this.starting ? '已取消启动。' : '已停止转发。请保存并关闭原生窗口，再重新启动。') {
    this.generation++;
    this.starting = false;
    this.gateway?.dispose();
    this.gateway = undefined;
    this.selected = [];
    this.discovered = false;
    this.info = info;
    if (!this.closed) this.changed();
  }

  dispose() { this.closed = true; this.stop(); }
}
