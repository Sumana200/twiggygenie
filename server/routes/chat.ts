import { Router, type Request, type Response } from 'express';
import { clearChatHistory, getChatHistory, runGenieTurn } from '../agent/engine.js';
import { getActiveLlmProvider } from '../agent/llm.js';
import { requireAuth } from './auth.js';

export const chatRouter = Router();

chatRouter.get('/chat/history', requireAuth, async (req: Request, res: Response) => {
  const history = await getChatHistory(req.user!.id);
  const provider = getActiveLlmProvider();
  res.json({
    messages: history,
    agent: provider ? { provider: provider.name, model: provider.model } : { provider: 'deterministic-mcp', model: 'twiggy-genie-rules-v2' },
  });
});

chatRouter.delete('/chat/history', requireAuth, async (req: Request, res: Response) => {
  await clearChatHistory(req.user!.id);
  res.json({ ok: true });
});

/**
 * G1: Streaming Genie chat over SSE with readable tool-call trace, live cart updates,
 * confirmation preview cards, and placed order payloads.
 */
chatRouter.post('/chat', requireAuth, async (req: Request, res: Response) => {
  const message = String(req.body?.message ?? '').trim();
  if (!message) {
    res.status(400).json({ error: 'EMPTY_MESSAGE', message: 'Please enter a message.' });
    return;
  }

  const wantsStream = req.headers.accept?.includes('text/event-stream') || req.body?.stream !== false;

  if (!wantsStream) {
    const result = await runGenieTurn(req.user!, message, {
      pendingConfirmationId: req.body?.pendingConfirmationId ?? null,
      pendingHighValue: Boolean(req.body?.pendingHighValue),
      lastOrderId: req.body?.lastOrderId ?? null,
    });
    res.json(result);
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const emit = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const result = await runGenieTurn(req.user!, message, {
      pendingConfirmationId: req.body?.pendingConfirmationId ?? null,
      pendingHighValue: Boolean(req.body?.pendingHighValue),
      lastOrderId: req.body?.lastOrderId ?? null,
      onTrace: (tr) => emit('tool', tr),
    });

    // Stream reply tokens smoothly for crisp UX
    const chunks = result.reply.match(/\S+\s*|\n+/g) ?? [result.reply];
    for (const chunk of chunks) {
      emit('token', { text: chunk });
      await new Promise((r) => setTimeout(r, 12));
    }

    emit('cart', { cart: result.cart });
    if (result.preview) emit('preview', { preview: result.preview });
    if (result.order) emit('order', { order: result.order });
    emit('done', {
      reply: result.reply,
      trace: result.trace,
      cart: result.cart,
      preview: result.preview ?? null,
      order: result.order ?? null,
      actionType: result.actionType,
      provider: result.provider,
      model: result.model,
    });
    res.end();
  } catch (err) {
    console.error('Chat SSE error:', err);
    emit('error', { message: err instanceof Error ? err.message : 'Agent error' });
    res.end();
  }
});
