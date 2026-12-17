import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import * as http from 'node:http';
import { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { makeProfile, Profile, providerHeaders } from './client';
import { adaptRequest, UnsupportedRequest } from './requests';
import { adaptReply } from './replies';

export type Traffic = 'catalog' | 'request' | 'success' | 'failed' | 'modelUnavailable';

function json(res: http.ServerResponse, status: number, body: object) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function fail(res: http.ServerResponse, status: number, message: string) {
  if (res.destroyed) return;
  if (res.headersSent) return res.destroy();
  json(res, status, { error: { message, type: 'gateway_error', code: status } });
}

// Each IDE instance sees an immutable set of models. Never route an unknown ID
// to a different provider, even if the default profile changes.
export async function startGateway(profiles: Profile[], notify: (event: Traffic, status?: number) => void = () => {}) {
  const routes = new Map<string, Profile>();
  for (const p of profiles) {
    const model = p.model.trim();
    if (!model || /[,\s\x00-\x1f]/.test(model)) throw new Error('原生模型 ID 不能为空或包含逗号、空格。');
    if (routes.has(model)) throw new Error(`模型 ID 重复：${model}，请只选择一个同名渠道。`);
    routes.set(model, makeProfile(undefined, p, false));
  }
  const models = [...routes.keys()];
  if (!models.length) throw new Error('请先选择模型。');
  const token = randomBytes(32).toString('hex');
  const pending = new Set<AbortController>();
  const server = http.createServer({ requestTimeout: 30000, headersTimeout: 10000 }, (req, res) => {
    void handle(req, res).catch(() => fail(res, 400, 'Invalid gateway request'));
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve(); });
  });
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  const url = `http://${host}`;

  async function handle(req: http.IncomingMessage, res: http.ServerResponse) {
    if (req.headers.host !== host || req.headers.origin || req.headers.authorization !== `Bearer ${token}`) {
      return fail(res, 401, 'Invalid gateway credentials');
    }
    const path = req.url?.split('?')[0];
    if (req.method === 'GET' && path === '/v1/models') {
      notify('catalog');
      return json(res, 200, { object: 'list', data: models.map(id => ({ id, object: 'model', owned_by: 'lullaby' })) });
    }
    if (req.method !== 'POST' || path !== '/v1/chat/completions') return fail(res, 404, 'Unsupported route');
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 32 * 1024 * 1024) return fail(res, 413, 'Request exceeds 32 MiB');
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks);
    const request = JSON.parse(body.toString('utf8'));
    const profile = routes.get(request?.model);
    if (!profile) {
      notify('modelUnavailable');
      return fail(res, 404, 'Choose an enabled model in the current conversation. No need to create a new chat.');
    }
    if (!Array.isArray(request.messages)) return fail(res, 400, 'Missing messages');

    let outgoing: ReturnType<typeof adaptRequest>;
    try { outgoing = adaptRequest(profile, request, body); }
    catch (error) {
      notify('failed', 400);
      return fail(res, 400, error instanceof UnsupportedRequest ? error.message : 'Invalid request for selected protocol');
    }
    const controller = new AbortController();
    pending.add(controller);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 300000);
    res.on('close', () => { if (!res.writableFinished) controller.abort(); });
    notify('request');
    try {
      const upstream = await fetch(profile.base + outgoing.path, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...providerHeaders(profile) },
        body: outgoing.body, redirect: 'error', signal: controller.signal
      });
      if (!upstream.ok || !upstream.body) {
        const status = upstream.ok ? 502 : upstream.status;
        await upstream.body?.cancel();
        notify('failed', status);
        return fail(res, status, `Model provider returned HTTP ${status}. Check your endpoint, key and model.`);
      }
      if (profile.protocol === 'anthropic' || profile.protocol === 'responses') {
        const reply = await adaptReply(profile.protocol, request, upstream);
        if (Symbol.asyncIterator in reply) {
          // Delay sending the status until the first valid frame. If conversion
          // fails later, terminate the stream without a misleading [DONE].
          res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          for await (const frame of reply) {
            if (!res.write(frame)) await once(res, 'drain', { signal: controller.signal });
          }
          res.end();
        } else json(res, 200, reply);
      } else {
        res.writeHead(200, {
          'Content-Type': upstream.headers.get('content-type') || (request.stream ? 'text/event-stream' : 'application/json'),
          'Cache-Control': 'no-store'
        });
        await pipeline(Readable.fromWeb(upstream.body), res);
      }
      notify('success');
    } catch {
      if (controller.signal.aborted && !timedOut) return;
      const code = timedOut ? 504 : 502;
      notify('failed', code);
      fail(res, code, timedOut ? 'Model request timed out' : 'Model gateway request failed. Check endpoint and protocol.');
    } finally {
      pending.delete(controller);
      clearTimeout(timer);
    }
  }

  return {
    get inFlight() { return pending.size; },
    models,
    env: {
      AGY_LLM_GATEWAY_URL: url,
      AGY_LLM_GATEWAY_API_KEY: token,
      AGY_LLM_GATEWAY_WIRE_PROTOCOL: 'openai',
      AGY_LLM_GATEWAY_TIER_FLASH_LITE: models[0],
      AGY_LLM_GATEWAY_TIER_FLASH: models[0],
      AGY_LLM_GATEWAY_TIER_PRO: models[0]
    },
    dispose() {
      for (const controller of pending) controller.abort();
      server.close();
      server.closeAllConnections();
      routes.clear();
    }
  };
}
