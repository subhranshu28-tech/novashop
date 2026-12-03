const app = document.getElementById('app');
const cartCount = document.getElementById('cart-count');
const toastEl = document.getElementById('toast');

const state = { products: [], cart: null };
let toastTimer;

function money(cents) {
  return `$${(cents / 100).toFixed(2)}`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error(`Server returned an invalid response (${response.status}).`);
  }
  if (!response.ok) throw new Error(body?.error?.message || `Request failed (${response.status}).`);
  return body;
}

function toast(message, isError = false) {
  toastEl.textContent = message;
  toastEl.classList.toggle('error-toast', isError);
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2600);
}

async function refreshCart() {
  state.cart = await api('/api/cart');
  cartCount.textContent = String(state.cart.totals.itemCount);
}

function productsPage() {
  const cards = state.products.map((product) => `
    <a class="card ${product.stock === 0 ? 'out' : ''}" href="#/product/${product.id}">
      <div class="card-art" aria-hidden="true">◈</div>
      <div class="card-body">
        <div>${product.badge ? `<span class="badge">${escapeHtml(product.badge)}</span>` : ''}</div>
        <div class="card-title">${escapeHtml(product.name)}</div>
        <div class="muted">${escapeHtml(product.description.slice(0, 76))}${product.description.length > 76 ? '…' : ''}</div>
        <div class="card-meta"><span class="price">${money(product.priceCents)}</span><span>${product.stock > 0 ? `${product.stock} in stock` : 'Sold out'}</span></div>
      </div>
    </a>`).join('');
  app.innerHTML = `
    <div class="page-head">
      <div class="eyebrow">Curated essentials</div>
      <h1>Gear that earns its place on your desk.</h1>
      <p class="lead">Small-batch home, office and outdoor goods chosen for good design and longer life.</p>
    </div>
    <div class="grid">${cards}</div>`;
}

async function productPage(id) {
  let product;
  try {
    product = await api(`/api/products/${encodeURIComponent(id)}`);
  } catch (error) {
    app.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
    return;
  }
  const p = product.product;
  app.innerHTML = `
    <a class="button button-secondary" href="#/products">← All products</a>
    <div class="detail" style="margin-top:20px">
      <div class="detail-art" aria-hidden="true">◈</div>
      <div class="detail-info">
        <div class="eyebrow">${escapeHtml(p.category)}${p.badge ? ` · ${escapeHtml(p.badge)}` : ''}</div>
        <h1>${escapeHtml(p.name)}</h1>
        <div class="detail-price">${money(p.priceCents)}</div>
        <p class="lead">${escapeHtml(p.description)}</p>
        <p class="${p.stock > 0 && p.stock < 10 ? 'stock-low' : 'muted'}">
          ${p.stock > 0 ? `${p.stock} units available` : 'Currently sold out'}
        </p>
        <div class="qty-row">
          <label>Quantity <input id="quantity" type="number" min="1" max="99" value="1"></label>
          <button data-action="add" data-id="${p.id}" ${p.stock === 0 ? 'disabled' : ''}>Add to cart</button>
        </div>
        <div id="product-error" class="error"></div>
      </div>
    </div>`;
}

function summary(totals, cta) {
  return `
    <div class="summary">
      <div class="summary-line"><span>Subtotal</span><span>${money(totals.subtotalCents)}</span></div>
      <div class="summary-line"><span>Shipping</span><span>${totals.shippingCents === 0 ? 'Free' : money(totals.shippingCents)}</span></div>
      <div class="summary-line total"><span>Total</span><span>${money(totals.totalCents)}</span></div>
      ${cta}
      <p class="muted" style="font-size:.78rem;margin:0">Free shipping on orders over $100.</p>
    </div>`;
}

async function cartPage() {
  await refreshCart();
  const items = state.cart.items;
  if (items.length === 0) {
    app.innerHTML = `<h1>Your cart</h1><div class="empty">Your cart is empty. <a class="button" style="display:inline-block;margin-left:10px" href="#/products">Browse products</a></div>`;
    return;
  }
  const rows = items.map((item) => `
    <div class="cart-row">
      <div class="cart-art" aria-hidden="true">◈</div>
      <div><a href="#/product/${item.productId}" class="card-title">${escapeHtml(item.name)}</a>
        <div class="muted">${item.quantity} × ${money(item.unitPriceCents)} · ${item.stock} in stock</div></div>
      <div style="text-align:right"><div class="price">${money(item.unitPriceCents * item.quantity)}</div>
        <button class="link-button" data-action="remove" data-id="${item.id}">Remove</button></div>
    </div>`).join('');
  app.innerHTML = `
    <h1>Your cart</h1>
    <div class="cart-layout" style="margin-top:24px">
      <div class="cart-list">${rows}</div>
      ${summary(state.cart.totals, '<a class="button" href="#/checkout">Continue to checkout</a>')}
    </div>`;
}

async function checkoutPage() {
  await refreshCart();
  if (state.cart.items.length === 0) {
    app.innerHTML = '<h1>Checkout</h1><div class="empty">Add something to your cart first.</div>';
    return;
  }
  app.innerHTML = `
    <h1>Checkout</h1>
    <div class="cart-layout" style="margin-top:24px">
      <form id="checkout-form">
        <label>Full name <input name="fullName" required minlength="2" autocomplete="name"></label>
        <div class="form-grid">
          <label>Email <input name="email" type="email" required autocomplete="email" placeholder="you@example.com"></label>
          <label>Shipping address <input name="address" required minlength="8" autocomplete="street-address" placeholder="123 Market St, Springfield"></label>
          <div class="error" id="checkout-error"></div>
          <div><button type="submit">Place order · ${money(state.cart.totals.totalCents)}</button>
            <a class="button button-secondary" href="#/cart">Back to cart</a></div>
        </div>
      </form>
      ${summary(state.cart.totals, '')}
    </div>`;
}

async function orderPage(id) {
  try {
    const { order } = await api(`/api/orders/${encodeURIComponent(id)}`);
    const rows = order.items.map((item) => `<div><span>${escapeHtml(item.name)} × ${item.quantity}</span><span>${money(item.lineTotalCents)}</span></div>`).join('');
    app.innerHTML = `
      <div class="confirmation">
        <div class="check" aria-hidden="true">✓</div>
        <div class="eyebrow">Order confirmed</div>
        <h1>Thanks, ${escapeHtml(order.fullName)}.</h1>
        <p class="lead">Order #${order.id} is confirmed. A receipt would normally be emailed to ${escapeHtml(order.email)}.</p>
        <div class="receipt">${rows}
          <div><span>Shipping</span><span>${order.shippingCents === 0 ? 'Free' : money(order.shippingCents)}</span></div>
          <div class="summary-line total"><span>Total paid</span><span>${money(order.totalCents)}</span></div>
        </div>
        <a class="button" href="#/products">Keep shopping</a>
      </div>`;
  } catch (error) {
    app.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
  }
}

async function route() {
  const hash = location.hash.replace(/^#/, '') || '/products';
  const path = hash.split('/').filter(Boolean);
  app.innerHTML = '<p class="muted">Loading…</p>';
  try {
    if (path.length === 0 || path[0] === 'products') return productsPage();
    if (path[0] === 'product' && path[1]) return productPage(path[1]);
    if (path[0] === 'cart') return cartPage();
    if (path[0] === 'checkout') return checkoutPage();
    if (path[0] === 'order' && path[1]) return orderPage(path[1]);
    app.innerHTML = '<div class="empty">Page not found.</div>';
  } catch (error) {
    app.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
  }
}

app.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const { action, id } = button.dataset;
  try {
    if (action === 'add') {
      const quantity = Number(document.getElementById('quantity').value);
      await api('/api/cart/items', { method: 'POST', body: JSON.stringify({ productId: Number(id), quantity }) });
      await refreshCart();
      toast('Added to cart');
    } else if (action === 'remove') {
      await api(`/api/cart/items/${id}`, { method: 'DELETE' });
      await refreshCart();
      await cartPage();
      toast('Item removed');
    }
  } catch (error) {
    const target = document.getElementById('product-error');
    if (target) target.textContent = error.message;
    else toast(error.message, true);
  }
});

app.addEventListener('submit', async (event) => {
  if (event.target.id !== 'checkout-form') return;
  event.preventDefault();
  const form = event.target;
  const payload = Object.fromEntries(new FormData(form));
  const errorEl = document.getElementById('checkout-error');
  errorEl.textContent = '';
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  try {
    const { order } = await api('/api/checkout', { method: 'POST', body: JSON.stringify(payload) });
    await refreshCart();
    location.hash = `#/order/${order.id}`;
  } catch (error) {
    errorEl.textContent = error.message;
    submit.disabled = false;
  }
});

window.addEventListener('hashchange', route);

(async function init() {
  try {
    state.products = (await api('/api/products')).products;
    await refreshCart();
    await route();
  } catch (error) {
    app.innerHTML = `<div class="empty">Could not load the store: ${escapeHtml(error.message)}</div>`;
  }
})();
