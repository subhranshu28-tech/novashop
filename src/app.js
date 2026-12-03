import { readFileSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ShopError } from './logic.js';
import { createStore, isValidCartToken, newCartToken } from './store.js';

const DEFAULT_PUBLIC_ROOT = fileURLToPath(new URL('../public/', import.meta.url));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendError(res, error) {
  if (!(error instanceof ShopError)) console.error('[novashop]', error);
  const status = error instanceof ShopError ? error.status : 500;
  const code = error instanceof ShopError ? error.code : 'INTERNAL_ERROR';
  const message = status === 500 ? 'An unexpected error occurred.' : error.message;
  sendJson(res, status, { error: { code, message } });
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 64 * 1024) {
      throw new ShopError('Request body is too large.', { status: 413, code: 'BODY_TOO_LARGE' });
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  let parsed;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ShopError('Request body must be valid JSON.', { code: 'INVALID_JSON' });
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ShopError('Request body must be a JSON object.', { code: 'INVALID_JSON' });
  }
  return parsed;
}

function cartTokenFrom(req, res) {
  const header = req.headers['x-cart-token'];
  const cookie = /(?:^|;\s*)nova_cart=([^;]+)/.exec(req.headers.cookie || '');
  let candidate = header;
  if (!candidate && cookie) {
    try {
      candidate = decodeURIComponent(cookie[1]);
    } catch {
      candidate = null;
    }
  }
  if (isValidCartToken(candidate)) return candidate;
  const token = newCartToken();
  res.setHeader('Set-Cookie', `nova_cart=${token}; Path=/; Max-Age=2592000; SameSite=Lax; HttpOnly`);
  return token;
}

function serveStatic(pathname, method, res, root) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    throw new ShopError('Malformed URL.', { code: 'MALFORMED_URL' });
  }
  if (decoded.includes('\0')) throw new ShopError('Malformed URL.', { code: 'MALFORMED_URL' });
  if (decoded === '/' || decoded === '') decoded = '/index.html';

  const base = resolve(root);
  const filePath = resolve(base, `.${decoded}`);
  if (filePath !== base && !filePath.startsWith(base + sep)) {
    throw new ShopError('Forbidden.', { status: 403, code: 'FORBIDDEN' });
  }
  let stat;
  try {
    stat = statSync(filePath);
  } catch {
    throw new ShopError('Not found.', { status: 404, code: 'NOT_FOUND' });
  }
  if (!stat.isFile()) throw new ShopError('Not found.', { status: 404, code: 'NOT_FOUND' });
  res.writeHead(200, {
    'Content-Type': MIME[extname(filePath).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  res.end(method === 'HEAD' ? undefined : readFileSync(filePath));
}

/** Returns an HTTP request handler. Kept separate from the listener for tests. */
export function createApp({ db, publicRoot = DEFAULT_PUBLIC_ROOT }) {
  const store = createStore(db);

  return async function app(req, res) {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const path = url.pathname;
      const method = req.method || 'GET';

      if (path.startsWith('/api/')) {
        if (path === '/api/health' && method === 'GET') {
          return sendJson(res, 200, { status: 'ok', service: 'novashop', time: new Date().toISOString() });
        }
        if (path === '/api/products' && method === 'GET') {
          return sendJson(res, 200, { products: store.getProducts() });
        }
        const productMatch = /^\/api\/products\/(\d+)$/.exec(path);
        if (productMatch && method === 'GET') {
          const product = store.getProduct(productMatch[1]);
          if (!product) throw new ShopError('Product not found.', { status: 404, code: 'PRODUCT_NOT_FOUND' });
          return sendJson(res, 200, { product });
        }
        if (path === '/api/cart' && method === 'GET') {
          const cart = store.ensureCart(cartTokenFrom(req, res));
          return sendJson(res, 200, cart);
        }
        if (path === '/api/cart/items' && method === 'POST') {
          const body = await readJson(req);
          const token = cartTokenFrom(req, res);
          const cart = store.addItem(token, body.productId, body.quantity ?? 1);
          return sendJson(res, 201, cart);
        }
        const itemMatch = /^\/api\/cart\/items\/(\d+)$/.exec(path);
        if (itemMatch && method === 'DELETE') {
          const cart = store.removeItem(cartTokenFrom(req, res), itemMatch[1]);
          return sendJson(res, 200, cart);
        }
        if (path === '/api/checkout' && method === 'POST') {
          const body = await readJson(req);
          const order = store.checkout(cartTokenFrom(req, res), body);
          return sendJson(res, 201, { order });
        }
        const orderMatch = /^\/api\/orders\/(\d+)$/.exec(path);
        if (orderMatch && method === 'GET') {
          return sendJson(res, 200, { order: store.getOrder(orderMatch[1]) });
        }
        throw new ShopError('API endpoint not found.', { status: 404, code: 'NOT_FOUND' });
      }

      if (method !== 'GET' && method !== 'HEAD') {
        throw new ShopError('Method not allowed.', { status: 405, code: 'METHOD_NOT_ALLOWED' });
      }
      return serveStatic(path, method, res, publicRoot);
    } catch (error) {
      if (!res.headersSent) sendError(res, error);
      else res.destroy();
    }
  };
}
