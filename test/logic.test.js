import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ShopError,
  cartTotals,
  formatMoney,
  lineTotalCents,
  normalizeCheckout,
  normalizeProductForCart,
  normalizeQuantity,
  stockAfterReservation,
} from '../src/logic.js';

test('formatMoney renders cents as USD', () => {
  assert.equal(formatMoney(0), '$0.00');
  assert.equal(formatMoney(995), '$9.95');
  assert.equal(formatMoney(12900), '$129.00');
});

test('line totals and cart totals include shipping rules', () => {
  assert.equal(lineTotalCents(1999, 3), 5997);
  const items = [
    { unitPriceCents: 1999, quantity: 2 },
    { unitPriceCents: 500, quantity: 1 },
  ];
  assert.deepEqual(cartTotals(items), {
    itemCount: 3,
    subtotalCents: 4498,
    shippingCents: 995,
    totalCents: 5493,
  });
  const big = [{ unitPriceCents: 10000, quantity: 1 }];
  assert.equal(cartTotals(big).shippingCents, 0);
  assert.equal(cartTotals(big).totalCents, 10000);
  assert.equal(cartTotals([]).totalCents, 0);
});

test('quantity validation accepts numeric strings and rejects bad values', () => {
  assert.equal(normalizeQuantity('4'), 4);
  assert.equal(normalizeQuantity(1), 1);
  for (const bad of [0, -1, 1.5, 100, '2.5', 'abc', null, undefined]) {
    assert.throws(() => normalizeQuantity(bad), ShopError, `should reject ${String(bad)}`);
  }
});

test('stock reservations enforce availability', () => {
  assert.equal(stockAfterReservation(5, 2), 3);
  assert.equal(stockAfterReservation(3, 3), 0);
  assert.throws(() => stockAfterReservation(1, 2), (error) => {
    assert.ok(error instanceof ShopError);
    assert.equal(error.code, 'OUT_OF_STOCK');
    assert.equal(error.status, 409);
    return true;
  });
});

test('cart product validation checks existence and stock', () => {
  assert.throws(() => normalizeProductForCart(null, 1), (error) => error.code === 'PRODUCT_NOT_FOUND');
  assert.throws(
    () => normalizeProductForCart({ stock: 0 }, 1),
    (error) => error.code === 'OUT_OF_STOCK',
  );
  const result = normalizeProductForCart({ stock: 4, name: 'Lamp' }, '2');
  assert.deepEqual(result, { product: { stock: 4, name: 'Lamp' }, quantity: 2 });
});

test('checkout validation normalizes email and checks required fields', () => {
  const valid = normalizeCheckout({
    email: '  Buyer@Example.COM ',
    fullName: '  Ada Lovelace ',
    address: '  12 Analytical Way, London ',
  });
  assert.deepEqual(valid, {
    email: 'buyer@example.com',
    fullName: 'Ada Lovelace',
    address: '12 Analytical Way, London',
  });
  assert.throws(() => normalizeCheckout({ email: 'nope', fullName: 'Ada', address: 'long enough street' }), (e) => e.code === 'INVALID_EMAIL');
  assert.throws(() => normalizeCheckout({ email: 'a@b.co', fullName: 'A', address: 'long enough street' }), (e) => e.code === 'INVALID_NAME');
  assert.throws(() => normalizeCheckout({ email: 'a@b.co', fullName: 'Ada', address: 'short' }), (e) => e.code === 'INVALID_ADDRESS');
});
