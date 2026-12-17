export interface Profile {
  base: string;
  model: string;
  key: string;
}

export function normalizeBase(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error('请输入完整的 Base URL，例如 https://api.openai.com/v1');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new Error('远程接口请使用 HTTPS，HTTP 仅支持本机回环地址。');
  }
  if (url.username || url.password || /[?#]/.test(url.href)) {
    throw new Error('请去掉 URL 中的登录信息、查询参数和片段。');
  }
  return url.href.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
}

export function makeProfile(previous: Profile | undefined, input: Profile, forget: boolean): Profile {
  const base = normalizeBase(input.base);
  const model = input.model.trim();
  if (!model) throw new Error('请填写模型 ID。');
  // Never forward a saved key to a different endpoint, even on the same host.
  const retained = previous?.base === base ? previous.key : '';
  const key = forget ? '' : input.key.trim() || retained;
  if (key && !/^[\x21-\x7e]+$/.test(key)) throw new Error('API Key 包含无效字符。');
  return { base, model, key };
}

export async function listModels(profile: Profile, signal: AbortSignal): Promise<string[]> {
  const headers: Record<string, string> = {};
  if (profile.key) headers.Authorization = `Bearer ${profile.key}`;
  const response = await fetch(profile.base + '/models', { headers, signal, redirect: 'error' });
  if (!response.ok) {
    await response.body?.cancel();
    const hints: Record<number, string> = {
      400: '请检查模型目录地址', 401: '请检查 API Key',
      403: '请检查模型访问权限', 404: '请核对接口路径，或手填模型 ID',
      429: '请求过于频繁或额度不足'
    };
    throw new Error(`HTTP ${response.status} · ${hints[response.status] || '请检查服务状态'}`);
  }
  const json = await response.json() as { data?: { id?: unknown }[] };
  if (!Array.isArray(json?.data)) throw new Error('接口未返回模型列表，请手动输入模型 ID。');
  const ids = json.data.map(item => item?.id).filter((id): id is string => typeof id === 'string' && !!id);
  if (!ids.length) throw new Error('模型列表为空，请手动输入模型 ID。');
  return [...new Set(ids)].sort();
}
