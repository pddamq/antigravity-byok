import type { Memento } from 'vscode';

const repo = 'pddamq/antigravity-byok';
export const releasesUrl = `https://github.com/${repo}/releases`;
const day = 24 * 60 * 60 * 1000;
const autoKey = 'lullaby.updates.auto';
const checkKey = 'lullaby.updates.checkedAt';
const notifiedKey = 'lullaby.updates.notified';

type Release = {
  tag_name?: string; draft?: boolean; prerelease?: boolean;
  assets?: { name: string; state: string; browser_download_url: string }[];
};

function versionParts(version: string) {
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+[a-zA-Z0-9.-]+)?$/.exec(version);
  if (!match) throw new Error('无效的正式版本号');
  const parts = match.slice(1).map(Number);
  if (!parts.every(Number.isSafeInteger)) throw new Error('版本号超出范围');
  return parts;
}

export function compareRelease(current: string, release: Release) {
  const tag = release.tag_name;
  if (typeof tag !== 'string' || release.draft || release.prerelease) throw new Error('不是正式发行版');
  const local = versionParts(current);
  const remote = versionParts(tag);
  const difference = remote.map((part, index) => part - local[index]).find(n => n !== 0) ?? 0;
  const latest = remote.join('.');
  const available = difference > 0;
  const message = available ? `发现新版本 v${latest}` : difference < 0
    ? `本地版本较新，GitHub 正式版为 v${latest}` : `已是最新正式版 v${latest}`;
  // Construct links from the fixed repository. Never open arbitrary URLs from API or Webview data.
  const page = `${releasesUrl}/tag/${tag}`;
  const asset = release.assets?.find(a => a.state === 'uploaded' && /^[a-zA-Z0-9._-]+\.vsix$/i.test(a.name)
    && a.browser_download_url === `${releasesUrl}/download/${tag}/${a.name}`);
  return { available, latest, message, page, download: available ? asset?.browser_download_url : undefined };
}

type Result = ReturnType<typeof compareRelease>;
export class UpdateChecker {
  private timer?: NodeJS.Timeout;
  private request?: Promise<void>;
  private readonly lifetime = new AbortController();
  private result?: Result;
  private error?: string;
  private auto: boolean;

  constructor(private current: string, private store: Memento, private changed: () => void,
    private notify: (version: string) => void) {
    this.auto = store.get<boolean>(autoKey, false);
    this.schedule();
  }

  get state() {
    return { current: this.current, auto: this.auto, checking: !!this.request,
      message: this.error ?? this.result?.message, error: !!this.error,
      available: !!this.result?.available, canDownload: !!this.result?.download };
  }

  get page() { return this.result?.page ?? releasesUrl; }
  get download() { return this.result?.download; }

  async setAuto(enabled: boolean) {
    await this.store.update(autoKey, enabled);
    this.auto = enabled;
    this.changed();
    this.schedule();
  }

  private schedule() {
    clearTimeout(this.timer);
    if (!this.auto || this.lifetime.signal.aborted) return;
    const elapsed = Date.now() - this.store.get<number>(checkKey, 0);
    const wait = elapsed < 0 ? 0 : Math.max(0, day - elapsed);
    this.timer = setTimeout(() => {
      this.auto = this.store.get<boolean>(autoKey, false);
      const age = Date.now() - this.store.get<number>(checkKey, 0);
      if (!this.auto) { this.changed(); return; }
      if (age >= 0 && age < day) this.schedule();
      else void this.check();
    }, wait);
    this.timer.unref();
  }

  check(): Promise<void> {
    if (this.request) return this.request;
    if (this.lifetime.signal.aborted) return Promise.resolve();
    this.request = this.fetchRelease().finally(() => {
      this.request = undefined;
      if (this.lifetime.signal.aborted) return;
      this.changed();
      this.schedule();
    });
    this.changed();
    return this.request;
  }

  private async fetchRelease() {
    const timeout = AbortSignal.timeout(10000);
    this.error = undefined;
    this.result = undefined;
    try {
      const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'antigravity-byok' },
        redirect: 'error', signal: AbortSignal.any([timeout, this.lifetime.signal])
      });
      if (!response.ok) {
        await response.body?.cancel();
        this.error = response.status === 404 ? '找不到公开正式版，请查看发布页。'
          : [403, 429].includes(response.status) ? 'GitHub 限流或拒绝访问，请稍后重试。'
          : `GitHub 请求失败（HTTP ${response.status}）`;
        return;
      }
      this.result = compareRelease(this.current, await response.json() as Release);
      if (this.auto && this.result.available && !this.lifetime.signal.aborted &&
          this.store.get(notifiedKey) !== this.result.latest) {
        this.notify(this.result.latest);
        await this.store.update(notifiedKey, this.result.latest);
      }
    } catch {
      this.error = timeout.aborted ? '检查超时，请稍后重试。' : '无法读取 GitHub 发行信息，请检查网络或查看发布页。';
    } finally {
      try { await this.store.update(checkKey, Date.now()); }
      catch { this.auto = false; }
    }
  }

  dispose() { clearTimeout(this.timer); this.lifetime.abort(); }
}
