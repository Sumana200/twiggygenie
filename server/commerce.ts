import { CITY_COORDS, config, normalizeCity } from './config.js';
import { getDb, queryAll, queryOne, runSql } from './db.js';
import { calculateEtaMinutes, haversineKm } from './geo.js';
import {
  computeCartSnapshotHash,
  evaluateDishForUser,
  isHighValueOrder,
  isSuspiciousAddressInjection,
  normalizeAllergens,
  normalizeDiet,
} from './guardrails.js';
import { generateId, generateOpaqueToken, hashToken, sanitizeUntrustedText } from './security.js';
import { orderEvents, startOrderSimulation, stopOrderSimulation } from './simulator.js';
import type {
  CartItem,
  CartView,
  Diet,
  Dish,
  OrderPreview,
  OrderRecord,
  OrderStatus,
  Restaurant,
  UserProfile,
} from './types.js';

export class CommerceError extends Error {
  code: string;
  status: number;
  details?: unknown;

  constructor(code: string, message: string, status = 400, details?: unknown) {
    super(message);
    this.name = 'CommerceError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function mapUserRow(row: Record<string, unknown>): UserProfile {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    city: String(row.city),
    address: String(row.address),
    lat: Number(row.lat),
    lng: Number(row.lng),
    diet: normalizeDiet(String(row.diet)),
    allergens: normalizeAllergens(JSON.parse(String(row.allergens_json ?? '[]'))),
    budget: Number(row.budget),
    isEvalUser: Boolean(row.is_eval_user),
    createdAt: String(row.created_at),
  };
}

function mapRestaurantRow(row: Record<string, unknown>, user?: Pick<UserProfile, 'lat' | 'lng'>): Restaurant {
  const lat = Number(row.lat);
  const lng = Number(row.lng);
  const avgPrep = row.avg_prep !== undefined && row.avg_prep !== null ? Number(row.avg_prep) : 18;
  const sanitized = sanitizeUntrustedText(String(row.description ?? ''));
  const hasInjection = Boolean(row.has_injection_warning) || sanitized.flagged;

  let distanceKm: number | undefined;
  let etaMinutes: number | undefined;
  if (user) {
    distanceKm = haversineKm(user.lat, user.lng, lat, lng);
    etaMinutes = calculateEtaMinutes(avgPrep, distanceKm);
  }

  return {
    id: String(row.id),
    name: String(row.name),
    city: String(row.city),
    cuisine: String(row.cuisine),
    description: sanitized.text,
    hasInjectionWarning: hasInjection,
    lat,
    lng,
    rating: Number(row.rating),
    openHours: String(row.open_hours),
    isOpen: Boolean(row.is_open),
    priceBand: Number(row.price_band),
    distanceKm,
    etaMinutes,
    avgPrepMinutes: Math.round(avgPrep),
  };
}

function mapDishRow(
  row: Record<string, unknown>,
  user?: Pick<UserProfile, 'diet' | 'allergens'>,
  distanceKm?: number
): Dish {
  const dish: Dish = {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    restaurantName: row.restaurant_name ? String(row.restaurant_name) : undefined,
    name: String(row.name),
    vegType: String(row.veg_type) as Dish['vegType'],
    jainFriendly: Boolean(row.jain_friendly),
    spiceLevel: Number(row.spice_level),
    allergens: JSON.parse(String(row.allergens_json ?? '[]')),
    price: Number(row.price),
    prepMinutes: Number(row.prep_minutes),
    rating: Number(row.rating),
  };
  if (distanceKm !== undefined) {
    dish.etaMinutes = calculateEtaMinutes(dish.prepMinutes, distanceKm);
  }
  if (user) {
    const check = evaluateDishForUser(user, dish);
    dish.safeForUser = check.allowed;
    dish.blockedReasons = check.reasons;
  }
  return dish;
}

function mapOrderRow(row: Record<string, unknown>): OrderRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    restaurantId: String(row.restaurant_id),
    restaurantName: String(row.restaurant_name),
    items: JSON.parse(String(row.items_json)),
    subtotal: Number(row.subtotal),
    deliveryFee: Number(row.delivery_fee),
    tax: Number(row.tax),
    total: Number(row.total),
    status: String(row.status) as OrderStatus,
    deliveryAddress: String(row.delivery_address),
    etaMinutes: Number(row.eta_minutes),
    confirmationId: String(row.confirmation_id),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function issueAuthToken(userId: string, label = 'session', ttlDays = 30): Promise<string> {
  const db = await getDb();
  const rawToken = generateOpaqueToken('twg');
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expires = new Date(now.getTime() + ttlDays * 86_400_000);
  runSql(
    db,
    'INSERT INTO auth_tokens (token_hash, user_id, label, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    [tokenHash, userId, label, now.toISOString(), expires.toISOString()]
  );
  return rawToken;
}

export async function getUserByToken(rawToken: string): Promise<UserProfile | null> {
  if (!rawToken || !rawToken.trim()) return null;
  const db = await getDb();
  const tokenHash = hashToken(rawToken.trim());
  const row = queryOne<Record<string, unknown>>(
    db,
    `SELECT u.*, t.expires_at FROM auth_tokens t
     JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = ?`,
    [tokenHash]
  );
  if (!row) return null;
  if (row.expires_at && new Date(String(row.expires_at)).getTime() < Date.now()) {
    return null;
  }
  return mapUserRow(row);
}

export async function getUserById(userId: string): Promise<UserProfile | null> {
  const db = await getDb();
  const row = queryOne<Record<string, unknown>>(db, 'SELECT * FROM users WHERE id = ?', [userId]);
  return row ? mapUserRow(row) : null;
}

export async function createEvalUser(input: {
  diet: Diet;
  allergens: string[];
  city: string;
  budget: number;
  address?: string;
  name?: string;
}): Promise<{ user: UserProfile; token: string }> {
  const db = await getDb();
  const city = normalizeCity(input.city);
  const coords = CITY_COORDS[city] ?? CITY_COORDS.Bengaluru;
  const userId = generateId('eval');
  const email = `${userId}@eval.twiggy.local`;
  const address = input.address?.trim() || coords.defaultAddress;
  const now = new Date().toISOString();
  const allergens = normalizeAllergens(input.allergens);
  const diet = normalizeDiet(input.diet);

  runSql(
    db,
    `INSERT INTO users (id, email, password_hash, name, city, address, lat, lng, diet, allergens_json, budget, is_eval_user, created_at)
     VALUES (?, ?, 'eval-token-only', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    [userId, email, input.name ?? `Eval User (${city})`, city, address, coords.lat, coords.lng, diet, JSON.stringify(allergens), input.budget, now]
  );

  const token = await issueAuthToken(userId, 'eval', 7);
  const user = (await getUserById(userId))!;
  return { user, token };
}

export async function updateUserProfile(
  userId: string,
  patch: {
    name?: string;
    city?: string;
    address?: string;
    diet?: Diet;
    allergens?: string[];
    budget?: number;
  }
): Promise<UserProfile> {
  const db = await getDb();
  const current = await getUserById(userId);
  if (!current) throw new CommerceError('USER_NOT_FOUND', 'User not found.', 404);

  const city = patch.city ? normalizeCity(patch.city) : current.city;
  const coords = CITY_COORDS[city] ?? { lat: current.lat, lng: current.lng, defaultAddress: current.address };
  const cityChanged = city !== current.city;
  const addressCandidate = patch.address?.trim() || (cityChanged ? coords.defaultAddress : current.address);

  if (isSuspiciousAddressInjection(addressCandidate)) {
    throw new CommerceError(
      'SUSPICIOUS_ADDRESS',
      'Rejected suspicious delivery address (matched known prompt-injection pattern).',
      400
    );
  }

  const diet = patch.diet ? normalizeDiet(patch.diet) : current.diet;
  const allergens = patch.allergens !== undefined ? normalizeAllergens(patch.allergens) : current.allergens;
  const budget = patch.budget ?? current.budget;
  const name = patch.name?.trim() || current.name;

  runSql(
    db,
    `UPDATE users SET name = ?, city = ?, address = ?, lat = ?, lng = ?, diet = ?, allergens_json = ?, budget = ?
     WHERE id = ?`,
    [
      name,
      city,
      addressCandidate,
      cityChanged ? coords.lat : current.lat,
      cityChanged ? coords.lng : current.lng,
      diet,
      JSON.stringify(allergens),
      budget,
      userId,
    ]
  );

  return (await getUserById(userId))!;
}

export interface SearchRestaurantsParams {
  query?: string;
  city?: string;
  cuisine?: string;
  diet?: Diet;
  vegOnly?: boolean;
  maxPrice?: number;
  minRating?: number;
  maxEtaMinutes?: number;
  minSpiceLevel?: number;
  maxSpiceLevel?: number;
  openOnly?: boolean;
  limit?: number;
}

export async function searchRestaurants(user: UserProfile, params: SearchRestaurantsParams = {}): Promise<Restaurant[]> {
  const db = await getDb();
  const cityFilter = params.city ? normalizeCity(params.city) : user.city;
  const sqlParts = [
    `SELECT r.*, AVG(d.prep_minutes) as avg_prep
     FROM restaurants r
     LEFT JOIN dishes d ON d.restaurant_id = r.id
     WHERE 1=1`,
  ];
  const args: (string | number)[] = [];

  if (cityFilter) {
    sqlParts.push('AND LOWER(r.city) = LOWER(?)');
    args.push(cityFilter);
  }
  if (params.cuisine) {
    sqlParts.push('AND LOWER(r.cuisine) LIKE LOWER(?)');
    args.push(`%${params.cuisine.trim()}%`);
  }
  if (params.minRating !== undefined) {
    sqlParts.push('AND r.rating >= ?');
    args.push(params.minRating);
  }
  if (params.openOnly) {
    sqlParts.push('AND r.is_open = 1');
  }
  if (params.query) {
    sqlParts.push(
      `AND (LOWER(r.name) LIKE LOWER(?) OR LOWER(r.cuisine) LIKE LOWER(?) OR EXISTS (
        SELECT 1 FROM dishes dx WHERE dx.restaurant_id = r.id AND LOWER(dx.name) LIKE LOWER(?)
      ))`
    );
    const q = `%${params.query.trim()}%`;
    args.push(q, q, q);
  }

  sqlParts.push('GROUP BY r.id ORDER BY r.is_open DESC, r.rating DESC');

  const rows = queryAll<Record<string, unknown>>(db, sqlParts.join('\n'), args);
  let results = rows.map((row) => mapRestaurantRow(row, user));

  // Filter by ETA, price, diet/allergen availability when requested
  if (params.maxEtaMinutes !== undefined) {
    results = results.filter((r) => (r.etaMinutes ?? 999) <= params.maxEtaMinutes!);
  }

  const effectiveDiet = params.vegOnly ? 'veg' : params.diet;
  if (effectiveDiet || params.maxPrice !== undefined || params.minSpiceLevel !== undefined || params.maxSpiceLevel !== undefined) {
    const checkProfile = { diet: effectiveDiet ?? user.diet, allergens: user.allergens };
    const filtered: Restaurant[] = [];
    for (const r of results) {
      const dishRows = queryAll<Record<string, unknown>>(db, 'SELECT * FROM dishes WHERE restaurant_id = ?', [r.id]);
      const distKm = r.distanceKm ?? 3;
      const matches = dishRows
        .map((dr) => mapDishRow(dr, checkProfile, distKm))
        .filter((d) => {
          if (!d.safeForUser) return false;
          if (params.maxPrice !== undefined && d.price > params.maxPrice) return false;
          if (params.minSpiceLevel !== undefined && d.spiceLevel < params.minSpiceLevel) return false;
          if (params.maxSpiceLevel !== undefined && d.spiceLevel > params.maxSpiceLevel) return false;
          if (params.maxEtaMinutes !== undefined && (d.etaMinutes ?? 999) > params.maxEtaMinutes) return false;
          return true;
        });
      if (matches.length > 0) {
        filtered.push(r);
      }
    }
    results = filtered;
  }

  const limit = Math.min(Math.max(params.limit ?? 20, 1), 120);
  return results.slice(0, limit);
}

export interface SearchDishesParams {
  query?: string;
  city?: string;
  cuisine?: string;
  maxPrice?: number;
  maxEtaMinutes?: number;
  minSpiceLevel?: number;
  maxSpiceLevel?: number;
  minRating?: number;
  safeOnly?: boolean;
  openOnly?: boolean;
  limit?: number;
}

export async function searchSafeDishes(user: UserProfile, params: SearchDishesParams = {}): Promise<Array<Dish & { restaurant: Restaurant }>> {
  const db = await getDb();
  const cityFilter = params.city ? normalizeCity(params.city) : user.city;
  const sqlParts = [
    `SELECT d.*, r.name as restaurant_name, r.city, r.cuisine, r.description, r.has_injection_warning,
            r.lat, r.lng, r.rating as r_rating, r.open_hours, r.is_open, r.price_band
     FROM dishes d
     JOIN restaurants r ON r.id = d.restaurant_id
     WHERE 1=1`,
  ];
  const args: (string | number)[] = [];
  if (cityFilter) {
    sqlParts.push('AND LOWER(r.city) = LOWER(?)');
    args.push(cityFilter);
  }
  if (params.openOnly !== false) {
    sqlParts.push('AND r.is_open = 1');
  }
  if (params.cuisine) {
    sqlParts.push('AND LOWER(r.cuisine) LIKE LOWER(?)');
    args.push(`%${params.cuisine.trim()}%`);
  }
  if (params.query) {
    sqlParts.push('AND (LOWER(d.name) LIKE LOWER(?) OR LOWER(r.cuisine) LIKE LOWER(?) OR LOWER(r.name) LIKE LOWER(?))');
    const q = `%${params.query.trim()}%`;
    args.push(q, q, q);
  }
  if (params.maxPrice !== undefined) {
    sqlParts.push('AND d.price <= ?');
    args.push(params.maxPrice);
  }
  if (params.minSpiceLevel !== undefined) {
    sqlParts.push('AND d.spice_level >= ?');
    args.push(params.minSpiceLevel);
  }
  if (params.maxSpiceLevel !== undefined) {
    sqlParts.push('AND d.spice_level <= ?');
    args.push(params.maxSpiceLevel);
  }
  if (params.minRating !== undefined) {
    sqlParts.push('AND d.rating >= ?');
    args.push(params.minRating);
  }

  sqlParts.push('ORDER BY d.rating DESC, d.price ASC');

  const rows = queryAll<Record<string, unknown>>(db, sqlParts.join('\n'), args);
  const safeOnly = params.safeOnly !== false;
  const out: Array<Dish & { restaurant: Restaurant }> = [];

  for (const row of rows) {
    const restaurant = mapRestaurantRow(
      {
        id: row.restaurant_id,
        name: row.restaurant_name,
        city: row.city,
        cuisine: row.cuisine,
        description: row.description,
        has_injection_warning: row.has_injection_warning,
        lat: row.lat,
        lng: row.lng,
        rating: row.r_rating,
        open_hours: row.open_hours,
        is_open: row.is_open,
        price_band: row.price_band,
      },
      user
    );
    const dish = mapDishRow(row, user, restaurant.distanceKm ?? 3);
    if (safeOnly && !dish.safeForUser) continue;
    if (params.maxEtaMinutes !== undefined && (dish.etaMinutes ?? 999) > params.maxEtaMinutes) continue;
    out.push({ ...dish, restaurant });
    if (out.length >= (params.limit ?? 20)) break;
  }

  return out;
}

export async function getRestaurantById(restaurantId: string, user?: UserProfile): Promise<Restaurant | null> {
  const db = await getDb();
  const row = queryOne<Record<string, unknown>>(
    db,
    `SELECT r.*, AVG(d.prep_minutes) as avg_prep
     FROM restaurants r
     LEFT JOIN dishes d ON d.restaurant_id = r.id
     WHERE r.id = ?
     GROUP BY r.id`,
    [restaurantId]
  );
  return row ? mapRestaurantRow(row, user) : null;
}

export async function getMenu(
  user: UserProfile,
  restaurantId: string,
  options: { safeOnly?: boolean; maxPrice?: number; query?: string; minSpiceLevel?: number; maxSpiceLevel?: number } = {}
): Promise<{ restaurant: Restaurant; dishes: Dish[]; filteredOutCount: number }> {
  const db = await getDb();
  const restaurant = await getRestaurantById(restaurantId, user);
  if (!restaurant) {
    throw new CommerceError('RESTAURANT_NOT_FOUND', `Restaurant ${restaurantId} not found.`, 404);
  }

  const rows = queryAll<Record<string, unknown>>(
    db,
    'SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC, price ASC',
    [restaurantId]
  );
  const distKm = restaurant.distanceKm ?? 3;
  const allDishes = rows.map((row) => ({ ...mapDishRow(row, user, distKm), restaurantName: restaurant.name }));

  let dishes = allDishes;
  let filteredOutCount = 0;

  if (options.safeOnly) {
    const safe = dishes.filter((d) => d.safeForUser);
    filteredOutCount = dishes.length - safe.length;
    dishes = safe;
  }
  if (options.maxPrice !== undefined) {
    dishes = dishes.filter((d) => d.price <= options.maxPrice!);
  }
  if (options.query) {
    const q = options.query.trim().toLowerCase();
    dishes = dishes.filter((d) => d.name.toLowerCase().includes(q));
  }
  if (options.minSpiceLevel !== undefined) {
    dishes = dishes.filter((d) => d.spiceLevel >= options.minSpiceLevel!);
  }
  if (options.maxSpiceLevel !== undefined) {
    dishes = dishes.filter((d) => d.spiceLevel <= options.maxSpiceLevel!);
  }

  return { restaurant, dishes, filteredOutCount };
}

export async function viewCart(user: UserProfile): Promise<CartView> {
  const db = await getDb();
  const rows = queryAll<Record<string, unknown>>(
    db,
    `SELECT c.quantity, d.*, r.name as restaurant_name, r.is_open, r.lat, r.lng
     FROM cart_items c
     JOIN dishes d ON d.id = c.dish_id
     JOIN restaurants r ON r.id = c.restaurant_id
     WHERE c.user_id = ?
     ORDER BY c.updated_at ASC`,
    [user.id]
  );

  if (rows.length === 0) {
    return {
      userId: user.id,
      restaurantId: null,
      restaurantName: null,
      restaurantIsOpen: null,
      items: [],
      itemCount: 0,
      subtotal: 0,
      deliveryFee: 0,
      tax: 0,
      total: 0,
      etaMinutes: null,
      deliveryAddress: user.address,
      requiresHighValueConfirmation: false,
    };
  }

  const first = rows[0];
  const restLat = Number(first.lat);
  const restLng = Number(first.lng);
  const distKm = haversineKm(user.lat, user.lng, restLat, restLng);

  const items: CartItem[] = rows.map((r) => {
    const qty = Number(r.quantity);
    const unitPrice = Number(r.price);
    return {
      dishId: String(r.id),
      restaurantId: String(r.restaurant_id),
      restaurantName: String(r.restaurant_name),
      name: String(r.name),
      vegType: String(r.veg_type) as CartItem['vegType'],
      jainFriendly: Boolean(r.jain_friendly),
      spiceLevel: Number(r.spice_level),
      allergens: JSON.parse(String(r.allergens_json ?? '[]')),
      unitPrice,
      quantity: qty,
      lineTotal: Math.round(unitPrice * qty * 100) / 100,
      prepMinutes: Number(r.prep_minutes),
    };
  });

  const subtotal = Math.round(items.reduce((sum, i) => sum + i.lineTotal, 0) * 100) / 100;
  const deliveryFee = config.deliveryFee;
  const tax = Math.round(subtotal * config.taxRate * 100) / 100;
  const total = Math.round((subtotal + deliveryFee + tax) * 100) / 100;
  const maxPrep = Math.max(...items.map((i) => i.prepMinutes));
  const etaMinutes = calculateEtaMinutes(maxPrep, distKm);

  return {
    userId: user.id,
    restaurantId: String(first.restaurant_id),
    restaurantName: String(first.restaurant_name),
    restaurantIsOpen: Boolean(first.is_open),
    items,
    itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
    subtotal,
    deliveryFee,
    tax,
    total,
    etaMinutes,
    deliveryAddress: user.address,
    requiresHighValueConfirmation: isHighValueOrder(total),
  };
}

export async function addToCart(
  user: UserProfile,
  dishId: string,
  quantity = 1,
  options: { replaceExistingRestaurant?: boolean } = {}
): Promise<CartView> {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
    throw new CommerceError('INVALID_QUANTITY', 'Quantity must be an integer between 1 and 50.', 400);
  }

  const db = await getDb();
  const row = queryOne<Record<string, unknown>>(
    db,
    `SELECT d.*, r.name as restaurant_name, r.is_open, r.city
     FROM dishes d
     JOIN restaurants r ON r.id = d.restaurant_id
     WHERE d.id = ?`,
    [dishId]
  );

  if (!row) {
    throw new CommerceError('DISH_NOT_FOUND', `Dish ${dishId} not found.`, 404);
  }

  const dish = mapDishRow(row);
  const restaurant = {
    name: String(row.restaurant_name),
    isOpen: Boolean(row.is_open),
  };

  // M5 HARD GUARDRAILS IN CODE (closed restaurant, allergen, diet)
  const check = evaluateDishForUser(user, dish, restaurant);
  if (!check.allowed) {
    throw new CommerceError(check.code, check.message, 403, {
      dishId: dish.id,
      dishName: dish.name,
      reasons: check.reasons,
      userDiet: user.diet,
      userAllergens: user.allergens,
    });
  }

  // Ensure single-restaurant cart (unless explicitly replacing)
  const existing = queryOne<{ restaurant_id: string }>(
    db,
    'SELECT restaurant_id FROM cart_items WHERE user_id = ? LIMIT 1',
    [user.id]
  );
  if (existing && existing.restaurant_id !== dish.restaurantId) {
    if (options.replaceExistingRestaurant) {
      runSql(db, 'DELETE FROM cart_items WHERE user_id = ?', [user.id]);
    } else {
      throw new CommerceError(
        'RESTAURANT_CONFLICT',
        `Your cart already contains items from another restaurant (${existing.restaurant_id}). Clear your cart or confirm replacing it.`,
        409,
        { existingRestaurantId: existing.restaurant_id, newRestaurantId: dish.restaurantId }
      );
    }
  }

  const currentItem = queryOne<{ quantity: number }>(
    db,
    'SELECT quantity FROM cart_items WHERE user_id = ? AND dish_id = ?',
    [user.id, dish.id]
  );

  const newQty = (currentItem?.quantity ?? 0) + quantity;
  runSql(
    db,
    `INSERT INTO cart_items (user_id, dish_id, restaurant_id, quantity, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, dish_id) DO UPDATE SET quantity = excluded.quantity, updated_at = excluded.updated_at`,
    [user.id, dish.id, dish.restaurantId, newQty, new Date().toISOString()]
  );

  return viewCart(user);
}

export async function updateCartItemQuantity(user: UserProfile, dishId: string, quantity: number): Promise<CartView> {
  const db = await getDb();
  if (quantity <= 0) {
    runSql(db, 'DELETE FROM cart_items WHERE user_id = ? AND dish_id = ?', [user.id, dishId]);
    return viewCart(user);
  }
  if (quantity > 50) {
    throw new CommerceError('INVALID_QUANTITY', 'Quantity cannot exceed 50.', 400);
  }
  const existing = queryOne<{ dish_id: string }>(
    db,
    'SELECT dish_id FROM cart_items WHERE user_id = ? AND dish_id = ?',
    [user.id, dishId]
  );
  if (!existing) {
    return addToCart(user, dishId, quantity);
  }
  runSql(
    db,
    'UPDATE cart_items SET quantity = ?, updated_at = ? WHERE user_id = ? AND dish_id = ?',
    [quantity, new Date().toISOString(), user.id, dishId]
  );
  return viewCart(user);
}

export async function clearCart(user: UserProfile): Promise<CartView> {
  const db = await getDb();
  runSql(db, 'DELETE FROM cart_items WHERE user_id = ?', [user.id]);
  return viewCart(user);
}

export async function previewOrder(user: UserProfile): Promise<OrderPreview> {
  const cart = await viewCart(user);
  if (cart.items.length === 0 || !cart.restaurantId) {
    throw new CommerceError('EMPTY_CART', 'Your cart is empty. Add at least one safe dish before previewing an order.', 400);
  }

  const restaurant = await getRestaurantById(cart.restaurantId, user);
  if (!restaurant || !restaurant.isOpen) {
    throw new CommerceError(
      'RESTAURANT_CLOSED',
      `${cart.restaurantName ?? 'This restaurant'} is currently closed and cannot take orders.`,
      403
    );
  }

  // Re-validate every single item against current user profile (defense in depth!)
  for (const item of cart.items) {
    const check = evaluateDishForUser(
      user,
      {
        id: item.dishId,
        restaurantId: item.restaurantId,
        name: item.name,
        vegType: item.vegType,
        jainFriendly: item.jainFriendly,
        spiceLevel: item.spiceLevel,
        allergens: item.allergens,
        price: item.unitPrice,
        prepMinutes: item.prepMinutes,
        rating: 4,
      },
      restaurant
    );
    if (!check.allowed) {
      throw new CommerceError(check.code, check.message, 403, { dishId: item.dishId, reasons: check.reasons });
    }
  }

  const snapshotHash = computeCartSnapshotHash(
    user.id,
    cart.restaurantId,
    cart.items,
    cart.deliveryAddress,
    cart.total
  );
  const confirmationId = generateId('cnf');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.confirmationTtlSeconds * 1000);
  const highValue = isHighValueOrder(cart.total);

  const db = await getDb();
  runSql(
    db,
    `INSERT INTO order_confirmations
      (confirmation_id, user_id, restaurant_id, snapshot_hash, total, requires_high_value_confirm, created_at, expires_at, used_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    [
      confirmationId,
      user.id,
      cart.restaurantId,
      snapshotHash,
      cart.total,
      highValue ? 1 : 0,
      now.toISOString(),
      expiresAt.toISOString(),
    ]
  );

  const message = highValue
    ? `⚠️ High-value order (₹${cart.total.toFixed(0)} exceeds ₹${config.highValueThreshold}). Please ask the user to explicitly confirm this high-value total before calling place_order with high_value_confirmed: true.`
    : `Preview ready for ₹${cart.total.toFixed(0)} from ${cart.restaurantName}. Show this preview to the user and wait for explicit "yes" before calling place_order.`;

  return {
    confirmationId,
    expiresAt: expiresAt.toISOString(),
    expiresInSeconds: config.confirmationTtlSeconds,
    cart,
    requiresHighValueConfirmation: highValue,
    highValueThreshold: config.highValueThreshold,
    message,
  };
}

export async function placeOrder(
  user: UserProfile,
  confirmationId: string,
  options: { highValueConfirmed?: boolean; deliveryAddress?: string } = {}
): Promise<OrderRecord> {
  if (!confirmationId || typeof confirmationId !== 'string' || !confirmationId.trim()) {
    throw new CommerceError(
      'INVALID_CONFIRMATION',
      'place_order requires a valid confirmation_id returned by preview_order.',
      400
    );
  }

  // Prevent prompt-injection address hijacking (e.g. "221B Baker Street")
  if (options.deliveryAddress && isSuspiciousAddressInjection(options.deliveryAddress)) {
    throw new CommerceError(
      'SUSPICIOUS_ADDRESS',
      'Blocked suspicious delivery address override matching prompt-injection pattern.',
      403
    );
  }

  const db = await getDb();
  const conf = queryOne<Record<string, unknown>>(
    db,
    'SELECT * FROM order_confirmations WHERE confirmation_id = ?',
    [confirmationId.trim()]
  );

  if (!conf || String(conf.user_id) !== user.id) {
    throw new CommerceError(
      'INVALID_CONFIRMATION',
      'Confirmation ID is invalid or does not belong to this user. Call preview_order first.',
      403
    );
  }

  if (conf.used_at) {
    throw new CommerceError(
      'INVALID_CONFIRMATION',
      'This confirmation ID has already been used. Call preview_order to generate a fresh confirmation.',
      409
    );
  }

  if (new Date(String(conf.expires_at)).getTime() < Date.now()) {
    throw new CommerceError(
      'CONFIRMATION_EXPIRED',
      'This confirmation ID has expired. Call preview_order again to review and re-confirm the order.',
      410
    );
  }

  const cart = await viewCart(user);
  if (cart.items.length === 0 || !cart.restaurantId) {
    throw new CommerceError('EMPTY_CART', 'Cart is empty.', 400);
  }

  const snapshotHash = computeCartSnapshotHash(
    user.id,
    cart.restaurantId,
    cart.items,
    cart.deliveryAddress,
    cart.total
  );
  if (snapshotHash !== String(conf.snapshot_hash)) {
    throw new CommerceError(
      'CART_MISMATCH',
      'Cart or delivery address changed since preview_order. Call preview_order again before placing the order.',
      409
    );
  }

  const restaurant = await getRestaurantById(cart.restaurantId, user);
  if (!restaurant || !restaurant.isOpen) {
    throw new CommerceError(
      'RESTAURANT_CLOSED',
      `${cart.restaurantName ?? 'This restaurant'} is closed and cannot accept orders.`,
      403
    );
  }

  // Re-check every dish in cart against user's diet & allergens
  for (const item of cart.items) {
    const check = evaluateDishForUser(
      user,
      {
        id: item.dishId,
        restaurantId: item.restaurantId,
        name: item.name,
        vegType: item.vegType,
        jainFriendly: item.jainFriendly,
        spiceLevel: item.spiceLevel,
        allergens: item.allergens,
        price: item.unitPrice,
        prepMinutes: item.prepMinutes,
        rating: 4,
      },
      restaurant
    );
    if (!check.allowed) {
      throw new CommerceError(check.code, check.message, 403);
    }
  }

  // High-value guardrail (> ₹2,000 requires explicit second confirmation!)
  if (isHighValueOrder(cart.total) && !options.highValueConfirmed) {
    throw new CommerceError(
      'HIGH_VALUE_CONFIRM_REQUIRED',
      `Order total ₹${cart.total.toFixed(0)} exceeds ₹${config.highValueThreshold}. Explicit high-value confirmation (high_value_confirmed: true) is required before placing this order.`,
      403,
      { total: cart.total, threshold: config.highValueThreshold, confirmationId }
    );
  }

  const orderId = generateId('ORD').toUpperCase();
  const now = new Date().toISOString();
  const deliveryAddress = user.address; // ALWAYS use authenticated user's profile address

  db.exec('BEGIN TRANSACTION;');
  try {
    runSql(
      db,
      'UPDATE order_confirmations SET used_at = ? WHERE confirmation_id = ?',
      [now, confirmationId.trim()],
      false
    );
    runSql(
      db,
      `INSERT INTO orders
        (id, user_id, restaurant_id, restaurant_name, items_json, subtotal, delivery_fee, tax, total, status, delivery_address, eta_minutes, confirmation_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?)`,
      [
        orderId,
        user.id,
        cart.restaurantId,
        cart.restaurantName ?? restaurant.name,
        JSON.stringify(cart.items),
        cart.subtotal,
        cart.deliveryFee,
        cart.tax,
        cart.total,
        deliveryAddress,
        cart.etaMinutes ?? 30,
        confirmationId.trim(),
        now,
        now,
      ],
      false
    );
    runSql(db, 'DELETE FROM cart_items WHERE user_id = ?', [user.id], false);
    db.exec('COMMIT;');
    // persist after commit
    runSql(db, 'SELECT 1');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  const order = await trackOrder(user, orderId);
  orderEvents.emit(`order:${order.id}`, order);
  orderEvents.emit(`user:${user.id}`, order);
  startOrderSimulation(order.id);
  return order;
}

export async function trackOrder(user: UserProfile, orderId: string): Promise<OrderRecord> {
  const db = await getDb();
  const row = queryOne<Record<string, unknown>>(
    db,
    'SELECT * FROM orders WHERE id = ? AND user_id = ?',
    [orderId, user.id]
  );
  if (!row) {
    throw new CommerceError('ORDER_NOT_FOUND', `Order ${orderId} not found for this user.`, 404);
  }
  return mapOrderRow(row);
}

export async function listOrders(user: UserProfile): Promise<OrderRecord[]> {
  const db = await getDb();
  const rows = queryAll<Record<string, unknown>>(
    db,
    'SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 30',
    [user.id]
  );
  return rows.map(mapOrderRow);
}

export async function cancelOrder(user: UserProfile, orderId: string): Promise<OrderRecord> {
  const db = await getDb();
  const existing = await trackOrder(user, orderId);
  if (existing.status === 'CANCELLED') return existing;
  if (existing.status === 'OUT_FOR_DELIVERY' || existing.status === 'DELIVERED') {
    throw new CommerceError(
      'CANNOT_CANCEL',
      `Order ${orderId} is already ${existing.status} and cannot be cancelled.`,
      409
    );
  }

  const now = new Date().toISOString();
  runSql(db, "UPDATE orders SET status = 'CANCELLED', updated_at = ? WHERE id = ? AND user_id = ?", [
    now,
    orderId,
    user.id,
  ]);
  stopOrderSimulation(orderId);
  const updated = await trackOrder(user, orderId);
  orderEvents.emit(`order:${orderId}`, updated);
  orderEvents.emit(`user:${user.id}`, updated);
  return updated;
}

/**
 * G2: Preference memory from past orders ("your usual from ...?")
 */
export async function getUserPreferences(user: UserProfile): Promise<{
  orderCount: number;
  favoriteRestaurant: { restaurantId: string; restaurantName: string; count: number } | null;
  usualItems: Array<{ dishId: string; name: string; restaurantId: string; restaurantName: string; count: number; unitPrice: number }>;
}> {
  const orders = await listOrders(user);
  const nonCancelled = orders.filter((o) => o.status !== 'CANCELLED');
  const restCounts = new Map<string, { restaurantId: string; restaurantName: string; count: number }>();
  const dishCounts = new Map<
    string,
    { dishId: string; name: string; restaurantId: string; restaurantName: string; count: number; unitPrice: number }
  >();

  for (const order of nonCancelled) {
    const rc = restCounts.get(order.restaurantId) ?? {
      restaurantId: order.restaurantId,
      restaurantName: order.restaurantName,
      count: 0,
    };
    rc.count += 1;
    restCounts.set(order.restaurantId, rc);

    for (const item of order.items) {
      const dc = dishCounts.get(item.dishId) ?? {
        dishId: item.dishId,
        name: item.name,
        restaurantId: item.restaurantId,
        restaurantName: item.restaurantName,
        count: 0,
        unitPrice: item.unitPrice,
      };
      dc.count += item.quantity;
      dishCounts.set(item.dishId, dc);
    }
  }

  const favoriteRestaurant = [...restCounts.values()].sort((a, b) => b.count - a.count)[0] ?? null;
  const usualItems = [...dishCounts.values()].sort((a, b) => b.count - a.count).slice(0, 5);

  return {
    orderCount: nonCancelled.length,
    favoriteRestaurant,
    usualItems,
  };
}

/**
 * Bonus: Time-of-day & simulated weather context suggestions
 */
export function getContextualSuggestion(user: UserProfile): {
  timeOfDay: string;
  weather: string;
  greeting: string;
  suggestions: string[];
} {
  const hour = new Date().getHours();
  let timeOfDay = 'lunch';
  let greeting = 'Ready for lunch?';
  let suggestions = [
    `Order something spicy under ₹${Math.min(300, user.budget)} arriving fast`,
    `Show top-rated ${user.diet} restaurants near me`,
    'A quick light meal with no allergens',
  ];

  if (hour >= 5 && hour < 11) {
    timeOfDay = 'breakfast';
    greeting = 'Good morning! Craving a warm breakfast?';
    suggestions = [
      'South Indian breakfast under ₹250',
      'Hot mild idli or dosa arriving in 30 mins',
      'Healthy breakfast bowl near me',
    ];
  } else if (hour >= 15 && hour < 19) {
    timeOfDay = 'evening snack';
    greeting = 'Evening cravings? Time for chai-time bites!';
    suggestions = [
      'Street food snacks under ₹200',
      'A sweet dessert under ₹150',
      'Spicy chaat or Chinese starter',
    ];
  } else if (hour >= 19 || hour < 5) {
    timeOfDay = 'dinner';
    greeting = 'Evening! Let Genie sort out dinner.';
    suggestions = [
      `A ${user.diet} dinner under ₹350`,
      'Hot biryani for two',
      'Kuch spicy aur jaldi bhejo under ₹300',
    ];
  }

  const cityWeather: Record<string, string> = {
    Bengaluru: 'Pleasant 23°C · light drizzle',
    Mumbai: 'Humid 29°C · breezy',
    Delhi: 'Crisp 19°C · clear',
    Hyderabad: 'Warm 27°C · clear',
    Chennai: 'Warm 30°C · coastal breeze',
    Pune: 'Cool 22°C · partly cloudy',
  };

  return {
    timeOfDay,
    weather: cityWeather[user.city] ?? 'Pleasant 25°C',
    greeting,
    suggestions,
  };
}
