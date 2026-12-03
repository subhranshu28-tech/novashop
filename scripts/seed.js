import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';

export const PRODUCTS = [
  { slug: 'aurora-desk-lamp', name: 'Aurora Desk Lamp', category: 'Home', priceCents: 6400, stock: 34, badge: 'Bestseller', description: 'Dimmable warm-to-cool LED lamp with a brushed aluminium arm and a weighted base.' },
  { slug: 'terra-ceramic-mug', name: 'Terra Ceramic Mug', category: 'Home', priceCents: 1850, stock: 120, badge: null, description: 'Hand-glazed stoneware mug, 350 ml. Microwave and dishwasher safe.' },
  { slug: 'summit-trail-backpack', name: 'Summit Trail Backpack', category: 'Outdoor', priceCents: 12900, stock: 18, badge: 'New', description: '22 L weather-resistant daypack with a padded laptop sleeve and breathable straps.' },
  { slug: 'drift-notebook-set', name: 'Drift Notebook Set', category: 'Office', priceCents: 2450, stock: 75, badge: null, description: 'Set of three A5 dotted notebooks, 96 pages each, with recycled covers.' },
  { slug: 'halo-wireless-charger', name: 'Halo Wireless Charger', category: 'Tech', priceCents: 4900, stock: 42, badge: 'Popular', description: '15 W fast wireless charging pad with a soft-touch finish and USB-C input.' },
  { slug: 'cedar-wood-organizer', name: 'Cedar Wood Organizer', category: 'Home', priceCents: 7900, stock: 26, badge: null, description: 'Solid cedar desk caddy with compartments for pens, cards and cables.' },
  { slug: 'ember-pour-over-kettle', name: 'Ember Pour-Over Kettle', category: 'Kitchen', priceCents: 8900, stock: 14, badge: 'Limited', description: 'Gooseneck stainless-steel kettle for precise, controlled pouring.' },
  { slug: 'atlas-cable-kit', name: 'Atlas Cable Kit', category: 'Tech', priceCents: 3200, stock: 90, badge: null, description: 'Braided USB-C cables in 0.5 m, 1 m and 2 m lengths with a travel clip.' },
  { slug: 'lumen-monitor-light', name: 'Lumen Monitor Light', category: 'Tech', priceCents: 11500, stock: 20, badge: 'New', description: 'Screen-mounted task light with adjustable colour temperature and no glare.' },
  { slug: 'field-canvas-tote', name: 'Field Canvas Tote', category: 'Outdoor', priceCents: 5600, stock: 60, badge: null, description: 'Heavyweight cotton canvas tote with interior pockets and reinforced handles.' },
];

export function seed(db) {
  const upsert = db.prepare(`
    INSERT INTO products (slug, name, category, description, price_cents, stock, badge)
    VALUES (@slug, @name, @category, @description, @priceCents, @stock, @badge)
    ON CONFLICT(slug) DO UPDATE SET
      name = excluded.name, category = excluded.category,
      description = excluded.description, price_cents = excluded.price_cents,
      stock = excluded.stock, badge = excluded.badge
  `);
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const product of PRODUCTS) upsert.run(product);
    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* keep original */ }
    throw error;
  }
  return PRODUCTS.length;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const db = openDb();
  console.log(`Seeded ${seed(db)} products into ${process.env.DB_PATH || 'data/novashop.db'}`);
  db.close();
}
