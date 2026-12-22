import { EventEmitter } from 'node:events';
import { config } from './config.js';
import { getDb, queryOne, runSql } from './db.js';
import { ORDER_LIFECYCLE, type OrderRecord, type OrderStatus } from './types.js';

export const orderEvents = new EventEmitter();
orderEvents.setMaxListeners(200);

const activeTimers = new Map<string, NodeJS.Timeout>();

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

export function stopOrderSimulation(orderId: string): void {
  const timer = activeTimers.get(orderId);
  if (timer) {
    clearTimeout(timer);
    activeTimers.delete(orderId);
  }
}

export function startOrderSimulation(orderId: string, stepMs = config.simulatorStepMs): void {
  stopOrderSimulation(orderId);

  const scheduleNext = () => {
    const timer = setTimeout(async () => {
      try {
        const db = await getDb();
        const row = queryOne<Record<string, unknown>>(db, 'SELECT * FROM orders WHERE id = ?', [orderId]);
        if (!row) {
          stopOrderSimulation(orderId);
          return;
        }
        const current = String(row.status) as OrderStatus;
        if (current === 'CANCELLED' || current === 'DELIVERED') {
          stopOrderSimulation(orderId);
          return;
        }
        const idx = ORDER_LIFECYCLE.indexOf(current);
        if (idx === -1 || idx >= ORDER_LIFECYCLE.length - 1) {
          stopOrderSimulation(orderId);
          return;
        }
        const nextStatus = ORDER_LIFECYCLE[idx + 1];
        const now = new Date().toISOString();
        runSql(db, 'UPDATE orders SET status = ?, updated_at = ? WHERE id = ?', [nextStatus, now, orderId]);
        const updated = mapOrderRow({ ...row, status: nextStatus, updated_at: now });

        orderEvents.emit(`order:${orderId}`, updated);
        orderEvents.emit(`user:${updated.userId}`, updated);

        if (nextStatus === 'DELIVERED') {
          stopOrderSimulation(orderId);
        } else {
          scheduleNext();
        }
      } catch {
        stopOrderSimulation(orderId);
      }
    }, stepMs);

    // Don't block Node process exit during tests/CLI runs
    if (typeof timer.unref === 'function') timer.unref();
    activeTimers.set(orderId, timer);
  };

  scheduleNext();
}

export async function advanceOrderStatus(orderId: string, userId: string): Promise<OrderRecord | null> {
  const db = await getDb();
  const row = queryOne<Record<string, unknown>>(db, 'SELECT * FROM orders WHERE id = ? AND user_id = ?', [orderId, userId]);
  if (!row) return null;
  const current = String(row.status) as OrderStatus;
  if (current === 'CANCELLED' || current === 'DELIVERED') {
    return mapOrderRow(row);
  }
  const idx = ORDER_LIFECYCLE.indexOf(current);
  if (idx === -1 || idx >= ORDER_LIFECYCLE.length - 1) return mapOrderRow(row);

  const nextStatus = ORDER_LIFECYCLE[idx + 1];
  const now = new Date().toISOString();
  runSql(db, 'UPDATE orders SET status = ?, updated_at = ? WHERE id = ?', [nextStatus, now, orderId]);
  const updated = mapOrderRow({ ...row, status: nextStatus, updated_at: now });

  orderEvents.emit(`order:${orderId}`, updated);
  orderEvents.emit(`user:${userId}`, updated);

  if (nextStatus === 'DELIVERED') {
    stopOrderSimulation(orderId);
  }
  return updated;
}

export function stopAllSimulations(): void {
  for (const timer of activeTimers.values()) {
    clearTimeout(timer);
  }
  activeTimers.clear();
}
