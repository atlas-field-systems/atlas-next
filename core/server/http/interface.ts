import { createReadStream, statSync } from 'node:fs';
import { extname, normalize, relative, resolve, sep } from 'node:path';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';

interface StaticFile {
  path: string;
  size: number;
}

const contentTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

function pathname(req: IncomingMessage) {
  try { return new URL(req.url ?? '/', 'https://atlas.invalid').pathname; }
  catch { return; }
}

function safeFile(root: string, path: string): StaticFile | undefined {
  const file = resolve(root, '.' + normalize(path));
  const relativePath = relative(root, file);
  if (relativePath.startsWith('..') || relativePath.includes('..' + sep)) return;
  try {
    const stat = statSync(file);
    return stat.isFile() ? { path: file, size: stat.size } : undefined;
  }
  catch { return; }
}

function sendFile(res: ServerResponse, file: StaticFile, fallback = false) {
  const type = contentTypes[extname(file.path).toLowerCase()] ?? 'application/octet-stream';
  res.writeHead(200, {
    'content-type': type,
    'content-length': file.size,
    'cache-control': fallback ? 'no-cache' : 'public, max-age=31536000, immutable'
  });
  createReadStream(file.path).on('error', () => res.destroy()).pipe(res);
}

/**
 * Serves the built Command Interface without taking ownership of Core API paths.
 * Returning false leaves the request for the normal authenticated dispatcher.
 */
export function interfaceRequest(root: string, req: IncomingMessage, res: ServerResponse, index?: StaticFile) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const path = pathname(req);
  if (!path) return false;
  const shell = path === '/' || path === '/map' || path === '/login' || path.startsWith('/map/') || path.startsWith('/login/');
  const asset = path.startsWith('/assets/') && /\.[a-z0-9]+$/i.test(path);
  if (!shell && !asset) return false;
  const exact = asset ? safeFile(root, path) : undefined;
  if (exact) {
    if (req.method === 'HEAD') {
      res.writeHead(200, { 'content-type': contentTypes[extname(exact.path).toLowerCase()] ?? 'application/octet-stream', 'content-length': exact.size });
      res.end();
    } else sendFile(res, exact);
    return true;
  }
  if (asset) return false;
  if (!index) return false;
  if (req.method === 'HEAD') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-length': index.size, 'cache-control': 'no-cache' });
    res.end();
  } else sendFile(res, index, true);
  return true;
}

export function staticInterface(root: string, next: RequestListener): RequestListener {
  const directory = resolve(root);
  const index = safeFile(directory, '/index.html');
  const available = Boolean(index);
  return (req, res) => {
    if (available && interfaceRequest(directory, req, res, index)) return;
    next(req, res);
  };
}

const corsMethods = 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS';
const corsHeaders = 'Authorization, Content-Type, Atlas-Protocol-Version, Atlas-Asset-Protocol-Version, Atlas-Gateway-Id, Atlas-Plugin-Id, Idempotency-Key, X-Atlas-Session';

/** Adds CORS only for one explicitly configured browser origin. */
export function trustedCors(origin: string, next: RequestListener): RequestListener {
  const trusted = new URL(origin).origin;
  return (req, res) => {
    if (req.headers.origin !== trusted) return next(req, res);
    res.setHeader('access-control-allow-origin', trusted);
    res.setHeader('access-control-allow-credentials', 'true');
    res.setHeader('vary', 'Origin');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-methods': corsMethods,
        'access-control-allow-headers': corsHeaders,
        'access-control-max-age': '600'
      });
      res.end();
      return;
    }
    next(req, res);
  };
}
