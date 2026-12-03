import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { seed } from '../scripts/seed.js';

async function makeServer(t) {
  const dir = mkdtempSync(join(tmpdir(), 'novashop-test-'));
  const db = openDb(join(dir, 'shop.db'));
  seed(db);
  const server = createServer(createApp({ db }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { base, db };
}

async function request(base, path, options = {}) {
  const { method = 'GET', body, token, cookie } = options;
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers['x-cart-token'] = token;
  if (cookie) headers.cookie = cookie;
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  return {
    status: response.status,
    headers: response.headers,
    body: await response.json(),
  };
}

const CUSTOMER = {
  email: 'buyer@example.com',
  fullName: 'Ada Lovelace',
  address: '12 Analytical Way, London NW1',
};

test('catalog and health endpoints', async (t) => {
  const { base } = await makeServer(t);
  const health = await request(base, '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.status, 'ok');

  const list = await request(base, '/api/products');
  assert.equal(list.status, 200);
  assert.equal(list.body.products.length, 10);
  assert.ok(list.body.products.every((p) => p.priceCents > 0 && p.stock >= 0));

  const detail = await request(base, '/api/products/1');
  assert.equal(detail.status, 200);
  assert.equal(detail.body.product.name, 'Aurora Desk Lamp');
  assert.equal((await request(base, '/api/products/9999')).status, 404);
});

test('cart add and remove with validation', async (t) => {
  const { base } = await makeServer(t);
  const cart = await request(base, '/api/cart');
  assert.equal(cart.status, 200);
  const cookie = cart.headers.get('set-cookie').split(';')[0];
  assert.deepEqual(cart.body.items, []);

  const added = await request(base, '/api/cart/items', {
    method: 'POST', cookie, body: { productId: 2, quantity: 2 },
  });
  assert.equal(added.status, 201);
  assert.equal(added.body.items.length, 1);
  assert.equal(added.body.totals.itemCount, 2);
  assert.equal(added.body.totals.subtotalCents, 3700);
  assert.equal(added.body.totals.shippingCents, 995);

  const again = await request(base, '/api/cart/items', {
    method: 'POST', cookie, body: { productId: 2, quantity: 1 },
  });
  assert.equal(again.body.items[0].quantity, 3);

  assert.equal((await request(base, '/api/cart/items', {
    method: 'POST', cookie, body: { productId: 2, quantity: 0 },
  })).status, 400);
  assert.equal((await request(base, '/api/cart/items', {
    method: 'POST', cookie, body: { productId: 9999, quantity: 1 },
  })).status, 404);

  const removed = await request(base, `/api/cart/items/${again.body.items[0].id}`, { method: 'DELETE', cookie });
  assert.equal(removed.status, 200);
  assert.equal(removed.body.items.length, 0);
  assert.equal((await request(base, '/api/cart/items/12345', { method: 'DELETE', cookie })).status, 404);
});

test('checkout is transactional and clears the cart', async (t) => {
  const { base, db } = await makeServer(t);
  const token = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  await request(base, '/api/cart', { token });
  await request(base, '/api/cart/items', { method: 'POST', token, body: { productId: 1, quantity: 2 } });
  const before = db.prepare('SELECT stock FROM products WHERE id = 1').get().stock;

  const bad = await request(base, '/api/checkout', { method: 'POST', token, body: { ...CUSTOMER, email: 'bad' } });
  assert.equal(bad.status, 400);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = 1').get().stock, before);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 0);

  const result = await request(base, '/api/checkout', { method: 'POST', token, body: CUSTOMER });
  assert.equal(result.status, 201);
  const order = result.body.order;
  assert.equal(order.totalCents, 2 * 6400); // over $100 => free shipping
  assert.equal(order.items.length, 1);
  assert.equal(order.items[0].name, 'Aurora Desk Lamp');
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = 1').get().stock, before - 2);

  const cart = await request(base, '/api/cart', { token });
  assert.equal(cart.body.items.length, 0);

  const stored = await request(base, `/api/orders/${order.id}`);
  assert.equal(stored.status, 200);
  assert.equal(stored.body.order.email, CUSTOMER.email);
  assert.equal((await request(base, '/api/orders/9999')).status, 404);

  const empty = await request(base, '/api/checkout', { method: 'POST', token, body: CUSTOMER });
  assert.equal(empty.status, 400);
  assert.equal(empty.body.error.code, 'EMPTY_CART');
});

test('concurrent checkouts cannot oversell the last unit', async (t) => {
  const { base, db } = await makeServer(t);
  db.prepare('UPDATE products SET stock = 1 WHERE id = 3').run();
  const tokens = ['bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'cccccccccccccccccccccccccccccccc'];
  for (const token of tokens) {
    await request(base, '/api/cart', { token });
    const added = await request(base, '/api/cart/items', {
      method: 'POST', token, body: { productId: 3, quantity: 1 },
    });
    assert.equal(added.status, 201);
  }
  const results = await Promise.all(tokens.map((token) => request(base, '/api/checkout', {
    method: 'POST', token, body: CUSTOMER,
  })));
  const statuses = results.map((r) => r.status).sort();
  assert.deepEqual(statuses, [201, 409]);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = 3').get().stock, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM order_items').get().n, 1);
});

test('static SPA is served and traversal attempts are rejected', async (t) => {
  const { base } = await makeServer(t);
  const html = await fetch(`${base}/`);
  assert.equal(html.status, 200);
  assert.match(html.headers.get('content-type'), /text\/html/);
  assert.match(await html.text(), /NovaShop/);

  const script = await fetch(`${base}/app.js`);
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type'), /javascript/);

  // Encoded separators survive URL parsing; decodeURIComponent in the static
  // handler must still keep the resolved path inside public/.
  const traversal = await fetch(`${base}/%2e%2e%2f%2e%2e%2fpackage.json`);
  assert.equal(traversal.status, 403);
  const missing = await fetch(`${base}/does-not-exist.js`);
  assert.equal(missing.status, 404);
  const post = await fetch(`${base}/index.html`, { method: 'POST' });
  assert.equal(post.status, 405);
});
