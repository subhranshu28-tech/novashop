/** Pure, dependency-free shop rules. No I/O lives in this module. */

export const FREE_SHIPPING_THRESHOLD_CENTS = 10000;
export const FLAT_SHIPPING_CENTS = 995;
export const MAX_QUANTITY = 99;

export class ShopError extends Error {
  constructor(message, { status = 400, code = 'BAD_REQUEST' } = {}) {
    super(message);
    this.name = 'ShopError';
    this.status = status;
    this.code = code;
  }
}

export function formatMoney(cents) {
  if (!Number.isInteger(cents)) throw new TypeError('cents must be an integer');
  return `$${(cents / 100).toFixed(2)}`;
}

export function lineTotalCents(unitPriceCents, quantity) {
  return unitPriceCents * quantity;
}

export function cartTotals(items) {
  let subtotalCents = 0;
  let itemCount = 0;
  for (const item of items) {
    itemCount += item.quantity;
    subtotalCents += lineTotalCents(item.unitPriceCents, item.quantity);
  }
  const shippingCents =
    subtotalCents === 0 || subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS
      ? 0
      : FLAT_SHIPPING_CENTS;
  return {
    itemCount,
    subtotalCents,
    shippingCents,
    totalCents: subtotalCents + shippingCents,
  };
}

export function normalizeQuantity(raw) {
  const quantity = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    throw new ShopError(`Quantity must be a whole number between 1 and ${MAX_QUANTITY}.`, {
      code: 'INVALID_QUANTITY',
    });
  }
  return quantity;
}

export function normalizeProductId(raw) {
  const id = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new ShopError('A valid product id is required.', { code: 'INVALID_PRODUCT_ID' });
  }
  return id;
}

/** Returns the stock level that would remain after a reservation. */
export function stockAfterReservation(stock, quantity) {
  const qty = normalizeQuantity(quantity);
  if (!Number.isInteger(stock) || stock < 0) throw new TypeError('Invalid stock level');
  if (stock < qty) {
    throw new ShopError('Not enough stock available.', {
      status: 409,
      code: 'OUT_OF_STOCK',
    });
  }
  return stock - qty;
}

export function normalizeProductForCart(product, quantity) {
  if (!product) {
    throw new ShopError('Product not found.', { status: 404, code: 'PRODUCT_NOT_FOUND' });
  }
  const qty = normalizeQuantity(quantity);
  stockAfterReservation(product.stock, qty);
  return { product, quantity: qty };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeCheckout(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ShopError('Checkout details are required.', { code: 'INVALID_CHECKOUT' });
  }
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const fullName = typeof input.fullName === 'string' ? input.fullName.trim() : '';
  const address = typeof input.address === 'string' ? input.address.trim() : '';
  if (!EMAIL_RE.test(email)) throw new ShopError('A valid email is required.', { code: 'INVALID_EMAIL' });
  if (fullName.length < 2 || fullName.length > 120) {
    throw new ShopError('Full name must be 2-120 characters.', { code: 'INVALID_NAME' });
  }
  if (address.length < 8 || address.length > 240) {
    throw new ShopError('Shipping address must be 8-240 characters.', { code: 'INVALID_ADDRESS' });
  }
  return { email, fullName, address };
}
