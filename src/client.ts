export interface Profile {
  base: string;
  model: string;
  key: string;
}

export type Message = { role: 'user' | 'assistant'; content: string };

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

async function request(profile: Profile, path: string, signal: AbortSignal, payload?: object) {
  const headers: Record<string, string> = {};
  if (profile.key) headers.Authorization = `Bearer ${profile.key}`;
  if (payload) headers['Content-Type'] = 'application/json';
  const response = await fetch(profile.base + path, {
    method: payload ? 'POST' : 'GET', headers, signal, redirect: 'error',
    body: payload ? JSON.stringify(payload) : undefined
  });
  if (!response.ok) {
    await response.body?.cancel();
    const hints: Record<number, string> = {
      400: '检查模型 ID、上下文长度和流式支持', 401: '请检查 API Key',
      403: '请检查模型访问权限', 404: '请核对接口路径和模型 ID',
      429: '请求过于频繁或额度不足'
    };
    throw new Error(`HTTP ${response.status} · ${hints[response.status] || '请检查服务状态'}`);
  }
  return response;
}

export async function listModels(profile: Profile, signal: AbortSignal): Promise<string[]> {
  const response = await request(profile, '/models', signal);
  const json = await response.json() as { data?: { id?: unknown }[] };
  if (!Array.isArray(json?.data)) throw new Error('接口未返回模型列表，请手动输入模型 ID。');
  const ids = json.data.map(item => item?.id).filter((id): id is string => typeof id === 'string' && !!id);
  if (!ids.length) throw new Error('模型列表为空，请手动输入模型 ID。');
  return [...new Set(ids)].sort();
}

function contentOf(data: string, stream: boolean, usage?: (tokens: number) => void) {
  const json = JSON.parse(data);
  const tokens = json?.usage?.total_tokens;
  if (Number.isSafeInteger(tokens) && tokens >= 0) usage?.(tokens);
  if (json?.error) throw new Error('模型服务返回错误，请检查模型 ID 和服务状态。');
  const choice = json?.choices?.[0];
  const text = stream ? choice?.delta?.content : choice?.message?.content;
  const reason = choice?.finish_reason;
  return { text: typeof text === 'string' ? text : '', finished: typeof reason === 'string' && reason.length > 0 };
}

export async function chat(profile: Profile, messages: Message[], signal: AbortSignal, emit: (text: string) => void, usage?: (tokens: number) => void) {
  const response = await request(profile, '/chat/completions', signal, {
    model: profile.model, stream: true, messages
  });
  if (!response.body) throw new Error('服务返回了空响应。');
  if (response.headers.get('content-type')?.includes('application/json')) {
    const { text } = contentOf(await response.text(), false, usage);
    if (!text) throw new Error('响应中没有文本，请确认接口兼容 Chat Completions。');
    emit(text);
    return;
  }

  // UTF-8 characters and SSE data lines can both span multiple network chunks.
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let received = false;
  let finished = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split(/\r?\n/);
      pending = done ? '' : lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        if (data === '[DONE]') {
          if (!received) throw new Error('模型没有返回文本。');
          return;
        }
        const chunk = contentOf(data, true, usage);
        finished ||= chunk.finished;
        const { text } = chunk;
        if (text) {
          received = true;
          emit(text);
        }
      }
      if (done) break;
    }
    if (!received) throw new Error('未收到模型文本，请检查接口格式。');
    // Some compatible providers send a finish_reason but omit [DONE].
    if (!finished) throw new Error('流式回复提前中断，未收到结束标记，请重试。');
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
