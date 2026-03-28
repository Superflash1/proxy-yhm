const http = require('http');
const net = require('net');
const { URL } = require('url');
const WebSocket = require('ws');

const PORT = Number(process.env.PORT || 8080);
const AUTH_TOKEN = process.env.AUTH_TOKEN || 'change-me';

function isAuthorized(req) {
  const token = req.headers['x-auth-token'];
  return token && token === AUTH_TOKEN;
}

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    return sendJson(res, 200, { ok: true, service: 'proxy-gateway' });
  }

  if (!isAuthorized(req)) {
    return sendJson(res, 401, { ok: false, message: 'Unauthorized' });
  }

  if (!req.url) {
    return sendJson(res, 400, { ok: false, message: 'Invalid URL' });
  }

  let target;
  try {
    target = new URL(req.url);
  } catch {
    return sendJson(res, 400, { ok: false, message: 'Proxy URL must be absolute' });
  }

  const upstream = http.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || (target.protocol === 'https:' ? 443 : 80),
      path: `${target.pathname}${target.search}`,
      method: req.method,
      headers: {
        ...req.headers,
        host: target.host,
        'x-auth-token': undefined,
        'proxy-connection': undefined,
      },
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 500, upstreamRes.headers);
      upstreamRes.pipe(res);
    }
  );

  upstream.on('error', (err) => {
    res.writeHead(502);
    res.end(`Upstream error: ${err.message}`);
  });

  req.pipe(upstream);
});

server.on('connect', (req, clientSocket, head) => {
  if (!isAuthorized(req)) {
    clientSocket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    clientSocket.destroy();
    return;
  }

  const [host, portStr] = (req.url || '').split(':');
  const port = Number(portStr || 443);
  if (!host || Number.isNaN(port)) {
    clientSocket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    clientSocket.destroy();
    return;
  }

  const serverSocket = net.connect(port, host, () => {
    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head && head.length) {
      serverSocket.write(head);
    }
    serverSocket.pipe(clientSocket);
    clientSocket.pipe(serverSocket);
  });

  serverSocket.on('error', () => {
    clientSocket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    clientSocket.destroy();
  });
});

const wss = new WebSocket.Server({ noServer: true });

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'connected', message: 'WebSocket proxy gateway online' }));
});

server.on('upgrade', (req, socket, head) => {
  if (!isAuthorized(req)) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

server.listen(PORT, () => {
  console.log(`[server] proxy gateway listening on :${PORT}`);
});
