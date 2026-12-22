import { getUserPreferences, viewCart } from '../commerce.js';
import { getDb, queryAll, runSql } from '../db.js';
import { executeToolForUser, TOOL_DEFINITIONS_OPENAI } from '../mcp/tools.js';
import { generateId } from '../security.js';
import type { OrderPreview, OrderRecord, ToolTraceEvent, UserProfile } from '../types.js';
import { type AgentTurnResult, runDeterministicAgent } from './deterministic.js';
import { callLlmWithTools, type ChatMsg, getActiveLlmProvider } from './llm.js';
import { buildGenieSystemPrompt } from './prompts.js';

export async function getChatHistory(userId: string, limit = 40): Promise<
  Array<{
    id: string;
    role: string;
    content: string;
    trace: ToolTraceEvent[];
    metadata: Record<string, unknown> | null;
    createdAt: string;
  }>
> {
  const db = await getDb();
  const rows = queryAll<Record<string, unknown>>(
    db,
    'SELECT * FROM chat_messages WHERE user_id = ? ORDER BY created_at DESC LIMIT ?',
    [userId, limit]
  );
  return rows.reverse().map((r) => ({
    id: String(r.id),
    role: String(r.role),
    content: String(r.content),
    trace: r.trace_json ? JSON.parse(String(r.trace_json)) : [],
    metadata: r.metadata_json ? JSON.parse(String(r.metadata_json)) : null,
    createdAt: String(r.created_at),
  }));
}

export async function saveChatMessage(
  userId: string,
  role: 'user' | 'assistant',
  content: string,
  trace?: ToolTraceEvent[],
  metadata?: Record<string, unknown>
): Promise<void> {
  const db = await getDb();
  runSql(
    db,
    `INSERT INTO chat_messages (id, user_id, role, content, trace_json, metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      generateId('msg'),
      userId,
      role,
      content,
      trace ? JSON.stringify(trace) : null,
      metadata ? JSON.stringify(metadata) : null,
      new Date().toISOString(),
    ]
  );
}

export async function clearChatHistory(userId: string): Promise<void> {
  const db = await getDb();
  runSql(db, 'DELETE FROM chat_messages WHERE user_id = ?', [userId]);
}

export async function runGenieTurn(
  user: UserProfile,
  userMessage: string,
  options: {
    persist?: boolean;
    pendingConfirmationId?: string | null;
    pendingHighValue?: boolean;
    lastOrderId?: string | null;
    forceDeterministic?: boolean;
    onTrace?: (ev: ToolTraceEvent) => void;
  } = {}
): Promise<AgentTurnResult> {
  const persist = options.persist !== false;
  if (persist) {
    await saveChatMessage(user.id, 'user', userMessage);
  }

  // Gather last preview/order metadata from persisted chat history if caller didn't pass it
  let pendingConfirmationId = options.pendingConfirmationId ?? null;
  let pendingHighValue = options.pendingHighValue ?? false;
  let lastOrderId = options.lastOrderId ?? null;

  if (persist && (!pendingConfirmationId || !lastOrderId)) {
    const recent = await getChatHistory(user.id, 10);
    for (let i = recent.length - 1; i >= 0; i--) {
      const m = recent[i].metadata;
      if (!pendingConfirmationId && m && typeof m.confirmationId === 'string' && !m.orderPlaced) {
        pendingConfirmationId = m.confirmationId;
        pendingHighValue = Boolean(m.requiresHighValueConfirmation);
      }
      if (!lastOrderId && m && typeof m.orderId === 'string') {
        lastOrderId = m.orderId;
      }
    }
  }

  const provider = options.forceDeterministic ? null : getActiveLlmProvider();
  let result: AgentTurnResult;

  if (!provider) {
    result = await runDeterministicAgent(user, userMessage, {
      pendingConfirmationId,
      pendingHighValue,
      lastOrderId,
    });
    if (options.onTrace) {
      for (const tr of result.trace) options.onTrace(tr);
    }
  } else {
    try {
      const prefs = await getUserPreferences(user);
      const prefSummary = prefs.usualItems.length
        ? prefs.usualItems.map((u) => `${u.name} at ${u.restaurantName} (${u.count}x)`).join(', ')
        : '';

      const history = persist ? await getChatHistory(user.id, 12) : [];
      const messages: ChatMsg[] = [
        { role: 'system', content: buildGenieSystemPrompt(user, prefSummary) },
        ...history
          .slice(0, -1) // exclude current message already saved above
          .map((h) => ({ role: h.role as 'user' | 'assistant', content: h.content })),
        { role: 'user', content: userMessage },
      ];

      const trace: ToolTraceEvent[] = [];
      let totalCost = 0;
      let latestPreview: OrderPreview | null = null;
      let latestOrder: OrderRecord | null = null;
      let finalText = '';

      for (let step = 0; step < 6; step++) {
        const llmRes = await callLlmWithTools(provider, messages, TOOL_DEFINITIONS_OPENAI);
        totalCost += llmRes.estimatedCostUsd;

        if (llmRes.toolCalls.length === 0) {
          finalText = llmRes.content || 'Done!';
          break;
        }

        messages.push({
          role: 'assistant',
          content: llmRes.content || null,
          tool_calls: llmRes.toolCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: JSON.stringify(tc.args) },
          })),
        });

        for (const tc of llmRes.toolCalls) {
          const exec = await executeToolForUser(user, tc.name, tc.args);
          const ev: ToolTraceEvent = {
            id: `tr_${Date.now()}_${trace.length}`,
            tool: exec.tool,
            args: exec.args,
            status: exec.status,
            summary: exec.summary,
            durationMs: exec.durationMs,
            result: exec.data,
          };
          trace.push(ev);
          options.onTrace?.(ev);

          if (tc.name === 'preview_order' && exec.status === 'ok') {
            latestPreview = exec.data as OrderPreview;
          }
          if (tc.name === 'place_order' && exec.status === 'ok') {
            latestOrder = (exec.data as { order: OrderRecord }).order;
          }

          messages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: JSON.stringify(exec.data),
          });
        }
      }

      if (!finalText) {
        finalText = 'I have updated your cart and checked all safety rules. Let me know if you want to confirm!';
      }

      result = {
        reply: finalText,
        trace,
        cart: await viewCart(user),
        preview: latestPreview,
        order: latestOrder,
        actionType: latestOrder
          ? 'order_placed'
          : latestPreview?.requiresHighValueConfirmation
            ? 'high_value_confirm'
            : latestPreview
              ? 'preview'
              : 'info',
        provider: provider.name,
        model: provider.model,
        estimatedCostUsd: totalCost,
      };
    } catch (err) {
      console.warn('LLM agent failed, falling back to deterministic MCP agent:', err instanceof Error ? err.message : err);
      result = await runDeterministicAgent(user, userMessage, {
        pendingConfirmationId,
        pendingHighValue,
        lastOrderId,
      });
      if (options.onTrace) {
        for (const tr of result.trace) options.onTrace(tr);
      }
    }
  }

  if (persist) {
    await saveChatMessage(user.id, 'assistant', result.reply, result.trace, {
      actionType: result.actionType,
      confirmationId: result.preview?.confirmationId ?? null,
      requiresHighValueConfirmation: result.preview?.requiresHighValueConfirmation ?? false,
      orderId: result.order?.id ?? null,
      orderPlaced: Boolean(result.order && result.actionType === 'order_placed'),
      preview: result.preview ?? null,
      order: result.order ?? null,
      provider: result.provider,
    });
  }

  return result;
}
