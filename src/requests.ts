import type { Profile } from './client';

type Part = { type: string; text?: string; image_url?: { url: string; detail?: string } };
type Message = {
  role: 'system' | 'developer' | 'user' | 'assistant' | 'tool';
  content?: string | Part[] | null;
  tool_call_id?: string;
  tool_calls?: { type: 'function'; id: string; function: { name: string; arguments: string } }[];
};
type Tool = { type: 'function'; function: { name: string; parameters?: object; description?: string; strict?: boolean } };
export type ChatRequest = {
  model: string; messages: Message[]; stream?: boolean; stream_options?: { include_usage?: boolean };
  tools?: Tool[]; tool_choice?: 'auto' | 'none' | 'required' | { type: 'function'; function: { name: string } };
  parallel_tool_calls?: boolean; temperature?: number; top_p?: number; max_tokens?: number;
  max_completion_tokens?: number; stop?: string | string[]; reasoning_effort?: string;
  response_format?: { type: string; json_schema?: {name: string; schema: object; strict?: boolean} };
};

export class UnsupportedRequest extends Error {}

function parts(message: Message): Part[] {
  if (message.content == null || message.content === '') return [];
  if (typeof message.content === 'string') return [{ type: 'text', text: message.content }];
  if (!Array.isArray(message.content)) throw new UnsupportedRequest('Invalid message content');
  return message.content;
}

function text(part: Part) {
  if (part.type !== 'text' || typeof part.text !== 'string') throw new UnsupportedRequest('Unsupported content type');
  return part.text;
}

function anthropicPart(part: Part) {
  if (part.type === 'text') return { type: 'text', text: text(part) };
  const url = part.image_url?.url;
  if (part.type === 'image_url' && url) {
    const data = /^data:(image\/(?:jpeg|png|gif|webp));base64,(.+)$/.exec(url);
    if (data) return { type: 'image', source: { type: 'base64', media_type: data[1], data: data[2] } };
    if (url.startsWith('https://')) return { type: 'image', source: { type: 'url', url } };
  }
  throw new UnsupportedRequest('Unsupported Anthropic content type');
}

function toolInput(value: string) {
  try {
    const parsed = JSON.parse(value || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch { /* Never send malformed tool arguments or echo their contents. */ }
  throw new UnsupportedRequest('Invalid function arguments in history');
}

function tokenLimit(req: ChatRequest, cap?: number) {
  const limit = req.max_completion_tokens ?? req.max_tokens;
  if (!limit || limit < 1) return cap;
  return cap ? Math.min(cap, limit) : limit;
}

function messagesRequest(req: ChatRequest, cap = 8192) {
  const system: string[] = [];
  const messages: {role: 'user' | 'assistant'; content: object[]}[] = [];
  for (const message of req.messages) {
    const content = parts(message);
    if (message.role === 'system' || message.role === 'developer') {
      system.push(...content.map(text));
      continue;
    }
    const role = message.role === 'tool' ? 'user' : message.role;
    const blocks: object[] = [];
    if (message.role === 'tool') {
      if (!message.tool_call_id) throw new UnsupportedRequest('Missing tool_call_id');
      blocks.push({ type: 'tool_result', tool_use_id: message.tool_call_id,
        content: typeof message.content === 'string' ? message.content : content.map(anthropicPart) });
    } else {
      blocks.push(...content.filter(part => part.type !== 'text' || part.text).map(anthropicPart));
      for (const call of message.tool_calls ?? []) {
        blocks.push({ type: 'tool_use', id: call.id, name: call.function.name, input: toolInput(call.function.arguments) });
      }
    }
    if (!blocks.length) continue;
    // Parallel tool results must be returned in one user turn immediately after tool_use.
    const previous = messages.at(-1);
    if (previous?.role === role) previous.content.push(...blocks);
    else messages.push({ role, content: blocks });
  }
  const tools = req.tools?.map(({ function: fn }) => ({ name: fn.name, description: fn.description,
    input_schema: fn.parameters ?? { type: 'object', properties: {} } }));
  const choice = req.tool_choice;
  const selection = typeof choice === 'object' && choice ? { type: 'tool', name: choice.function.name }
    : { type: choice === 'required' ? 'any' : choice || 'auto' };
  const format = req.response_format?.json_schema;
  return {
    model: req.model, stream: !!req.stream, messages, system: system.join('\n\n') || undefined,
    max_tokens: tokenLimit(req, cap), temperature: req.temperature, top_p: req.temperature == null ? req.top_p : undefined,
    stop_sequences: typeof req.stop === 'string' ? [req.stop] : req.stop,
    tools: tools?.length ? tools : undefined,
    tool_choice: tools?.length ? { ...selection, disable_parallel_tool_use: choice !== 'none' && req.parallel_tool_calls === false ? true : undefined } : undefined,
    output_config: format ? { format: { type: 'json_schema', schema: format.schema } } : undefined
  };
}

function responsesRequest(req: ChatRequest, cap?: number) {
  const input: object[] = [];
  const inputPart = (part: Part) => part.type === 'image_url' && part.image_url?.url
    ? { type: 'input_image', image_url: part.image_url.url, detail: part.image_url.detail || 'auto' }
    : { type: 'input_text', text: text(part) };
  for (const message of req.messages) {
    const content = parts(message);
    if (message.role === 'tool') {
      if (!message.tool_call_id) throw new UnsupportedRequest('Missing tool_call_id');
      input.push({ type: 'function_call_output', call_id: message.tool_call_id,
        output: content.some(part => part.type === 'image_url') ? content.map(inputPart) : content.map(text).join('\n') });
      continue;
    }
    if (content.length) {
      // The Responses easy-input form accepts assistant history as a string;
      // output_text objects belong to provider-generated output messages.
      const items = message.role === 'assistant' ? content.map(text).join('') : content.map(inputPart);
      input.push({ role: message.role, content: items });
    }
    for (const call of message.tool_calls ?? []) {
      input.push({ type: 'function_call', call_id: call.id, name: call.function.name, arguments: call.function.arguments || '{}' });
    }
  }
  const choice = req.tool_choice;
  const format = req.response_format;
  return {
    model: req.model, stream: !!req.stream, store: false, input,
    max_output_tokens: tokenLimit(req, cap), temperature: req.temperature, top_p: req.top_p,
    reasoning: req.reasoning_effort ? { effort: req.reasoning_effort } : undefined,
    text: format ? { format: { type: format.type, ...format.json_schema } } : undefined,
    tools: req.tools?.map(({ function: fn }) => ({ type: 'function', name: fn.name, description: fn.description,
      parameters: fn.parameters ?? { type: 'object', properties: {} }, strict: fn.strict ?? false })),
    parallel_tool_calls: req.parallel_tool_calls,
    tool_choice: choice && typeof choice === 'object' ? { type: 'function', name: choice.function.name } : choice
  };
}

export function adaptRequest(profile: Profile, req: ChatRequest, raw: Buffer) {
  if (!profile.protocol || profile.protocol === 'chat') return { path: '/chat/completions', body: raw };
  if (req.tools?.some(tool => tool.type !== 'function' || !tool.function?.name)) {
    throw new UnsupportedRequest('Only function tools are supported');
  }
  const anthropic = profile.protocol === 'anthropic';
  const payload = anthropic ? messagesRequest(req, profile.maxOutputTokens) : responsesRequest(req, profile.maxOutputTokens);
  return { path: anthropic ? '/messages' : '/responses', body: JSON.stringify(payload) };
}
