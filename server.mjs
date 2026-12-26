import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 4173);
const routes = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/evidence-impact-lab/', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/evidence-impact-lab/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.mjs', ['app.mjs', 'text/javascript; charset=utf-8']],
  ['/evidence-impact-lab/app.mjs', ['app.mjs', 'text/javascript; charset=utf-8']],
  ['/src/engine.mjs', ['src/engine.mjs', 'text/javascript; charset=utf-8']],
  ['/evidence-impact-lab/src/engine.mjs', ['src/engine.mjs', 'text/javascript; charset=utf-8']],
  ['/data/scenario.mjs', ['data/scenario.mjs', 'text/javascript; charset=utf-8']],
  ['/evidence-impact-lab/data/scenario.mjs', ['data/scenario.mjs', 'text/javascript; charset=utf-8']],
]);

const server = createServer(async (request, response) => {
  if (request.method !== 'GET') {
    response.writeHead(405, { Allow: 'GET', 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('This local demo accepts GET requests only.');
    return;
  }

  const pathname = new URL(request.url || '/', `http://${request.headers.host || '127.0.0.1'}`).pathname;
  const route = routes.get(pathname);
  if (!route) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Not found.');
    return;
  }

  try {
    const filePath = resolve(root, route[0]);
    const body = await readFile(filePath);
    response.writeHead(200, {
      'Content-Type': route[1],
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    });
    response.end(body);
  } catch {
    response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Could not read the local demo file.');
  }
});

server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`Evidence Impact Lab listening at http://127.0.0.1:${port}\n`);
});
