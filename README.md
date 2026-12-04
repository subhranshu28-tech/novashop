# NovaShop

**A dependency-free storefront with a real checkout flow — Node's built-in HTTP server and SQLite, no framework and no npm packages.**

![Node](https://img.shields.io/badge/node-%3E%3D22.5-339933?logo=node.js&logoColor=white)
![Runtime dependencies](https://img.shields.io/badge/runtime%20deps-0-2ea44f)
![Tests](https://img.shields.io/badge/tests-node%20--test-4c1)

NovaShop is a small but complete e-commerce demo: a seeded product catalog, a server-side cart tied to an HttpOnly cookie, stock-aware checkout, and durable orders in SQLite. The browser UI is plain HTML, CSS, and JavaScript, so the whole app starts without an install step and stays easy to read.

## Highlights

- Product catalog with categories, badges, prices, and stock counts
- Server-side cart addressed by the `nova_cart` cookie or an `X-Cart-Token` header
- Quantity and stock validation on every cart change
- Transactional checkout that reserves stock, snapshots line items, and writes the order atomically
- Shipping rules: free over **$100.00**, otherwise a flat **$9.95**
- All money stored as integer cents to avoid floating-point drift
- Zero runtime dependencies — uses `node:http`, `node:sqlite`, and `node:crypto`

## Quick start

Requires **Node.js 22.5+** (for the built-in `node:sqlite` module).

```bash
# 1. Create data/novashop.db and insert the demo catalog
npm run seed

# 2. Start the server
npm start
# NovaShop listening on http://localhost:3000
```

There is nothing to install — the project has no runtime dependencies. Open <http://localhost:3000> to browse the storefront.

Run the test suite:

```bash
npm test
```

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Service health |
| `GET` | `/api/products` | List the catalog |
| `GET` | `/api/products/:id` | Fetch one product |
| `GET` | `/api/cart` | Read the current cart and totals |
| `POST` | `/api/cart/items` | Add `{ "productId": 1, "quantity": 2 }` |
| `DELETE` | `/api/cart/items/:id` | Remove a cart line |
| `POST` | `/api/checkout` | Place an order with `{ "email", "fullName", "address" }` |
| `GET` | `/api/orders/:id` | Read a placed order |

The cart is identified by an HttpOnly cookie, so a client that keeps cookies (a browser or `curl -c/-b`) keeps the same cart across requests.

```bash
# Add an item and place an order with curl
curl -c cookies.txt -X POST http://localhost:3000/api/cart/items \
  -H 'content-type: application/json' \
  -d '{"productId":1,"quantity":1}'

curl -b cookies.txt -X POST http://localhost:3000/api/checkout \
  -H 'content-type: application/json' \
  -d '{"email":"ada@example.com","fullName":"Ada Lovelace","address":"12 Analytical Engine Way"}'
```

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DB_PATH` | `data/novashop.db` | SQLite database file |

## Project layout

```
novashop/
├── src/
│   ├── server.js     # HTTP listener and graceful shutdown
│   ├── app.js        # Routing, static files, JSON helpers
│   ├── store.js      # Catalog, cart, checkout, order queries
│   ├── logic.js      # Pure pricing, validation, and stock rules
│   └── db.js         # SQLite schema and connection setup
├── public/           # Vanilla HTML/CSS/JS storefront
├── scripts/seed.js   # Demo catalog of 10 products
└── test/             # node --test suites for logic and HTTP API
```

## How checkout works

1. The cart line is validated against the product's current stock.
2. Checkout validates the email, name, and shipping address.
3. Inside a SQLite transaction, stock is decremented, the cart is cleared, and the order plus immutable line-item snapshots are written.
4. A failure rolls the whole transaction back, so stock cannot be lost to a half-written order.

## Notes and limitations

- This is a demo storefront: there is no payment provider, user account system, or admin panel.
- Single-process SQLite deployment is assumed; it is not designed for horizontal scaling.
- The seeded catalog is illustrative and lives in `scripts/seed.js`.

---

Part of [@subhranshu28-tech](https://github.com/subhranshu28-tech)'s project collection.
