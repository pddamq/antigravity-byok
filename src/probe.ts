import { createHash, randomBytes } from 'node:crypto';
import type { SecretStorage } from 'vscode';
import { makeProfile, Profile, providerHeaders } from './client';
import type { Entry } from './library';
import { adaptRequest, ChatRequest } from './requests';
import { adaptReply, events } from './replies';

export type Capability = {
  status: 'agent' | 'text' | 'partial' | 'error';
  detail: string;
  checkedAt: number;
  stream: boolean;
  firstMs?: number;
  tokensPerSecond?: number;
};

type Piece = { content?: string | null; tool_calls?: {index?: number; id?: string; function?: { name?: string; arguments?: string }}[] };
type Frame = { error?: unknown; choices?: { delta?: Piece; message?: Piece; finish_reason?: string }[];
  usage?: {completion_tokens?: number} };
const functionName = 'lullaby_check';
const tool: NonNullable<ChatRequest['tools']>[number] = {
  type: 'function', function: { name: functionName, description: 'Return a random confirmation code.',
    parameters: { type: 'object', properties: { nonce: { type: 'string' } }, required: ['nonce'], additionalProperties: false } }
};

class ProbeFailure extends Error {}

async function round(profile: Profile, messages: ChatRequest['messages'], signal: AbortSignal) {
  const request: ChatRequest = { model: profile.model, messages, tools: [tool], stream: true,
    max_completion_tokens: 256, stream_options: { include_usage: true } };
  const outgoing = adaptRequest(profile, request, Buffer.from(JSON.stringify(request)));
  const started = performance.now();
  const response = await fetch(profile.base + outgoing.path, {
    method: 'POST', body: outgoing.body, signal, redirect: 'error',
    headers: { 'Content-Type': 'application/json', ...providerHeaders(profile) }
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    const hints: Record<number,string> = { 400: '请检查协议、工具和参数支持', 401: '请检查密钥', 403: '请检查模型权限',
      404: '请检查路径和模型 ID', 422: '请求参数不兼容', 429: '限流或额度不足' };
    throw new ProbeFailure(`HTTP ${response.status} · ${hints[response.status] || '上游请求失败'}`);
  }
  const stream = response.headers.get('content-type')?.toLowerCase().includes('text/event-stream') ?? false;
  async function* frames(): AsyncGenerator<Frame> {
    if (profile.protocol === 'anthropic' || profile.protocol === 'responses') {
      const reply = await adaptReply(profile.protocol, request, response);
      if (Symbol.asyncIterator in reply) {
        for await (const frame of reply) {
          const data = frame.slice(5).trim();
          if (data !== '[DONE]') yield JSON.parse(data);
        }
      } else yield reply;
    } else if (stream) yield* events<Frame>(response);
    else yield await response.json() as Frame;
  }

  let content = '', id = '', name = '', args = '', finish = '';
  let firstMs: number | undefined, tokens: number | undefined;
  for await (const frame of frames()) {
    if (frame.error) throw new ProbeFailure('上游返回错误事件');
    const choice = frame.choices?.[0];
    if (frame.usage?.completion_tokens) tokens = frame.usage.completion_tokens;
    if (!choice) continue;
    const part = choice.delta ?? choice.message;
    if (part?.content || part?.tool_calls?.length) firstMs ??= Math.round(performance.now() - started);
    content += part?.content ?? '';
    for (const call of part?.tool_calls ?? []) {
      if ((call.index ?? 0) !== 0 || (id && call.id && id !== call.id)) throw new ProbeFailure('返回了多次工具调用');
      id ||= call.id || '';
      name += call.function?.name || '';
      args += call.function?.arguments || '';
    }
    if (content.length + args.length + name.length + id.length > 32768) throw new ProbeFailure('探测回复超出限制');
    finish = choice.finish_reason || finish;
  }
  if (stream && !finish) throw new ProbeFailure('流式回复缺少完成标记');
  if (finish && !['tool_calls', 'stop'].includes(finish)) throw new ProbeFailure('回复被截断或过滤');
  const elapsed = performance.now() - started;
  return { stream, content, name, id, args, firstMs,
    rate: tokens && Number.isSafeInteger(tokens) && tokens > 0 ? Math.round(tokens * 1000 / Math.max(1, elapsed)) : undefined };
}

// The second nonce is generated only after the first call, so a model cannot
// pass by repeating the initial prompt. No tool is registered or executed.
export async function probeModel(profile: Profile, cancel: AbortSignal): Promise<Capability> {
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(30000)]);
  let stage = '工具调用';
  let stream = false, firstMs: number | undefined, tokensPerSecond: number | undefined;
  const result = (status: Capability['status'], detail: string): Capability => ({
    status, detail, stream, firstMs, tokensPerSecond, checkedAt: Date.now()
  });
  try {
    signal.throwIfAborted();
    const target = makeProfile(undefined, profile, false);
    const nonce = randomBytes(6).toString('hex');
    const messages: ChatRequest['messages'] = [{ role: 'user', content:
      `Call ${functionName} exactly once with nonce "${nonce}". After the tool returns, reply with only its confirmation code.` }];
    const first = await round(target, messages, signal);
    stream = first.stream;
    firstMs = first.firstMs;
    if (!first.name && !first.id && first.content.trim()) {
      tokensPerSecond = first.rate;
      return result('text', '收到文本，但未返回工具调用');
    }
    if (!first.id || first.name !== functionName) return result('partial', '工具名称或调用 ID 不匹配');
    let input;
    try { input = JSON.parse(first.args); } catch { return result('partial', '工具参数不是有效 JSON'); }
    if (input?.nonce !== nonce || Object.keys(input).length !== 1) return result('partial', '工具参数校验失败');
    stage = '结果回传';
    const code = randomBytes(8).toString('hex');
    messages.push({ role: 'assistant', content: first.content || null, tool_calls: [
      { type: 'function', id: first.id, function: {name: functionName, arguments: first.args} }
    ] }, { role:'tool', tool_call_id: first.id, content: JSON.stringify({ code }) });
    signal.throwIfAborted();
    const second = await round(target, messages, signal);
    stream = stream && second.stream;
    firstMs = second.firstMs;
    tokensPerSecond = second.rate;
    if (second.name || second.id || second.content.trim() !== code) return result('partial', '工具已调用，但返回值未通过校验');
    if (!stream) return result('partial', '工具往返成功，但未验证原生 SSE 流式响应');
    return result('agent', 'SSE、工具参数和结果回传均通过');
  } catch (error) {
    cancel.throwIfAborted();
    const reason = signal.aborted ? '探测超时' : error instanceof ProbeFailure ? error.message : '网络或响应格式异常';
    return result('error', `${stage}：${reason}`);
  }
}

const cacheKey = (entry: Entry) => `lullaby.probe.v1.${entry.id}`;
function fingerprint(p: Entry) {
  return createHash('sha256').update(JSON.stringify([p.base, p.model, p.protocol ?? 'chat', p.maxOutputTokens, p.key])).digest('hex');
}

export class ProbeCache {
  constructor(private secrets: SecretStorage) {}

  async get(entry: Entry): Promise<Capability | undefined> {
    try {
      const record = JSON.parse(await this.secrets.get(cacheKey(entry)) || 'null');
      if (!record || record.fingerprint !== fingerprint(entry)) return;
      const ttl = record.result.status === 'agent' ? 86400000 : 600000;
      const age = Date.now() - record.result.checkedAt;
      if (age >= 0 && age < ttl) return record.result;
    } catch { /* A missing or corrupt optional cache must not prevent startup. */ }
  }

  async put(entry: Entry, result: Capability) {
    await this.secrets.store(cacheKey(entry), JSON.stringify({fingerprint: fingerprint(entry), result}));
  }

  async remove(entry: Entry) { await this.secrets.delete(cacheKey(entry)); }
}
