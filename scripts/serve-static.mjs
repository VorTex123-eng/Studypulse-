// Local proof server: serves the exported HTML files from out/ and mounts
// the same root api/*.js handlers that Vercel runs as Functions.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import circleHandler from '../api/circle.js';
import aiHandler from '../api/ai.js';

const port = Number(process.argv[2] || process.env.PORT || 3200);
const root = path.resolve(process.cwd(), 'out');
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff', '.woff2': 'font/woff2',
};

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { return raw; }
}

function adaptResponse(res) {
  return {
    setHeader: (name, value) => res.setHeader(name, value),
    status(code) {
      res.statusCode = code;
      return {
        json(data) {
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(data));
        },
      };
    },
  };
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname === '/api/circle' || url.pathname === '/api/ai') {
      req.query = Object.fromEntries(url.searchParams.entries());
      req.body = req.method === 'POST' ? await readBody(req) : {};
      const handler = url.pathname === '/api/circle' ? circleHandler : aiHandler;
      await handler(req, adaptResponse(res));
      return;
    }

    let pathname = decodeURIComponent(url.pathname);
    if (pathname === '/') pathname = '/index.html';
    // Extensionless page addresses prove the file connection by redirecting
    // to the actual exported HTML file.
    if (/^\/(today|circle|session|board|progress|diagnostic|account)$/.test(pathname)) {
      res.writeHead(308, { location: `${pathname}.html${url.search}` });
      res.end();
      return;
    }
    const file = path.resolve(root, `.${pathname}`);
    if (!file.startsWith(root + path.sep)) {
      res.writeHead(403); res.end('Forbidden'); return;
    }
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) {
      const notFound = await readFile(path.join(root, '404.html')).catch(() => null);
      res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
      res.end(notFound || 'Not found');
      return;
    }
    const data = await readFile(file);
    res.writeHead(200, {
      'content-type': types[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'content-length': data.length,
      'cache-control': pathname.endsWith('.html') ? 'no-cache' : 'public, max-age=31536000, immutable',
    });
    if (req.method !== 'HEAD') res.end(data); else res.end();
  } catch (error) {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(String(error?.message || error));
  }
});

server.listen(port, () => {
  console.log(`StudyPulse static HTML + API functions: http://localhost:${port}/index.html`);
});
