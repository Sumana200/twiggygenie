import { Router, type Request, type Response } from 'express';
import {
  addToCart,
  cancelOrder,
  clearCart,
  CommerceError,
  getContextualSuggestion,
  getMenu,
  getUserPreferences,
  listOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItemQuantity,
  viewCart,
} from '../commerce.js';
import { advanceOrderStatus, orderEvents } from '../simulator.js';
import type { Diet, OrderRecord } from '../types.js';
import { requireAuth } from './auth.js';

export const commerceRouter = Router();

function sendError(res: Response, err: unknown): void {
  if (err instanceof CommerceError) {
    res.status(err.status).json({ error: err.code, message: err.message, details: err.details ?? null });
    return;
  }
  console.error('Commerce API error:', err);
  res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Unexpected server error.' });
}

commerceRouter.get('/restaurants', requireAuth, async (req: Request, res: Response) => {
  try {
    const restaurants = await searchRestaurants(req.user!, {
      query: typeof req.query.q === 'string' ? req.query.q : undefined,
      city: typeof req.query.city === 'string' ? req.query.city : undefined,
      cuisine: typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined,
      diet: typeof req.query.diet === 'string' ? (req.query.diet as Diet) : undefined,
      vegOnly: req.query.veg === 'true',
      maxPrice: req.query.maxPrice ? Number(req.query.maxPrice) : undefined,
      minRating: req.query.minRating ? Number(req.query.minRating) : undefined,
      maxEtaMinutes: req.query.maxEta ? Number(req.query.maxEta) : undefined,
      openOnly: req.query.openOnly === 'true',
      limit: req.query.limit ? Number(req.query.limit) : 40,
    });
    res.json({ count: restaurants.length, restaurants });
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.get('/restaurants/:id/menu', requireAuth, async (req: Request, res: Response) => {
  try {
    const menu = await getMenu(req.user!, String(req.params.id), {
      safeOnly: req.query.safeOnly === 'true',
      query: typeof req.query.q === 'string' ? req.query.q : undefined,
      maxPrice: req.query.maxPrice ? Number(req.query.maxPrice) : undefined,
    });
    res.json(menu);
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.get('/cart', requireAuth, async (req: Request, res: Response) => {
  try {
    res.json({ cart: await viewCart(req.user!) });
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.post('/cart/items', requireAuth, async (req: Request, res: Response) => {
  try {
    const { dishId, quantity, replaceExistingRestaurant } = req.body ?? {};
    const cart = await addToCart(req.user!, String(dishId), Number(quantity ?? 1), {
      replaceExistingRestaurant: Boolean(replaceExistingRestaurant),
    });
    res.status(201).json({ cart });
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.patch('/cart/items/:dishId', requireAuth, async (req: Request, res: Response) => {
  try {
    const cart = await updateCartItemQuantity(req.user!, String(req.params.dishId), Number(req.body?.quantity ?? 0));
    res.json({ cart });
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.delete('/cart', requireAuth, async (req: Request, res: Response) => {
  try {
    res.json({ cart: await clearCart(req.user!) });
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.post('/orders/preview', requireAuth, async (req: Request, res: Response) => {
  try {
    const preview = await previewOrder(req.user!);
    res.json(preview);
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.post('/orders', requireAuth, async (req: Request, res: Response) => {
  try {
    const { confirmationId, highValueConfirmed } = req.body ?? {};
    const order = await placeOrder(req.user!, String(confirmationId ?? ''), {
      highValueConfirmed: Boolean(highValueConfirmed),
    });
    res.status(201).json({ order });
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.get('/orders', requireAuth, async (req: Request, res: Response) => {
  try {
    res.json({ orders: await listOrders(req.user!) });
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.get('/orders/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    res.json({ order: await trackOrder(req.user!, String(req.params.id)) });
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.post('/orders/:id/cancel', requireAuth, async (req: Request, res: Response) => {
  try {
    res.json({ order: await cancelOrder(req.user!, String(req.params.id)) });
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.post('/orders/:id/advance', requireAuth, async (req: Request, res: Response) => {
  try {
    const order = await advanceOrderStatus(String(req.params.id), req.user!.id);
    if (!order) {
      res.status(404).json({ error: 'ORDER_NOT_FOUND', message: 'Order not found.' });
      return;
    }
    res.json({ order });
  } catch (err) {
    sendError(res, err);
  }
});

/**
 * G3: Live order tracking pushed over SSE
 */
commerceRouter.get('/orders/:id/stream', requireAuth, async (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  try {
    const initial = await trackOrder(req.user!, orderId);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const send = (order: OrderRecord) => {
      res.write(`event: status\ndata: ${JSON.stringify(order)}\n\n`);
    };

    send(initial);

    const onUpdate = (updated: OrderRecord) => {
      send(updated);
      if (updated.status === 'DELIVERED' || updated.status === 'CANCELLED') {
        cleanup();
        res.end();
      }
    };

    const heartbeat = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 15000);

    const cleanup = () => {
      clearInterval(heartbeat);
      orderEvents.off(`order:${orderId}`, onUpdate);
    };

    orderEvents.on(`order:${orderId}`, onUpdate);
    req.on('close', cleanup);
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.get('/preferences', requireAuth, async (req: Request, res: Response) => {
  try {
    res.json(await getUserPreferences(req.user!));
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.get('/suggestions', requireAuth, async (req: Request, res: Response) => {
  res.json(getContextualSuggestion(req.user!));
});
