import http from 'node:http';
import net from 'node:net';
import type { AppConfig } from './config.js';

const SHIM_PATH = '/__t3k-https-shim.js';

/**
 * PiPedal's web client builds its server URLs as `ws://host:port/...` and `http://host:port/...`, which browsers
 * block on an HTTPS page. Behind an HTTPS tunnel this upgrades same-host URLs to the page's own scheme and host.
 */
const SHIM = `(() => {
  if (location.protocol !== 'https:') return;
  const fix = (value) => {
    try {
      const url = new URL(String(value), location.href);
      if (url.hostname !== location.hostname) return value;
      if (url.protocol === 'ws:') url.protocol = 'wss:';
      else if (url.protocol === 'http:') url.protocol = 'https:';
      else return value;
      url.host = location.host;
      return url.toString();
    } catch {
      return value;
    }
  };
  const NativeWebSocket = window.WebSocket;
  window.WebSocket = new Proxy(NativeWebSocket, {
    construct(target, args) {
      args[0] = fix(args[0]);
      return Reflect.construct(target, args);
    },
  });
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, init) => nativeFetch(typeof input === 'string' || input instanceof URL ? fix(input) : input, init);
  const nativeOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    return nativeOpen.call(this, method, fix(url), ...rest);
  };
  const nativeWindowOpen = window.open.bind(window);
  window.open = (url, ...rest) => nativeWindowOpen(url === undefined ? url : fix(url), ...rest);
  document.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (link) link.href = fix(link.href);
  }, true);
})();
`;

function publicAddress(req: http.IncomingMessage): { hostname: string; port: number } {
  const proto = String(req.headers['x-forwarded-proto'] ?? 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost').split(',')[0].trim();
  const url = new URL(`${proto === 'http' ? 'http' : 'https'}://${host}`);
  return { hostname: url.hostname, port: url.port ? Number(url.port) : proto === 'http' ? 80 : 443 };
}

function rewriteConfig(body: string, req: http.IncomingMessage): string {
  try {
    const config = JSON.parse(body) as Record<string, unknown>;
    const { hostname, port } = publicAddress(req);
    config.socket_server_address = hostname;
    config.socket_server_port = port;
    return JSON.stringify(config);
  } catch {
    return body;
  }
}

function injectShim(html: string): string {
  const tag = `<script src="${SHIM_PATH}"></script>`;
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (head) => head + tag) : tag + html;
}

/**
 * Serves PiPedal's web UI through an HTTPS tunnel (for example a Cloudflare Tunnel hostname pointing at this port).
 * Listens on localhost only by default; on the LAN, PiPedal is used directly.
 */
export function startPipedalProxy(config: AppConfig): http.Server | null {
  if (!config.pipedalProxyPort) return null;
  const target = new URL(config.pipedalUrl);
  const targetHost = target.hostname;
  const targetPort = Number(target.port || 80);
  const targetHostHeader = `${targetHost}:${targetPort}`;
  const targetOrigins = [`http://${targetHostHeader}`, `http://${targetHost}`];
  // PiPedal drops idle keep-alive connections, and reusing one fails the request.
  const agent = new http.Agent({ keepAlive: false });

  const server = http.createServer((req, res) => {
    if (req.url === SHIM_PATH) {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(SHIM);
      return;
    }
    const headers: http.OutgoingHttpHeaders = { ...req.headers, host: targetHostHeader };
    delete headers['accept-encoding'];
    delete headers.connection;
    delete headers['keep-alive'];

    const upstream = http.request(
      { host: targetHost, port: targetPort, method: req.method, path: req.url, headers, agent },
      (response) => {
        const outHeaders: http.OutgoingHttpHeaders = { ...response.headers };
        const location = response.headers.location;
        const origin = location && targetOrigins.find((o) => location.startsWith(o));
        if (location && origin) outHeaders.location = location.slice(origin.length) || '/';

        const path = (req.url ?? '').split('?')[0];
        const isConfig = path === '/var/config.json';
        const isHtml = String(response.headers['content-type'] ?? '').includes('text/html');
        if (!isConfig && !isHtml) {
          res.writeHead(response.statusCode ?? 502, outHeaders);
          response.pipe(res);
          return;
        }
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          const body = Buffer.from(isConfig ? rewriteConfig(text, req) : injectShim(text), 'utf8');
          delete outHeaders['content-length'];
          delete outHeaders['transfer-encoding'];
          delete outHeaders.etag;
          outHeaders['content-length'] = body.length;
          outHeaders['cache-control'] = 'no-cache';
          res.writeHead(response.statusCode ?? 502, outHeaders);
          res.end(body);
        });
      },
    );
    upstream.on('error', (e) => {
      if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`PiPedal is not reachable: ${e.message}`);
    });
    req.pipe(upstream);
  });

  server.on('upgrade', (req: http.IncomingMessage, socket: net.Socket, head: Buffer) => {
    const upstream = net.connect(targetPort, targetHost, () => {
      const lines = [`${req.method} ${req.url} HTTP/1.1`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const name = req.rawHeaders[i];
        lines.push(`${name}: ${name.toLowerCase() === 'host' ? targetHostHeader : req.rawHeaders[i + 1]}`);
      }
      upstream.write(`${lines.join('\r\n')}\r\n\r\n`);
      if (head.length) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    const close = () => {
      socket.destroy();
      upstream.destroy();
    };
    upstream.on('error', close);
    upstream.on('close', close);
    socket.on('error', close);
    socket.on('close', close);
  });

  server.listen(config.pipedalProxyPort, config.pipedalProxyHost, () => {
    console.log(`PiPedal web UI proxy on http://${config.pipedalProxyHost}:${config.pipedalProxyPort} → ${targetHostHeader}`);
  });
  server.on('error', (e) => console.warn(`PiPedal web UI proxy disabled: ${e.message}`));
  return server;
}
