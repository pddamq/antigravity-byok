import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { Protocol } from './client';
import type { ChatRequest } from './requests';

type Upstream = Exclude<Protocol, 'chat'>;
type Usage = { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
type Block = {
  type: string; id?: string; text?: string; refusal?: string; name?: string; input?: object;
  call_id?: string; arguments?: string; content?: Block[];
};
type Reply = {
  content?: Block[]; output?: Block[]; usage?: Usage; stop_reason?: string; status?: string;
  error?: unknown; incomplete_details?: { reason?: string };
};
type Event = {
  type: string; index?: number; output_index?: number; content_index?: number; item_id?: string;
  message?: Reply; response?: Reply; item?: Block; content_block?: Block; arguments?: string; text?: string;
  delta?: string | { type: string; text?: string; partial_json?: string; stop_reason?: string }; usage?: Usage;
};
type Tool = { id: string; type: 'function'; function: { name: string; arguments: string } };
type Delta = { role?: 'assistant'; content?: string; tool_calls?: { index: number; id?: string; type?: 'function'; function: { name?: string; arguments: string } }[] };

// Split SSE on blank lines, not network chunks. CRLF and UTF-8 characters may
// both cross chunk boundaries; multiple data: lines form a single event.
export async function* events<T = Event>(response: Response): AsyncGenerator<T> {
  const decoder = new TextDecoder();
  let pending = '';
  const body = Readable.fromWeb(response.body!);
  try {
    for await (const bytes of body) {
      pending += decoder.decode(bytes, { stream: true });
      const frames = pending.split(/\r?\n\r?\n/);
      pending = frames.pop()!;
      if (pending.length > 16 * 1024 * 1024) throw new Error('Upstream event too large');
      for (const frame of frames) {
        if (/^data:\s*\[DONE\]\s*$/m.test(frame)) return;
        const event = parseFrame<T>(frame);
        if (event) yield event;
      }
    }
    const last = parseFrame<T>(pending + decoder.decode());
    if (last) yield last;
  } finally { body.destroy(); }
}

function parseFrame<T>(frame: string): T | undefined {
  const lines = frame.split(/\r?\n/);
  const data = lines.filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n').trim();
  if (!data || data === '[DONE]') return;
  const value = JSON.parse(data);
  if (value.error) throw new Error('Upstream error');
  value.type ??= lines.find(line => line.startsWith('event:'))?.slice(6).trim();
  return value;
}

class Completion {
  private readonly tools = new Map<number, Tool>();
  private readonly texts = new Map<string, string>();
  private usage?: Usage;
  private reason?: string;
  private readonly metadata: { id: string; created: number; model: string };

  constructor(private protocol: Upstream, model: string) {
    this.metadata = { id: `chatcmpl-${randomUUID()}`, created: Math.floor(Date.now() / 1000), model };
  }

  private addText(value: string | undefined, key: string, fallback = false): Delta[] {
    if (!value) return [];
    const current = this.texts.get(key) || '';
    if (fallback && !value.startsWith(current)) throw new Error('Conflicting text data');
    const piece = fallback ? value.slice(current.length) : value;
    if (!piece) return [];
    this.texts.set(key, current + piece);
    return [{ content: piece }];
  }

  private tool(index: number, block: Block): Delta[] {
    const id = this.protocol === 'anthropic' ? block.id : block.call_id;
    if (!id || !block.name) throw new Error('Invalid tool call');
    const previous = this.tools.get(index);
    const args = block.type === 'tool_use'
      ? (block.input && Object.keys(block.input).length ? JSON.stringify(block.input) : '') : block.arguments || '';
    if (previous) {
      if (previous.id !== id) throw new Error('Conflicting tool call identifiers');
      return this.arguments(index, args, true);
    }
    const call: Tool = { id, type: 'function', function: { name: block.name, arguments: args } };
    const slot = this.tools.size;
    this.tools.set(index, call);
    return [{ tool_calls: [{ ...call, index: slot, function: { ...call.function } }] }];
  }

  private arguments(index: number, value: string, full = false): Delta[] {
    const call = this.tools.get(index);
    if (!call) throw new Error('Unknown tool call');
    if (!value) return [];
    const current = call.function.arguments;
    if (full && !value.startsWith(current)) throw new Error('Conflicting tool arguments');
    const piece = full ? value.slice(current.length) : value;
    if (!piece) return [];
    call.function.arguments += piece;
    const slot = [...this.tools.keys()].indexOf(index);
    return [{ tool_calls: [{ index: slot, function: { arguments: piece } }] }];
  }

  private item(block: Block, index: number): Delta[] {
    if (block.type === 'tool_use' || block.type === 'function_call') return this.tool(index, block);
    if (block.type === 'text') return this.addText(block.text, `${index}:0`, true);
    if (block.type !== 'message') return [];
    return (block.content || []).flatMap((part, n) => this.addText(
      part.type === 'refusal' ? part.refusal : part.type === 'output_text' ? part.text : undefined, `${index}:${n}`, true));
  }

  private complete(reply: Reply): Delta[] {
    if (reply.error || (reply.status && !['completed','incomplete'].includes(reply.status))) throw new Error('Provider failure');
    this.usage = reply.usage ?? this.usage;
    this.reason = reply.stop_reason ?? reply.incomplete_details?.reason ?? this.reason;
    if (reply.status === 'incomplete' && !['max_output_tokens', 'content_filter'].includes(this.reason || '')) {
      throw new Error('Incomplete response');
    }
    const blocks = this.protocol === 'anthropic' ? reply.content : reply.output;
    return (blocks || []).flatMap((block, i) => this.item(block, i));
  }

  private anthropic(event: Event): Delta[] {
    const index = event.index ?? 0;
    const delta = typeof event.delta === 'object' ? event.delta : undefined;
    switch (event.type) {
      case 'message_start': this.usage = event.message?.usage; break;
      case 'content_block_start': return this.item(event.content_block!, index);
      case 'content_block_delta':
        if (delta?.type === 'text_delta') return this.addText(delta.text, `${index}:0`);
        if (delta?.type === 'input_json_delta') return this.arguments(index, delta.partial_json || '');
        break;
      case 'message_delta':
        this.reason = delta?.stop_reason ?? this.reason;
        if (event.usage) this.usage = { ...this.usage, ...event.usage };
        break;
    }
    return [];
  }

  private responses(event: Event): Delta[] {
    const index = event.output_index ?? 0;
    const key = `${index}:${event.content_index ?? 0}`;
    switch (event.type) {
      case 'response.output_item.added':
      case 'response.output_item.done': return this.item(event.item!, index);
      case 'response.output_text.delta':
      case 'response.refusal.delta': return this.addText(typeof event.delta === 'string' ? event.delta : undefined, key);
      case 'response.output_text.done': return this.addText(event.text, key, true);
      case 'response.function_call_arguments.delta': return this.arguments(index, typeof event.delta === 'string' ? event.delta : '');
      case 'response.function_call_arguments.done': return this.arguments(index, event.arguments || '', true);
      case 'response.completed': return this.complete(event.response!);
      case 'response.incomplete': return this.complete({ ...event.response, status: 'incomplete' });
    }
    return [];
  }

  async *read(response: Response): AsyncGenerator<Delta> {
    if (response.headers.get('content-type')?.includes('application/json')) {
      yield* this.complete(await response.json() as Reply);
    } else {
      let ended = false;
      for await (const event of events(response)) {
        if (['error','response.failed','response.cancelled'].includes(event.type)) throw new Error('Upstream error');
        if (this.protocol === 'anthropic') {
          yield* this.anthropic(event);
          ended = event.type === 'message_stop';
        } else {
          yield* this.responses(event);
          ended = event.type === 'response.completed' || event.type === 'response.incomplete';
        }
        if (ended) break;
      }
      if (!ended) throw new Error('Stream ended without completion');
    }
    if (!this.texts.size && !this.tools.size && this.finish === 'stop') throw new Error('Empty reply');
    for (const [index, tool] of this.tools) {
      if (!tool.function.arguments && this.protocol === 'anthropic') yield* this.arguments(index, '{}');
      const args = JSON.parse(tool.function.arguments);
      if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Invalid tool arguments');
    }
  }

  private get finish() {
    if (this.reason === 'max_tokens' || this.reason === 'max_output_tokens') return 'length';
    if (this.reason === 'content_filter' || this.reason === 'refusal') return 'content_filter';
    if (this.reason === 'tool_use' && !this.tools.size) throw new Error('Missing tool call');
    return this.tools.size ? 'tool_calls' : 'stop';
  }

  private get counts() {
    const usage = this.usage;
    if (!usage) return undefined;
    const input = (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
    const output = usage.output_tokens ?? 0;
    return { prompt_tokens: input, completion_tokens: output, total_tokens: input + output };
  }

  json() {
    const message = { role: 'assistant', content: [...this.texts.values()].join('') || null,
      tool_calls: this.tools.size ? [...this.tools.values()] : undefined };
    return { ...this.metadata, object: 'chat.completion', choices: [{ index: 0, message, finish_reason: this.finish }], usage: this.counts };
  }

  async *stream(response: Response, includeUsage: boolean) {
    const frame = (delta: Delta, finish_reason: string | null = null) => `data: ${JSON.stringify({ ...this.metadata,
      object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
    let started = false;
    for await (const delta of this.read(response)) {
      if (!started) { yield frame({ role: 'assistant' }); started = true; }
      yield frame(delta);
    }
    yield frame({}, this.finish);
    if (includeUsage && this.counts) {
      yield `data: ${JSON.stringify({ ...this.metadata, object: 'chat.completion.chunk', choices: [], usage: this.counts })}\n\n`;
    }
    yield 'data: [DONE]\n\n';
  }
}

export async function adaptReply(protocol: Upstream, req: ChatRequest, response: Response) {
  const completion = new Completion(protocol, req.model);
  if (req.stream) return completion.stream(response, !!req.stream_options?.include_usage);
  for await (const _ of completion.read(response)) { /* Accumulate the complete message. */ }
  return completion.json();
}
