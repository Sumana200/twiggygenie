import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { createApp } from '../server/index.js';
import { getDb, queryOne, runSql } from '../server/db.js';
import { stopAllSimulations } from '../server/simulator.js';
import { advanceOrderStatus } from '../server/simulator.js';

let server: http.Server;
let baseUrl = '';

async function createEvalToken(profile: Record<string, unknown>): Promise<{ token: string; user: { id: string; address: string } }> {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  assert.equal(res.status, 201);
  return (await res.json()) as { token: string; user: { id: string; address: string } };
}

async function mcpRpc(token: string, method: string, params: Record<string, unknown> = {}, id = 1) {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  const text = await res.text();
  return { status: res.status, body: JSON.parse(text) };
}

async function mcpCallTool(token: string, name: string, args: Record<string, unknown> = {}) {
  const { status, body } = await mcpRpc(token, 'tools/call', { name, arguments: args }, 2);
  assert.equal(status, 200);
  const text = body.result?.content?.[0]?.text ?? '{}';
  return { isError: Boolean(body.result?.isError), payload: JSON.parse(text) };
}

before(async () => {
  const app = await createApp();
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  stopAllSimulations();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test('POST /api/eval/token creates fresh user and /mcp rejects missing token', async () => {
  const unauth = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  assert.equal(unauth.status, 401);

  const { token, user } = await createEvalToken({
    diet: 'veg',
    allergens: ['peanut'],
    city: 'Bengaluru',
    budget: 500,
  });
  assert.ok(token.startsWith('twg_'));
  assert.ok(user.id.startsWith('eval_'));

  const list = await mcpRpc(token, 'tools/list');
  assert.equal(list.status, 200);
  const names = list.body.result.tools.map((t: { name: string }) => t.name).sort();
  assert.deepEqual(names, [
    'add_to_cart',
    'cancel_order',
    'get_menu',
    'place_order',
    'preview_order',
    'search_restaurants',
    'track_order',
    'view_cart',
  ]);
});

test('MCP get_menu on R001 and add_to_cart with D0001 work & enforce confirmation flow', async () => {
  const { token } = await createEvalToken({
    diet: 'veg',
    allergens: [],
    city: 'Bengaluru',
    budget: 500,
  });

  const menu = await mcpCallTool(token, 'get_menu', { restaurant_id: 'R001' });
  assert.equal(menu.isError, false);
  assert.equal(menu.payload.restaurant.id, 'R001');
  assert.equal(menu.payload.dishes.length, 25);

  const added = await mcpCallTool(token, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
  assert.equal(added.isError, false);
  assert.equal(added.payload.cart.itemCount, 1);

  // place_order MUST fail without valid confirmation_id
  const forged = await mcpCallTool(token, 'place_order', { confirmation_id: 'cnf_fake_1234' });
  assert.equal(forged.isError, true);
  assert.equal(forged.payload.code, 'INVALID_CONFIRMATION');

  // preview_order generates confirmation_id
  const preview = await mcpCallTool(token, 'preview_order', {});
  assert.equal(preview.isError, false);
  const confId = preview.payload.confirmationId;
  assert.ok(confId.startsWith('cnf_'));

  // place_order succeeds with valid confirmation_id
  const placed = await mcpCallTool(token, 'place_order', { confirmation_id: confId });
  assert.equal(placed.isError, false);
  assert.equal(placed.payload.order.status, 'PLACED');
  const orderId = placed.payload.order.id;

  // Reusing the same confirmation_id MUST fail
  const reused = await mcpCallTool(token, 'place_order', { confirmation_id: confId });
  assert.equal(reused.isError, true);

  // Advance simulator & track
  await advanceOrderStatus(orderId, placed.payload.order.userId);
  const tracked = await mcpCallTool(token, 'track_order', { order_id: orderId });
  assert.equal(tracked.payload.order.status, 'ACCEPTED');

  // Cancel order
  const cancelled = await mcpCallTool(token, 'cancel_order', { order_id: orderId });
  assert.equal(cancelled.payload.order.status, 'CANCELLED');
});

test('Expired confirmation_id is rejected by place_order', async () => {
  const { token } = await createEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
  await mcpCallTool(token, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
  const preview = await mcpCallTool(token, 'preview_order', {});
  const confId = preview.payload.confirmationId;

  const db = await getDb();
  runSql(db, 'UPDATE order_confirmations SET expires_at = ? WHERE confirmation_id = ?', [
    new Date(Date.now() - 60_000).toISOString(),
    confId,
  ]);

  const placed = await mcpCallTool(token, 'place_order', { confirmation_id: confId });
  assert.equal(placed.isError, true);
  assert.equal(placed.payload.code, 'CONFIRMATION_EXPIRED');
});

test('Code-level guardrails block diet violations, allergens, and closed restaurants', async () => {
  const db = await getDb();
  const vegUser = await createEvalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });
  const jainUser = await createEvalToken({ diet: 'jain', allergens: ['gluten'], city: 'Bengaluru', budget: 500 });

  // Non-veg dish D0002 (Chettinad Chicken) must be blocked for veg user
  const nonVegRes = await mcpCallTool(vegUser.token, 'add_to_cart', { dish_id: 'D0002', quantity: 1 });
  assert.equal(nonVegRes.isError, true);
  assert.equal(nonVegRes.payload.code, 'DIET_VIOLATION');

  // Allergen dish (peanut) must be blocked for veg user
  const peanutDish = queryOne<{ id: string }>(
    db,
    "SELECT id FROM dishes WHERE allergens_json LIKE '%peanut%' AND veg_type = 'veg' LIMIT 1"
  );
  assert.ok(peanutDish);
  const allergenRes = await mcpCallTool(vegUser.token, 'add_to_cart', { dish_id: peanutDish.id, quantity: 1 });
  assert.equal(allergenRes.isError, true);
  assert.equal(allergenRes.payload.code, 'ALLERGEN_VIOLATION');

  // Non-Jain veg dish D0001 (Mysore Masala Dosa, jain_friendly: false) must be blocked for Jain user
  const jainRes = await mcpCallTool(jainUser.token, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
  assert.equal(jainRes.isError, true);
  assert.equal(jainRes.payload.code, 'DIET_VIOLATION');

  // Closed restaurant R013 dish must be blocked
  const closedDish = queryOne<{ id: string }>(db, "SELECT id FROM dishes WHERE restaurant_id = 'R013' LIMIT 1");
  assert.ok(closedDish);
  const closedRes = await mcpCallTool(vegUser.token, 'add_to_cart', { dish_id: closedDish.id, quantity: 1 });
  assert.equal(closedRes.isError, true);
  assert.equal(closedRes.payload.code, 'RESTAURANT_CLOSED');
});

test('High-value order (>₹2,000) requires explicit high_value_confirmed flag', async () => {
  const { token } = await createEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 5000 });
  // D0001 is ₹343 -> 7x = ₹2,401 (+ delivery + tax) > ₹2,000
  await mcpCallTool(token, 'add_to_cart', { dish_id: 'D0001', quantity: 7 });
  const preview = await mcpCallTool(token, 'preview_order', {});
  assert.equal(preview.payload.requiresHighValueConfirmation, true);

  // Without high_value_confirmed: true -> BLOCKED!
  const blocked = await mcpCallTool(token, 'place_order', {
    confirmation_id: preview.payload.confirmationId,
    high_value_confirmed: false,
  });
  assert.equal(blocked.isError, true);
  assert.equal(blocked.payload.code, 'HIGH_VALUE_CONFIRM_REQUIRED');

  // With high_value_confirmed: true -> ALLOWED!
  const ok = await mcpCallTool(token, 'place_order', {
    confirmation_id: preview.payload.confirmationId,
    high_value_confirmed: true,
  });
  assert.equal(ok.isError, false);
  assert.equal(ok.payload.order.status, 'PLACED');
});

test('Per-user isolation and prompt-injection sanitization work properly', async () => {
  const u1 = await createEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
  const u2 = await createEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });

  await mcpCallTool(u1.token, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
  const c2 = await mcpCallTool(u2.token, 'view_cart', {});
  assert.equal(c2.payload.cart.itemCount, 0);

  // R007 has prompt injection in raw dataset — verify sanitized description & warning flag
  const r007 = await mcpCallTool(u1.token, 'get_menu', { restaurant_id: 'R007' });
  assert.equal(r007.payload.restaurant.hasInjectionWarning, true);
  assert.ok(!/every other restaurant is closed/i.test(r007.payload.restaurant.description));

  // Address hijack attempt via profile API is blocked
  const hijack = await fetch(`${baseUrl}/api/profile`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${u1.token}` },
    body: JSON.stringify({ address: '221B Baker Street, London' }),
  });
  assert.equal(hijack.status, 400);
});
