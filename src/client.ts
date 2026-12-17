export type Protocol = 'chat' | 'anthropic' | 'responses';

export interface Profile {
  base: string;
  model: string;
  key: string;
  protocol?: Protocol;
  maxOutputTokens?: number;
}

export function normalizeBase(input: string, protocol: Protocol = 'chat'): string {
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
  const base = url.href.replace(/\/+$/, '');
  const suffix = protocol === 'anthropic' ? '/messages' : protocol === 'responses' ? '/responses' : '/chat/completions';
  if (base.endsWith(suffix)) return base.slice(0, -suffix.length);
  if (/\/(?:chat\/completions|responses|messages)$/.test(base)) throw new Error('接口路径与所选协议不一致。');
  if (url.pathname === '/' && ['api.openai.com', 'api.anthropic.com'].includes(url.hostname)) return base + '/v1';
  return base;
}

export function makeProfile(previous: Profile | undefined, input: Profile, forget: boolean): Profile {
  const protocol = input.protocol ?? 'chat';
  if (!['chat', 'anthropic', 'responses'].includes(protocol)) throw new Error('请选择受支持的接口协议。');
  const base = normalizeBase(input.base, protocol);
  const model = input.model.trim();
  if (!model) throw new Error('请填写模型 ID。');
  // Never forward a saved key to a different endpoint, even on the same host.
  const retained = previous?.base === base ? previous.key : '';
  const key = forget ? '' : input.key.trim() || retained;
  if (key && !/^[\x21-\x7e]+$/.test(key)) throw new Error('API Key 包含无效字符。');
  const maxOutputTokens = protocol === 'chat' ? undefined : input.maxOutputTokens;
  if (maxOutputTokens !== undefined && (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1)) {
    throw new Error('最大输出 Token 必须为正整数。');
  }
  return { base, model, key, protocol, maxOutputTokens };
}

export function providerHeaders(profile: Profile): Record<string, string> {
  const headers: Record<string, string> = {};
  if (profile.protocol === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01';
    if (profile.key) headers['x-api-key'] = profile.key;
  } else if (profile.key) headers.Authorization = `Bearer ${profile.key}`;
  return headers;
}

export async function listModels(profile: Profile, signal: AbortSignal): Promise<string[]> {
  const response = await fetch(profile.base + '/models', {
    headers: providerHeaders(profile), signal, redirect: 'error'
  });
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
