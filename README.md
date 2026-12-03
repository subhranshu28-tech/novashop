# NovaShop

A small but complete storefront: a vanilla-JavaScript single-page app backed by a Node HTTP API and SQLite. No packages, no build step, no frontend framework.

## Problem it solves

Demo storefronts are usually front-end only: checkout "works" by clearing a local array. NovaShop implements real inventory and order persistence, including an atomic checkout so two shoppers can never buy the same last unit.

## Features

- Product grid, product detail, cart, checkout form and order confirmation in a hash-routed SPA.
- SQLite tables for `products`, `carts`, `cart_items`, `orders` and `order_items`.
- Checkout in one `BEGIN IMMEDIATE` transaction: re-check stock, decrement it, write the order with price snapshots, clear the cart.
- Server-side validation for quantities, product ids, cart tokens, emails and addresses; JSON errors with meaningful status codes.
- Free shipping over $100, otherwise a flat $9.95 (pure logic, unit tested).
- Cart identity via an `HttpOnly` cookie (`nova_cart`); API clients can send `X-Cart-Token` instead.
- Static file serving with traversal protection, deterministic seed data and tests using temporary databases.

## Stack

Node 26 (built-in `node:http`, `node:sqlite`, `node:crypto`), ESM, HTML/CSS/vanilla JS. Zero dependencies.

## Quickstart

```bash
cd novashop
npm run seed          # creates data/novashop.db and 10 products
npm start             # http://localhost:3000
npm test
```

Alternative port/database:

```bash
PORT=4300 DB_PATH=/tmp/my-shop.db npm start
```

Open `http://localhost:3000` and shop. The browser receives a cart cookie automatically.

## Architecture / file map

```
novashop/
├── package.json          # scripts: start, seed, test
├── src/
│   ├── db.js             # connection, PRAGMAs, schema
│   ├── logic.js          # pure pricing, stock and validation rules (no I/O)
│   ├── store.js          # SQLite queries + transactional checkout
│   ├── app.js            # HTTP routing, JSON parsing, errors, static files
│   └── server.js         # listener + graceful shutdown
├── scripts/seed.js       # deterministic product catalogue (re-runnable upsert)
├── public/
│   ├── index.html        # SPA shell
│   ├── styles.css        # responsive dark theme
│   └── app.js            # hash router, fetch calls, DOM rendering
└── test/
    ├── logic.test.js     # pricing/stock/validation unit tests
    └── api.test.js       # API smoke, checkout and oversell tests on temp DB
```

Logic has no database or HTTP dependency, so rules are directly unit testable. HTTP handlers only parse input, call the store and shape responses.

## API examples

```bash
curl http://localhost:3000/api/health
curl http://localhost:3000/api/products
curl http://localhost:3000/api/products/1

# Save the cookie issued by the API to keep the same cart.
curl -c cart.txt http://localhost:3000/api/cart
curl -b cart.txt -H 'Content-Type: application/json' \
  -d '{"productId":1,"quantity":2}' http://localhost:3000/api/cart/items
curl -b cart.txt http://localhost:3000/api/cart
curl -b cart.txt -H 'Content-Type: application/json' \
  -d '{"email":"buyer@example.com","fullName":"Ada Lovelace","address":"12 Analytical Way, London"}' \
  http://localhost:3000/api/checkout
curl http://localhost:3000/api/orders/1
curl -b cart.txt -X DELETE http://localhost:3000/api/cart/items/1
```

Non-browser clients may replace the cookie with `-H 'X-Cart-Token: <32 hex chars>'`.

Errors look like `{"error":{"code":"OUT_OF_STOCK","message":"Not enough stock available."}}` with HTTP 400/404/409 as appropriate.

## Tests

```bash
npm test
```

Runs `node --test` with `node:assert/strict`: unit tests for money, totals, quantity/stock/checkout validation, plus API tests against a temporary SQLite file (catalog, cart, checkout, concurrent oversell, static traversal). No ports are hard-coded in tests.

## Next steps

1. Add payment-provider intent IDs and a `payment_pending` → `paid` order state machine.
2. Add search, category filters and sorting to the catalog API and SPA.
3. Add user accounts and persistent carts that survive cookie deletion.
4. Add inventory replenishment + low-stock alerts and an admin product editor.
5. Add order email notifications and downloadable invoices.
