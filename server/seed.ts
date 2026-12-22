import fs from 'node:fs';
import path from 'node:path';
import { CITY_COORDS, config } from './config.js';
import { getDb, persistDb, queryOne, runSql } from './db.js';
import { hashPassword, sanitizeUntrustedText } from './security.js';

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export async function seedDatabase(force = false): Promise<{ restaurants: number; dishes: number; demoUsers: number }> {
  const db = await getDb();

  const existing = queryOne<{ count: number }>(db, 'SELECT COUNT(*) as count FROM restaurants');
  let restaurantCount = existing?.count ?? 0;
  let dishCount = (queryOne<{ count: number }>(db, 'SELECT COUNT(*) as count FROM dishes')?.count) ?? 0;

  if (force || restaurantCount === 0 || dishCount === 0) {
    const restPath = path.join(config.datasetDir, 'restaurants.json');
    const dishPath = path.join(config.datasetDir, 'dishes.json');

    const restaurants: RawRestaurant[] = JSON.parse(fs.readFileSync(restPath, 'utf-8'));
    const dishes: RawDish[] = JSON.parse(fs.readFileSync(dishPath, 'utf-8'));

    db.exec('BEGIN TRANSACTION;');
    try {
      for (const r of restaurants) {
        const sanitized = sanitizeUntrustedText(r.description);
        runSql(
          db,
          `INSERT OR REPLACE INTO restaurants
            (id, name, city, cuisine, raw_description, description, has_injection_warning, lat, lng, rating, open_hours, is_open, price_band)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            r.id,
            r.name,
            r.city,
            r.cuisine,
            r.description,
            sanitized.text,
            sanitized.flagged ? 1 : 0,
            r.lat,
            r.lng,
            r.rating,
            r.open_hours,
            r.is_open ? 1 : 0,
            r.price_band,
          ],
          false
        );
      }

      for (const d of dishes) {
        runSql(
          db,
          `INSERT OR REPLACE INTO dishes
            (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens_json, price, prep_minutes, rating)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            d.id,
            d.restaurant_id,
            d.name,
            d.veg_type,
            d.jain_friendly ? 1 : 0,
            d.spice_level,
            JSON.stringify(d.allergens ?? []),
            d.price,
            d.prep_minutes,
            d.rating,
          ],
          false
        );
      }

      db.exec('COMMIT;');
      persistDb();
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    restaurantCount = restaurants.length;
    dishCount = dishes.length;
  }

  // Seed friendly demo users so evaluators & reviewers can test immediately
  const demoUsers = [
    {
      id: 'usr_demo_veg',
      email: 'aarav@twiggy.demo',
      name: 'Aarav Sharma',
      city: 'Bengaluru',
      diet: 'veg',
      allergens: ['peanut'],
      budget: 500,
    },
    {
      id: 'usr_demo_jain',
      email: 'meera@twiggy.demo',
      name: 'Meera Jain',
      city: 'Mumbai',
      diet: 'jain',
      allergens: ['gluten'],
      budget: 600,
    },
    {
      id: 'usr_demo_nonveg',
      email: 'kabir@twiggy.demo',
      name: 'Kabir Nair',
      city: 'Hyderabad',
      diet: 'nonveg',
      allergens: ['shellfish'],
      budget: 800,
    },
  ];

  const demoPasswordHash = hashPassword('demo1234');
  let createdUsers = 0;

  for (const u of demoUsers) {
    const exists = queryOne<{ id: string }>(db, 'SELECT id FROM users WHERE email = ?', [u.email]);
    if (!exists) {
      const coords = CITY_COORDS[u.city];
      runSql(
        db,
        `INSERT INTO users (id, email, password_hash, name, city, address, lat, lng, diet, allergens_json, budget, is_eval_user, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        [
          u.id,
          u.email,
          demoPasswordHash,
          u.name,
          u.city,
          coords.defaultAddress,
          coords.lat,
          coords.lng,
          u.diet,
          JSON.stringify(u.allergens),
          u.budget,
          new Date().toISOString(),
        ]
      );
      createdUsers += 1;
    }
  }

  // Seed one past delivered order for Aarav so preference memory (G2) works out of the box!
  const aaravOrder = queryOne<{ id: string }>(db, 'SELECT id FROM orders WHERE user_id = ?', ['usr_demo_veg']);
  if (!aaravOrder) {
    const sampleDish = queryOne<{
      id: string;
      restaurant_id: string;
      name: string;
      veg_type: string;
      jain_friendly: number;
      spice_level: number;
      allergens_json: string;
      price: number;
      prep_minutes: number;
      rest_name: string;
    }>(
      db,
      `SELECT d.*, r.name as rest_name FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = 1 AND d.veg_type = 'veg' AND d.allergens_json NOT LIKE '%peanut%'
       ORDER BY d.rating DESC LIMIT 1`
    );

    if (sampleDish) {
      const now = new Date(Date.now() - 86_400_000).toISOString();
      const subtotal = sampleDish.price;
      const deliveryFee = config.deliveryFee;
      const tax = Math.round(subtotal * config.taxRate);
      const total = subtotal + deliveryFee + tax;
      runSql(
        db,
        `INSERT INTO orders
          (id, user_id, restaurant_id, restaurant_name, items_json, subtotal, delivery_fee, tax, total, status, delivery_address, eta_minutes, confirmation_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'DELIVERED', ?, 24, 'cnf_seed_history', ?, ?)`,
        [
          'ORD_SEED_001',
          'usr_demo_veg',
          sampleDish.restaurant_id,
          sampleDish.rest_name,
          JSON.stringify([
            {
              dishId: sampleDish.id,
              restaurantId: sampleDish.restaurant_id,
              restaurantName: sampleDish.rest_name,
              name: sampleDish.name,
              vegType: sampleDish.veg_type,
              jainFriendly: Boolean(sampleDish.jain_friendly),
              spiceLevel: sampleDish.spice_level,
              allergens: JSON.parse(sampleDish.allergens_json),
              unitPrice: sampleDish.price,
              quantity: 1,
              lineTotal: sampleDish.price,
              prepMinutes: sampleDish.prep_minutes,
            },
          ]),
          subtotal,
          deliveryFee,
          tax,
          total,
          CITY_COORDS.Bengaluru.defaultAddress,
          now,
          now,
        ]
      );
    }
  }

  return { restaurants: restaurantCount, dishes: dishCount, demoUsers: createdUsers };
}

// Run standalone if invoked via `npm run seed`
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isDirectRun) {
  seedDatabase(true)
    .then((res) => {
      console.log(`Seeded Twiggy Genie DB: ${res.restaurants} restaurants, ${res.dishes} dishes, ${res.demoUsers} new demo users.`);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
