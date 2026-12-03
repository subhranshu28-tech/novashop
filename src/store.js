import { randomBytes } from 'node:crypto';
import {
  ShopError,
  cartTotals,
  normalizeCheckout,
  normalizeProductId,
  normalizeProductForCart,
  normalizeQuantity,
  stockAfterReservation,
} from './logic.js';

export function newCartToken() {
  return randomBytes(16).toString('hex');
}

export function isValidCartToken(token) {
  return typeof token === 'string' && /^[a-f0-9]{16,64}$/i.test(token);
}

const now = () => new Date().toISOString();

export function createStore(db) {
  const selectProduct = db.prepare(`
    SELECT id, slug, name, category, description, price_cents AS priceCents,
           stock, badge FROM products WHERE id = ?
  `);

  function getProducts() {
    return db.prepare(`
      SELECT id, slug, name, category, description, price_cents AS priceCents,
             stock, badge FROM products ORDER BY id
    `).all();
  }

  function getProduct(id) {
    return selectProduct.get(normalizeProductId(id));
  }

  function cartItems(token) {
    return db.prepare(`
      SELECT ci.id, ci.product_id AS productId, ci.quantity, p.name,
             p.slug, p.price_cents AS unitPriceCents, p.stock
      FROM cart_items ci JOIN products p ON p.id = ci.product_id
      WHERE ci.cart_id = ? ORDER BY ci.id
    `).all(token);
  }

  function cartFor(token) {
    const cart = db.prepare('SELECT id, created_at AS createdAt, updated_at AS updatedAt FROM carts WHERE id = ?').get(token);
    if (!cart) return { token, items: [], totals: cartTotals([]), createdAt: null, updatedAt: null };
    const items = cartItems(token);
    return { token, items, totals: cartTotals(items), createdAt: cart.createdAt, updatedAt: cart.updatedAt };
  }

  function ensureCart(token) {
    if (!isValidCartToken(token)) throw new ShopError('Invalid cart token.', { code: 'INVALID_CART' });
    const stamp = now();
    db.prepare(`INSERT OR IGNORE INTO carts (id, created_at, updated_at) VALUES (?, ?, ?)`)
      .run(token, stamp, stamp);
    return cartFor(token);
  }

  function touchCart(token) {
    db.prepare('UPDATE carts SET updated_at = ? WHERE id = ?').run(now(), token);
  }

  function addItem(token, productId, rawQuantity) {
    ensureCart(token);
    const product = getProduct(normalizeProductId(productId));
    const { quantity } = normalizeProductForCart(product, rawQuantity);
    db.exec('BEGIN IMMEDIATE');
    try {
      // Re-read inside the write transaction: stock may have changed since validation.
      const fresh = getProduct(product.id);
      db.prepare(`
        INSERT INTO cart_items (cart_id, product_id, quantity) VALUES (?, ?, ?)
        ON CONFLICT(cart_id, product_id) DO UPDATE SET quantity = quantity + excluded.quantity
      `).run(token, product.id, quantity);
      const combined = db.prepare('SELECT quantity FROM cart_items WHERE cart_id = ? AND product_id = ?')
        .get(token, product.id);
      // The combined cart quantity must also be available.
      stockAfterReservation(fresh.stock, combined.quantity);
      touchCart(token);
      db.exec('COMMIT');
    } catch (error) {
      safeRollback(db);
      throw error;
    }
    return cartFor(token);
  }

  function removeItem(token, rawItemId) {
    const itemId = normalizeProductId(rawItemId);
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = db.prepare('DELETE FROM cart_items WHERE id = ? AND cart_id = ?').run(itemId, token);
      if (result.changes === 0) {
        throw new ShopError('Cart item not found.', { status: 404, code: 'ITEM_NOT_FOUND' });
      }
      touchCart(token);
      db.exec('COMMIT');
    } catch (error) {
      safeRollback(db);
      throw error;
    }
    return cartFor(token);
  }

  function getOrder(id) {
    const order = db.prepare(`
      SELECT id, email, full_name AS fullName, address, subtotal_cents AS subtotalCents,
             shipping_cents AS shippingCents, total_cents AS totalCents,
             status, created_at AS createdAt
      FROM orders WHERE id = ?
    `).get(normalizeProductId(id));
    if (!order) throw new ShopError('Order not found.', { status: 404, code: 'ORDER_NOT_FOUND' });
    order.items = db.prepare(`
      SELECT product_id AS productId, name_snapshot AS name, unit_price_cents AS unitPriceCents,
             quantity, line_total_cents AS lineTotalCents
      FROM order_items WHERE order_id = ? ORDER BY id
    `).all(order.id);
    return order;
  }

  /**
   * Atomic checkout: one exclusive write transaction covers stock validation,
   * stock decrement, order creation and cart clearing.
   */
  function checkout(token, input) {
    const customer = normalizeCheckout(input);
    if (!isValidCartToken(token)) throw new ShopError('Invalid cart token.', { code: 'INVALID_CART' });
    db.exec('BEGIN IMMEDIATE');
    try {
      const items = cartItems(token);
      if (items.length === 0) {
        throw new ShopError('Your cart is empty.', { code: 'EMPTY_CART' });
      }
      const totals = cartTotals(items);
      const reserved = new Map();
      for (const item of items) {
        const fresh = selectProduct.get(item.productId);
        if (!fresh) throw new ShopError('A product in your cart is no longer available.', { code: 'PRODUCT_GONE' });
        const wanted = (reserved.get(item.productId) || 0) + item.quantity;
        stockAfterReservation(fresh.stock, wanted);
        reserved.set(item.productId, wanted);
      }
      const stamp = now();
      const orderResult = db.prepare(`
        INSERT INTO orders (cart_token, email, full_name, address, subtotal_cents,
                            shipping_cents, total_cents, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'confirmed', ?)
      `).run(token, customer.email, customer.fullName, customer.address,
        totals.subtotalCents, totals.shippingCents, totals.totalCents, stamp);
      const orderId = Number(orderResult.lastInsertRowid);

      const insertItem = db.prepare(`
        INSERT INTO order_items (order_id, product_id, name_snapshot, unit_price_cents,
                                 quantity, line_total_cents)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      const decrement = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?');
      for (const item of items) {
        const changed = decrement.run(item.quantity, item.productId, item.quantity).changes;
        if (changed !== 1) {
          throw new ShopError(`Insufficient stock for ${item.name}.`, {
            status: 409,
            code: 'OUT_OF_STOCK',
          });
        }
        insertItem.run(orderId, item.productId, item.name, item.unitPriceCents,
          item.quantity, item.unitPriceCents * item.quantity);
      }
      db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(token);
      touchCart(token);
      db.exec('COMMIT');
      return getOrder(orderId);
    } catch (error) {
      safeRollback(db);
      throw error;
    }
  }

  return {
    getProducts,
    getProduct,
    getCart: cartFor,
    ensureCart,
    addItem,
    removeItem,
    checkout,
    getOrder,
    normalizeQuantity,
  };
}

function safeRollback(db) {
  try {
    db.exec('ROLLBACK');
  } catch {
    // Nothing was open (or the connection already rolled back): keep original error.
  }
}
