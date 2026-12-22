import { Router, type Request, type Response } from 'express';
import { addToCart, CommerceError, getMenu, searchRestaurants } from '../commerce.js';
import { addGroupOrderItem, createGroupOrder, getGroupOrder } from '../groups.js';
import { CITY_COORDS } from '../config.js';
import type { UserProfile } from '../types.js';
import { requireAuth } from './auth.js';

export const groupsRouter = Router();

function sendError(res: Response, err: unknown): void {
  if (err instanceof CommerceError) {
    res.status(err.status).json({ error: err.code, message: err.message });
    return;
  }
  console.error('Group order error:', err);
  res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Unexpected server error.' });
}

groupsRouter.post('/groups', requireAuth, async (req: Request, res: Response) => {
  try {
    const group = await createGroupOrder(req.user!, req.body?.title, req.body?.restaurantId);
    res.status(201).json({ group });
  } catch (err) {
    sendError(res, err);
  }
});

// Public read so friends can open the shared link without logging in
groupsRouter.get('/groups/:code', async (req: Request, res: Response) => {
  try {
    const group = await getGroupOrder(String(req.params.code));
    const coords = CITY_COORDS[group.city] ?? CITY_COORDS.Bengaluru;
    const guestProfile: UserProfile = {
      id: 'guest',
      email: 'guest@twiggy.local',
      name: 'Guest',
      city: group.city,
      address: coords.defaultAddress,
      lat: coords.lat,
      lng: coords.lng,
      diet: 'nonveg',
      allergens: [],
      budget: 1000,
      isEvalUser: false,
      createdAt: new Date().toISOString(),
    };

    const restaurants = group.restaurantId
      ? []
      : await searchRestaurants(guestProfile, { city: group.city, openOnly: true, limit: 15 });
    const menu = group.restaurantId ? await getMenu(guestProfile, group.restaurantId) : null;

    res.json({ group, restaurants, menu });
  } catch (err) {
    sendError(res, err);
  }
});

groupsRouter.post('/groups/:code/items', async (req: Request, res: Response) => {
  try {
    const { participantName, dishId, quantity } = req.body ?? {};
    const group = await addGroupOrderItem(
      String(req.params.code),
      String(participantName ?? 'Friend'),
      String(dishId ?? ''),
      Number(quantity ?? 1)
    );
    res.status(201).json({ group });
  } catch (err) {
    sendError(res, err);
  }
});

groupsRouter.post('/groups/:code/import-to-cart', requireAuth, async (req: Request, res: Response) => {
  try {
    const group = await getGroupOrder(String(req.params.code));
    let lastCart = null;
    const skipped: Array<{ dishName: string; reason: string }> = [];

    for (const item of group.items) {
      try {
        lastCart = await addToCart(req.user!, item.dishId, item.quantity, {
          replaceExistingRestaurant: lastCart === null,
        });
      } catch (err) {
        if (err instanceof CommerceError) {
          skipped.push({ dishName: item.dishName, reason: err.message });
        }
      }
    }
    res.json({ cart: lastCart, skipped });
  } catch (err) {
    sendError(res, err);
  }
});
