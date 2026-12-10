import { EventEmitter } from 'node:events';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';

export function relayTestClient(server: Server): typeof fetch {
  const handler = server.listeners('request')[0] as
    (req: IncomingMessage, res: ServerResponse) => Promise<void>;
  return async (input, init) => {
    const url = new URL(String(input));
    const chunks = init?.body ? [Buffer.from(String(init.body))] : [];
    const req = Object.assign(Readable.from(chunks), {
      headers: Object.fromEntries(new Headers(init?.headers)),
      method: init?.method || 'GET',
      url: url.pathname + url.search,
    }) as unknown as IncomingMessage;
    let status = 500;
    let responseBody = '';
    const res = Object.assign(new EventEmitter(), {
      writableEnded: false,
      destroyed: false,
      writeHead(code: number) { status = code; },
      end(body: string) {
        responseBody = body;
        this.writableEnded = true;
      },
    }) as unknown as ServerResponse;
    await handler(req, res);
    return new Response(status === 204 ? null : responseBody, { status });
  };
}
