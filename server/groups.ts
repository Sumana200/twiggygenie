import crypto from 'node:crypto';
import { getDb, queryAll, queryOne, runSql } from './db.js';
import { CommerceError, getRestaurantById } from './commerce.js';
import type { UserProfile } from './types.js';

export interface GroupOrderView {
  code: string;
  hostUserId: string;
  hostName: string;
  city: string;
  restaurantId: string | null;
  restaurantName: string | null;
  title: string;
  status: string;
  createdAt: string;
  items: Array<{
    id: string;
    participantName: string;
    dishId: string;
    restaurantId: string;
    dishName: string;
    vegType: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
    addedAt: string;
  }>;
  subtotal: number;
  participants: string[];
}

export async function createGroupOrder(user: UserProfile, title?: string, restaurantId?: string): Promise<GroupOrderView> {
  const db = await getDb();
  const code = crypto.randomBytes(3).toString('hex').toUpperCase();
  let restName: string | null = null;
  let restId: string | null = null;
  if (restaurantId) {
    const rest = await getRestaurantById(restaurantId, user);
    if (!rest) throw new CommerceError('RESTAURANT_NOT_FOUND', 'Restaurant not found.', 404);
    restId = rest.id;
    restName = rest.name;
  }

  runSql(
    db,
    `INSERT INTO group_orders (code, host_user_id, host_name, city, restaurant_id, restaurant_name, title, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)`,
    [code, user.id, user.name, user.city, restId, restName, title?.trim() || `${user.name}'s Group Order`, new Date().toISOString()]
  );

  return getGroupOrder(code);
}

export async function getGroupOrder(code: string): Promise<GroupOrderView> {
  const db = await getDb();
  const normalized = code.trim().toUpperCase();
  const header = queryOne<Record<string, unknown>>(db, 'SELECT * FROM group_orders WHERE code = ?', [normalized]);
  if (!header) throw new CommerceError('GROUP_NOT_FOUND', `Group order ${normalized} not found.`, 404);

  const rows = queryAll<Record<string, unknown>>(
    db,
    'SELECT * FROM group_order_items WHERE group_code = ? ORDER BY added_at ASC',
    [normalized]
  );

  const items = rows.map((r) => ({
    id: String(r.id),
    participantName: String(r.participant_name),
    dishId: String(r.dish_id),
    restaurantId: String(r.restaurant_id),
    dishName: String(r.dish_name),
    vegType: String(r.veg_type),
    unitPrice: Number(r.unit_price),
    quantity: Number(r.quantity),
    lineTotal: Number(r.unit_price) * Number(r.quantity),
    addedAt: String(r.added_at),
  }));

  const participants = [...new Set(items.map((i) => i.participantName))];
  const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);

  return {
    code: String(header.code),
    hostUserId: String(header.host_user_id),
    hostName: String(header.host_name),
    city: String(header.city),
    restaurantId: header.restaurant_id ? String(header.restaurant_id) : null,
    restaurantName: header.restaurant_name ? String(header.restaurant_name) : null,
    title: String(header.title),
    status: String(header.status),
    createdAt: String(header.created_at),
    items,
    subtotal,
    participants,
  };
}

export async function addGroupOrderItem(
  code: string,
  participantName: string,
  dishId: string,
  quantity = 1
): Promise<GroupOrderView> {
  const db = await getDb();
  const normalized = code.trim().toUpperCase();
  const group = await getGroupOrder(normalized);
  if (group.status !== 'OPEN') {
    throw new CommerceError('GROUP_CLOSED', 'This group order is closed.', 409);
  }
  const dish = queryOne<Record<string, unknown>>(
    db,
    `SELECT d.*, r.name as rest_name, r.is_open FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE d.id = ?`,
    [dishId]
  );
  if (!dish) throw new CommerceError('DISH_NOT_FOUND', 'Dish not found.', 404);
  if (!dish.is_open) throw new CommerceError('RESTAURANT_CLOSED', `${dish.rest_name} is closed.`, 403);

  const restId = String(dish.restaurant_id);
  const restName = String(dish.rest_name);
  if (group.restaurantId && group.restaurantId !== restId) {
    throw new CommerceError(
      'RESTAURANT_CONFLICT',
      `This group order is locked to ${group.restaurantName}. Please pick a dish from ${group.restaurantName}.`,
      409
    );
  }

  if (!group.restaurantId) {
    runSql(db, 'UPDATE group_orders SET restaurant_id = ?, restaurant_name = ? WHERE code = ?', [
      restId,
      restName,
      normalized,
    ]);
  }

  const itemId = `gi_${crypto.randomBytes(6).toString('hex')}`;
  runSql(
    db,
    `INSERT INTO group_order_items (id, group_code, participant_name, dish_id, restaurant_id, dish_name, veg_type, unit_price, quantity, added_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      itemId,
      normalized,
      participantName.trim() || 'Guest',
      String(dish.id),
      restId,
      String(dish.name),
      String(dish.veg_type),
      Number(dish.price),
      Math.max(1, Math.min(20, Math.round(quantity))),
      new Date().toISOString(),
    ]
  );

  return getGroupOrder(normalized);
}
