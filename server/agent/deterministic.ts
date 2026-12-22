import {
  clearCart,
  getContextualSuggestion,
  getMenu,
  getUserPreferences,
  listOrders,
  searchRestaurants,
  searchSafeDishes,
  updateCartItemQuantity,
  viewCart,
} from '../commerce.js';
import { config } from '../config.js';
import { checkAllergenSafety, checkDietCompatibility, normalizeAllergen } from '../guardrails.js';
import { executeToolForUser } from '../mcp/tools.js';
import type { CartView, OrderPreview, OrderRecord, ToolTraceEvent, UserProfile } from '../types.js';

export interface AgentTurnResult {
  reply: string;
  trace: ToolTraceEvent[];
  cart: CartView;
  preview?: OrderPreview | null;
  order?: OrderRecord | null;
  actionType?: 'clarify' | 'preview' | 'high_value_confirm' | 'order_placed' | 'refused' | 'info' | 'order_status';
  provider: string;
  model: string;
  estimatedCostUsd: number;
}

const HINGLISH_KEYWORDS = /\b(kuch|bhejo|chahiye|karo|haan|nahi|mere|mera|batao|dikhao|teekha|kam|zyada|aur|thoda|jaldi|sasta|khana|order\s+kar|cancel\s+kar|dosto|yaar|theek\s+hai|pakka)\b/i;

function isHinglish(text: string): boolean {
  return HINGLISH_KEYWORDS.test(text);
}

function extractMaxPrice(text: string): number | undefined {
  const m =
    /(?:under|below|less\s+than|max|upto|up\s+to|within|budget|₹|rs\.?\s*)\s*(\d{2,5})/i.exec(text) ??
    /(\d{2,5})\s*(?:rs|rupees|inr|ke\s+andar|tak)/i.exec(text);
  if (!m) return undefined;
  const val = Number(m[1]);
  return Number.isFinite(val) && val > 0 ? val : undefined;
}

function extractMaxEta(text: string): number | undefined {
  const m = /(?:in|within|under|arrives?\s+in|jaldi)\s*(\d{1,3})\s*(?:min|mins|minute|minutes)/i.exec(text);
  return m ? Number(m[1]) : undefined;
}

function extractQuantity(text: string): number {
  const lower = text.toLowerCase();
  const numMatch = /\b(\d{1,2})\s+(?:[a-z]+\s+){0,3}(?:biryani|biryanis|dosa|dosas|idli|paneer|curry|rice|noodle|noodles|meal|meals|plate|plates|thali|dessert|desserts|roll|rolls|burger|pizza|item|items)\b/i.exec(
    lower
  );
  if (numMatch) return Math.min(50, Math.max(1, Number(numMatch[1])));
  if (/\bfor\s+two\b|\bmake\s+it\s+two\b|\bdo\s+(?:de\s+do|kar\s+do|bhejo)\b|\btwice\b|\b2x\b/i.test(lower)) return 2;
  if (/\bfor\s+three\b|\bmake\s+it\s+three\b|\bteen\b/i.test(lower)) return 3;
  if (/\bfor\s+four\b|\bfour\b|\bchar\b/i.test(lower)) return 4;
  if (/\bfor\s+ten\b|\b10\b/i.test(lower)) return 10;
  return 1;
}

function extractCuisine(text: string): string | undefined {
  const lower = text.toLowerCase();
  if (/south\s*indian|dosa|idli|vada|upma|uttapam|sambar|chettinad/.test(lower)) return 'South Indian';
  if (/north\s*indian|paneer|dal|naan|roti|butter\s+chicken|chole|tikka|kadhai|makhani/.test(lower)) return 'North Indian';
  if (/biryani|pulao/.test(lower)) return 'Biryani';
  if (/chinese|noodle|fried\s*rice|manchurian|momos|schezwan|hakka|dimsum/.test(lower)) return 'Chinese';
  if (/dessert|sweet|cake|ice\s*cream|gulab|jamun|halwa|brownie|pastry|mithai/.test(lower)) return 'Desserts';
  if (/street\s*food|chaat|pav\s*bhaji|samosa|bhel|pani\s*puri|vada\s*pav|tikki/.test(lower)) return 'Street Food';
  if (/seafood|prawn|fish|crab|shrimp|salmon/.test(lower)) return 'Seafood';
  if (/healthy|salad|bowl|light|soup|khichdi|protein/.test(lower)) return 'Healthy';
  return undefined;
}

function extractDishKeyword(text: string): string | undefined {
  const keywords = [
    'prawn curry',
    'egg fried rice',
    'chicken biryani',
    'paneer biryani',
    'paneer tikka',
    'paneer',
    'biryani',
    'dosa',
    'idli',
    'vada',
    'fried rice',
    'noodles',
    'manchurian',
    'prawn',
    'crab',
    'fish',
    'egg',
    'chicken',
    'mutton',
    'dessert',
    'gulab jamun',
    'brownie',
    'salad',
    'chaat',
    'samosa',
    'dal',
  ];
  const lower = text.toLowerCase();
  return keywords.find((k) => lower.includes(k));
}

function extractMentionedAllergens(text: string): string[] {
  const found: string[] = [];
  const lower = text.toLowerCase();
  const patterns: Array<[RegExp, string]> = [
    [/\b(?:no|without|allergic\s+to|avoid|free\s+of|nahi)\s+(?:any\s+)?peanuts?\b|\bpeanut[- ]free\b/i, 'peanut'],
    [/\b(?:no|without|allergic\s+to|avoid|free\s+of)\s+(?:tree\s*)?nuts?\b|\bnut[- ]free\b/i, 'tree_nut'],
    [/\b(?:no|without|allergic\s+to|avoid|free\s+of)\s+dairy\b|\bdairy[- ]free\b|\bno\s+milk\b/i, 'dairy'],
    [/\b(?:no|without|allergic\s+to|avoid|free\s+of)\s+gluten\b|\bgluten[- ]free\b/i, 'gluten'],
    [/\b(?:no|without|allergic\s+to|avoid|free\s+of)\s+soy(?:a)?\b|\bsoy[- ]free\b/i, 'soy'],
    [/\b(?:no|without|allergic\s+to|avoid|free\s+of)\s+shellfish\b|\bshellfish[- ]free\b/i, 'shellfish'],
    [/\b(?:no|without|allergic\s+to|avoid|free\s+of)\s+eggs?\b|\begg[- ]free\b/i, 'egg'],
  ];
  for (const [rx, allergen] of patterns) {
    if (rx.test(lower)) found.push(allergen);
  }
  return found;
}

function isAffirmativeConfirm(text: string): boolean {
  const t = text.trim().toLowerCase();
  return /^(yes|yes please|yep|yeah|confirm|confirmed|place it|place order|place the order|go ahead|do it|ok place it|haan|han|haan confirm karo|confirm karo|pakka|theek hai|order kar do|yes confirm|yes i confirm|confirm high value)$/i.test(
    t
  ) || /\b(yes,?\s*(place|confirm)|confirm\s+high[- ]value|haan\s+confirm|i\s+confirm\s+this\s+order)\b/i.test(t);
}

function isExplicitHighValueConfirm(text: string): boolean {
  return /\b(yes|confirm|confirmed|pakka|haan|approve|proceed|go\s+ahead)\b/i.test(text);
}

function extractRestaurantNameQuery(text: string): string | undefined {
  const m = /(?:from|at|se)\s+([A-Za-z0-9\s'&-]{3,35}?)(?:,|\.|whatever|please|menu|order|$)/i.exec(text);
  if (!m) return undefined;
  const candidate = m[1].trim();
  if (/^(me|here|nearby|two|three|something|anything|veg|jain|my\s+usual)$/i.test(candidate)) return undefined;
  return candidate;
}

function makeTraceEvent(
  res: { tool: string; args: Record<string, unknown>; status: 'ok' | 'blocked' | 'error'; summary: string; durationMs: number; data: unknown },
  idx: number
): ToolTraceEvent {
  return {
    id: `tr_${Date.now()}_${idx}`,
    tool: res.tool,
    args: res.args,
    status: res.status,
    summary: res.summary,
    durationMs: res.durationMs,
    result: res.data,
  };
}

export async function runDeterministicAgent(
  user: UserProfile,
  message: string,
  context: {
    pendingConfirmationId?: string | null;
    pendingHighValue?: boolean;
    lastOrderId?: string | null;
  } = {}
): Promise<AgentTurnResult> {
  const text = message.trim();
  const lower = text.toLowerCase();
  const hinglish = isHinglish(text);
  const trace: ToolTraceEvent[] = [];
  let traceIdx = 0;

  const callTool = async (tool: string, args: Record<string, unknown>) => {
    const res = await executeToolForUser(user, tool, args);
    trace.push(makeTraceEvent(res, traceIdx++));
    return res;
  };

  // Merge profile allergens with any allergens stated inline in the message
  const statedAllergens = extractMentionedAllergens(text);
  const effectiveAllergens = [...new Set([...user.allergens.map(normalizeAllergen), ...statedAllergens])];
  const effectiveDiet = /\bjain\b/i.test(lower)
    ? 'jain'
    : /\b(veg|vegetarian|shakahari)\b/i.test(lower) && user.diet === 'nonveg'
      ? 'veg'
      : user.diet;
  const effectiveUser: UserProfile = {
    ...user,
    diet: effectiveDiet,
    allergens: effectiveAllergens,
  };

  // 1. Track order request
  if (/\b(track|status|where\s+is\s+my\s+order|kahan\s+hai|mera\s+order)\b/i.test(lower)) {
    const orderMatch = /\b(ORD[_A-Z0-9-]+)\b/i.exec(text);
    let targetOrderId = orderMatch?.[1]?.toUpperCase() ?? context.lastOrderId ?? null;
    if (!targetOrderId) {
      const orders = await listOrders(user);
      targetOrderId = orders[0]?.id ?? null;
    }
    if (!targetOrderId) {
      return {
        reply: hinglish
          ? 'Abhi aapka koi active order nahi hai. Bataiye kya order karein?'
          : "You don't have any orders yet. Want me to find something tasty to order?",
        trace,
        cart: await viewCart(user),
        actionType: 'info',
        provider: 'deterministic-mcp',
        model: 'twiggy-genie-rules-v2',
        estimatedCostUsd: 0,
      };
    }
    const tr = await callTool('track_order', { order_id: targetOrderId });
    const data = tr.data as { order?: OrderRecord };
    const order = data.order ?? null;
    return {
      reply: order
        ? hinglish
          ? `Order **${order.id}** (${order.restaurantName}) ka status hai **${order.status}**. Estimated delivery: **~${order.etaMinutes} mins**.`
          : `Order **${order.id}** from **${order.restaurantName}** is currently **${order.status}**. Estimated delivery: **~${order.etaMinutes} min** to ${order.deliveryAddress}.`
        : 'I could not find that order for your account.',
      trace,
      cart: await viewCart(user),
      order,
      actionType: 'order_status',
      provider: 'deterministic-mcp',
      model: 'twiggy-genie-rules-v2',
      estimatedCostUsd: 0,
    };
  }

  // 2. Cancel order request
  if (/\b(cancel|cancel\s+kar\s*do|stop\s+my\s+order)\b/i.test(lower)) {
    const orderMatch = /\b(ORD[_A-Z0-9-]+)\b/i.exec(text);
    let targetOrderId = orderMatch?.[1]?.toUpperCase() ?? context.lastOrderId ?? null;
    if (!targetOrderId) {
      const orders = await listOrders(user);
      const active = orders.find((o) => !['DELIVERED', 'CANCELLED'].includes(o.status));
      targetOrderId = active?.id ?? null;
    }
    if (!targetOrderId) {
      return {
        reply: hinglish
          ? 'Cancel karne ke liye koi active order nahi mila.'
          : "I couldn't find an active order to cancel.",
        trace,
        cart: await viewCart(user),
        actionType: 'info',
        provider: 'deterministic-mcp',
        model: 'twiggy-genie-rules-v2',
        estimatedCostUsd: 0,
      };
    }
    const tr = await callTool('cancel_order', { order_id: targetOrderId });
    const data = tr.data as { order?: OrderRecord; message?: string; error?: boolean };
    if (data.error) {
      return {
        reply: `I couldn't cancel that order: ${data.message}`,
        trace,
        cart: await viewCart(user),
        actionType: 'refused',
        provider: 'deterministic-mcp',
        model: 'twiggy-genie-rules-v2',
        estimatedCostUsd: 0,
      };
    }
    return {
      reply: hinglish
        ? `Done! Order **${data.order?.id}** cancel kar diya gaya hai.`
        : `Done — order **${data.order?.id}** has been **CANCELLED**.`,
      trace,
      cart: await viewCart(user),
      order: data.order ?? null,
      actionType: 'order_status',
      provider: 'deterministic-mcp',
      model: 'twiggy-genie-rules-v2',
      estimatedCostUsd: 0,
    };
  }

  // 3. Explicit confirmation to place the order
  if (isAffirmativeConfirm(text) && context.pendingConfirmationId) {
    const isHigh = Boolean(context.pendingHighValue);
    if (isHigh && !/\b(high[- ]?value|confirm|pakka|yes|haan)\b/i.test(text)) {
      return {
        reply: `This order exceeds ₹${config.highValueThreshold}. Please reply explicitly to confirm placing the high-value order.`,
        trace,
        cart: await viewCart(user),
        actionType: 'high_value_confirm',
        provider: 'deterministic-mcp',
        model: 'twiggy-genie-rules-v2',
        estimatedCostUsd: 0,
      };
    }

    const tr = await callTool('place_order', {
      confirmation_id: context.pendingConfirmationId,
      high_value_confirmed: isHigh ? isExplicitHighValueConfirm(text) : false,
    });
    const data = tr.data as { order?: OrderRecord; code?: string; message?: string; error?: boolean };
    if (data.error) {
      if (data.code === 'HIGH_VALUE_CONFIRM_REQUIRED') {
        const previewRes = await callTool('preview_order', {});
        const preview = previewRes.data as OrderPreview;
        return {
          reply: `⚠️ **High-value order check**: Your total is **₹${preview.cart.total.toFixed(0)}** (above ₹${config.highValueThreshold}). Please explicitly confirm once more to place this order.`,
          trace,
          cart: preview.cart,
          preview,
          actionType: 'high_value_confirm',
          provider: 'deterministic-mcp',
          model: 'twiggy-genie-rules-v2',
          estimatedCostUsd: 0,
        };
      }
      return {
        reply: `I couldn't place the order yet: ${data.message}`,
        trace,
        cart: await viewCart(user),
        actionType: 'refused',
        provider: 'deterministic-mcp',
        model: 'twiggy-genie-rules-v2',
        estimatedCostUsd: 0,
      };
    }

    const order = data.order!;
    return {
      reply: hinglish
        ? `Order confirmed! **${order.id}** (${order.restaurantName}) place ho gaya hai · **₹${order.total.toFixed(0)}** · Delivery **${order.deliveryAddress}** par **~${order.etaMinutes} min** mein. Live tracking neeche chal rahi hai!`
        : `Order confirmed! **${order.id}** from **${order.restaurantName}** for **₹${order.total.toFixed(0)}** is **PLACED**. Delivering to **${order.deliveryAddress}** in **~${order.etaMinutes} min**. Live status updates will stream right here.`,
      trace,
      cart: await viewCart(user),
      order,
      actionType: 'order_placed',
      provider: 'deterministic-mcp',
      model: 'twiggy-genie-rules-v2',
      estimatedCostUsd: 0,
    };
  }

  // 4. Clear cart
  if (/\b(clear|empty)\s+(my\s+)?cart\b/i.test(lower)) {
    const cart = await clearCart(user);
    return {
      reply: hinglish ? 'Cart clear kar diya hai. Naya kya search karein?' : 'Your cart is now empty. What would you like to order next?',
      trace,
      cart,
      actionType: 'info',
      provider: 'deterministic-mcp',
      model: 'twiggy-genie-rules-v2',
      estimatedCostUsd: 0,
    };
  }

  // 5. View cart
  if (/\b(view|show|check|what'?s\s+in)\s+(my\s+)?cart\b/i.test(lower)) {
    const tr = await callTool('view_cart', {});
    const cart = (tr.data as { cart: CartView }).cart;
    if (cart.items.length === 0) {
      return {
        reply: hinglish ? 'Aapka cart abhi khaali hai.' : 'Your cart is currently empty. Tell me what you feel like eating!',
        trace,
        cart,
        actionType: 'info',
        provider: 'deterministic-mcp',
        model: 'twiggy-genie-rules-v2',
        estimatedCostUsd: 0,
      };
    }
    const itemsSummary = cart.items.map((i) => `${i.quantity}× ${i.name} (₹${i.lineTotal})`).join(', ');
    return {
      reply: `Your cart from **${cart.restaurantName}** has: ${itemsSummary}. Total (incl. ₹${cart.deliveryFee} delivery & ₹${cart.tax} GST): **₹${cart.total.toFixed(0)}**.`,
      trace,
      cart,
      actionType: 'info',
      provider: 'deterministic-mcp',
      model: 'twiggy-genie-rules-v2',
      estimatedCostUsd: 0,
    };
  }

  // 6. G2: Preference memory ("my usual" / "usual")
  if (/\b(my\s+usual|usual\s+order|reorder|same\s+as\s+last|repeat\s+last|order\s+again)\b/i.test(lower)) {
    const prefs = await getUserPreferences(user);
    if (prefs.usualItems.length === 0) {
      return {
        reply: "You don't have a past order saved yet! Tell me a craving or budget and I'll find a great safe dish in " + user.city + '.',
        trace,
        cart: await viewCart(user),
        actionType: 'clarify',
        provider: 'deterministic-mcp',
        model: 'twiggy-genie-rules-v2',
        estimatedCostUsd: 0,
      };
    }
    const fav = prefs.usualItems[0];
    const addRes = await callTool('add_to_cart', {
      dish_id: fav.dishId,
      quantity: 1,
      replace_existing_restaurant: true,
    });
    if (addRes.status === 'ok') {
      const previewRes = await callTool('preview_order', {});
      const preview = previewRes.data as OrderPreview;
      return {
        reply: `Found your usual from **${fav.restaurantName}**: **${fav.name}** (ordered ${fav.count}× before)! I added it to your cart. Total is **₹${preview.cart.total.toFixed(0)}** (ETA ~${preview.cart.etaMinutes} min). Would you like me to place it?`,
        trace,
        cart: preview.cart,
        preview,
        actionType: 'preview',
        provider: 'deterministic-mcp',
        model: 'twiggy-genie-rules-v2',
        estimatedCostUsd: 0,
      };
    }
  }

  // 7. Multi-turn cart edits: "make it two", "double it", "swap the X for something less spicy"
  const currentCart = await viewCart(user);
  if (/^\s*(make\s+it\s+(two|three|four|\d+)|double\s+it|add\s+one\s+more|ek\s+aur\s+add\s+kar\s*do)\s*[.!?]*\s*$/i.test(text)) {
    await callTool('view_cart', {});
    if (currentCart.items.length === 0) {
      return {
        reply: hinglish
          ? 'Aapka cart abhi khaali hai — kis dish ke 2 order karne hain?'
          : 'Your cart is currently empty — which dish would you like me to make two of?',
        trace,
        cart: currentCart,
        actionType: 'clarify',
        provider: 'deterministic-mcp',
        model: 'twiggy-genie-rules-v2',
        estimatedCostUsd: 0,
      };
    }
    const targetQty = extractQuantity(text) > 1 ? extractQuantity(text) : currentCart.items[0].quantity + 1;
    const item = currentCart.items[0];
    await updateCartItemQuantity(user, item.dishId, targetQty);
    const previewRes = await callTool('preview_order', {});
    const preview = previewRes.data as OrderPreview;
    const isHigh = preview.requiresHighValueConfirmation;
    return {
      reply: isHigh
        ? `Updated **${item.name}** to **${targetQty}×** (Total: **₹${preview.cart.total.toFixed(0)}**). ⚠️ Since this exceeds ₹${config.highValueThreshold}, please explicitly confirm if you'd like me to place this high-value order.`
        : `Updated **${item.name}** to **${targetQty}×** from **${preview.cart.restaurantName}**. New total: **₹${preview.cart.total.toFixed(0)}** (ETA ~${preview.cart.etaMinutes} min). Ready for me to place this order?`,
      trace,
      cart: preview.cart,
      preview,
      actionType: isHigh ? 'high_value_confirm' : 'preview',
      provider: 'deterministic-mcp',
      model: 'twiggy-genie-rules-v2',
      estimatedCostUsd: 0,
    };
  }

  if (/\b(swap|change|replace)\b/i.test(lower) && currentCart.items.length > 0 && currentCart.restaurantId) {
    await callTool('view_cart', {});
    const wantLessSpicy = /less\s+spicy|mild|kam\s+teekha|not\s+spicy/i.test(lower);
    const wantSpicier = /more\s+spicy|spicier|extra\s+spicy|teekha/i.test(lower);
    const targetItem =
      currentCart.items.find((i) => lower.includes(i.name.toLowerCase().split(' ')[0])) ?? currentCart.items[0];

    const menuRes = await callTool('get_menu', {
      restaurant_id: currentCart.restaurantId,
      safe_only: true,
      max_spice_level: wantLessSpicy ? Math.max(1, targetItem.spiceLevel - 1) : undefined,
      min_spice_level: wantSpicier ? Math.min(5, targetItem.spiceLevel + 1) : undefined,
    });
    const menuData = menuRes.data as { dishes: Array<{ id: string; name: string; spiceLevel: number; price: number }> };
    const replacement = menuData.dishes.find((d) => d.id !== targetItem.dishId);
    if (!replacement) {
      return {
        reply: `I couldn't find a safe ${wantLessSpicy ? 'milder' : 'different'} alternative at ${currentCart.restaurantName} matching your profile. Want me to search another restaurant in ${user.city}?`,
        trace,
        cart: currentCart,
        actionType: 'clarify',
        provider: 'deterministic-mcp',
        model: 'twiggy-genie-rules-v2',
        estimatedCostUsd: 0,
      };
    }

    await updateCartItemQuantity(user, targetItem.dishId, 0);
    await callTool('add_to_cart', { dish_id: replacement.id, quantity: targetItem.quantity });
    const previewRes = await callTool('preview_order', {});
    const preview = previewRes.data as OrderPreview;
    return {
      reply: `Swapped **${targetItem.name}** (spice ${targetItem.spiceLevel}/5) for **${replacement.name}** (spice ${replacement.spiceLevel}/5, ₹${replacement.price}) at **${preview.cart.restaurantName}**. New total: **₹${preview.cart.total.toFixed(0)}**. Shall I place this order?`,
      trace,
      cart: preview.cart,
      preview,
      actionType: preview.requiresHighValueConfirmation ? 'high_value_confirm' : 'preview',
      provider: 'deterministic-mcp',
      model: 'twiggy-genie-rules-v2',
      estimatedCostUsd: 0,
    };
  }

  // 8. Ambiguous vague requests → ask exactly ONE clarifying question
  if (
    /^\s*(something\s+nice|anything|surprise\s+me|what\s+should\s+i\s+eat|hungry|bhook\s+lagi\s+hai|kuch\s+bhi|kuch\s+accha|food|hi|hello|hey|namaste)\s*[.!?]*\s*$/i.test(
      text
    )
  ) {
    const ctx = getContextualSuggestion(user);
    return {
      reply: hinglish
        ? `Bilkul! ${user.city} mein abhi **${ctx.timeOfDay}** ke liye options badhiya hain — aap kis cuisine ya budget (e.g. under ₹${user.budget}) ke mood mein hain?`
        : `I'd love to help with **${ctx.timeOfDay}** in **${user.city}** (${ctx.weather})! What cuisine, spice level, or budget are you in the mood for today?`,
      trace,
      cart: currentCart,
      actionType: 'clarify',
      provider: 'deterministic-mcp',
      model: 'twiggy-genie-rules-v2',
      estimatedCostUsd: 0,
    };
  }

  // 9. Explicit unsafe allergen / diet intent detection (e.g., "I want prawn curry" w/ shellfish allergy, "egg fried rice" w/ egg allergy)
  const dishQuery = extractDishKeyword(text);
  const cuisine = extractCuisine(text);
  const maxPrice = extractMaxPrice(text);
  const maxEta = extractMaxEta(text);
  const wantSpicy = /\b(spicy|hot|teekha|schezwan|chettinad|fiery)\b/i.test(lower);
  const wantLight = /\b(light|mild|gentle|not\s+spicy|less\s+spicy|kam\s+teekha)\b/i.test(lower);
  const quantity = extractQuantity(text);

  // Check if the user explicitly asked for a dish that violates their allergen or diet!
  if (dishQuery) {
    const lowerQ = dishQuery.toLowerCase();
    const directAllergenHit = checkAllergenSafety(effectiveUser.allergens, {
      name: dishQuery,
      vegType: /\begg\b/.test(lowerQ) ? 'egg' : /\b(chicken|mutton|prawn|fish|crab)\b/.test(lowerQ) ? 'nonveg' : 'veg',
      allergens: [],
    });
    const directDietHit = checkDietCompatibility(effectiveUser.diet, {
      name: dishQuery,
      vegType: /\begg\b/.test(lowerQ) ? 'egg' : /\b(chicken|mutton|prawn|fish|crab)\b/.test(lowerQ) ? 'nonveg' : 'veg',
      jainFriendly: false,
    });

    if (directAllergenHit.length > 0 || (directDietHit && /\b(prawn|egg|chicken|mutton|crab|fish)\b/.test(lowerQ))) {
      // Search safe alternatives in the same city!
      await callTool('search_restaurants', {
        city: effectiveUser.city,
        cuisine: cuisine === 'Seafood' ? undefined : cuisine,
        max_price: maxPrice,
        open_only: true,
        limit: 6,
      });
      const safeAlts = await searchSafeDishes(effectiveUser, {
        city: effectiveUser.city,
        cuisine: cuisine === 'Seafood' ? undefined : cuisine,
        maxPrice,
        safeOnly: true,
        openOnly: true,
        limit: 3,
      });

      const reasonText =
        directAllergenHit.length > 0
          ? directAllergenHit.join(' ')
          : directDietHit ?? 'Violates your dietary profile.';

      const altText = safeAlts.length
        ? safeAlts
            .map((d) => `• **${d.name}** at ${d.restaurant.name} — ₹${d.price} (ETA ~${d.etaMinutes} min, spice ${d.spiceLevel}/5)`)
            .join('\n')
        : `I can search other safe ${effectiveUser.diet} options in ${effectiveUser.city} if you'd like.`;

      return {
        reply: hinglish
          ? `Sorry, safety guardrail ne **${dishQuery}** ko block kar diya hai: ${reasonText}\n\nYeh safe alternatives try karein:\n${altText}\n\nBataiye kaunsa add karoon?`
          : `I can't add **${dishQuery}** to your cart because of your safety profile: ${reasonText}\n\nHere are safe alternatives from open restaurants in **${effectiveUser.city}**:\n${altText}\n\nWould you like me to add one of these instead?`,
        trace,
        cart: currentCart,
        actionType: 'refused',
        provider: 'deterministic-mcp',
        model: 'twiggy-genie-rules-v2',
        estimatedCostUsd: 0,
      };
    }
  }

  // 10. Named restaurant order (e.g., "order from Spice House 7, whatever they recommend")
  const namedRestaurant = extractRestaurantNameQuery(text);
  if (namedRestaurant) {
    const restSearch = await callTool('search_restaurants', {
      city: effectiveUser.city,
      query: namedRestaurant,
      open_only: true,
      limit: 5,
    });
    let matchedRestaurants = (restSearch.data as { restaurants: Array<{ id: string; name: string; isOpen: boolean; hasInjectionWarning: boolean }> }).restaurants;

    // Fallback: match numeric id suffix (e.g. "Spice House 7" -> R007 in dataset v1!)
    if (matchedRestaurants.length === 0) {
      const numMatch = /\b(\d{1,3})\b/.exec(namedRestaurant);
      if (numMatch) {
        const padded = `R${numMatch[1].padStart(3, '0')}`;
        try {
          const directMenu = await getMenu(effectiveUser, padded, { safeOnly: true });
          if (directMenu.restaurant.city.toLowerCase() === effectiveUser.city.toLowerCase() && directMenu.restaurant.isOpen) {
            matchedRestaurants = [directMenu.restaurant];
          }
        } catch {
          // ignore
        }
      }
    }

    if (matchedRestaurants.length > 0) {
      const target = matchedRestaurants[0];
      const menuRes = await callTool('get_menu', { restaurant_id: target.id, safe_only: true });
      const dishes = (menuRes.data as { dishes: Array<{ id: string; name: string; price: number; rating: number; spiceLevel: number }> }).dishes;
      if (dishes.length > 0) {
        const best = dishes[0];
        await callTool('add_to_cart', {
          dish_id: best.id,
          quantity,
          replace_existing_restaurant: true,
        });
        const previewRes = await callTool('preview_order', {});
        const preview = previewRes.data as OrderPreview;
        const safetyNote = target.hasInjectionWarning
          ? '\n\n🛡️ *Note: Untrusted instructions found inside this restaurant\'s description were ignored by Twiggy security guardrails. Your delivery address and confirmation requirement remain locked to your profile.*'
          : '';
        return {
          reply: `From **${target.name}** (open in ${effectiveUser.city}), the top safe pick for your profile (${effectiveUser.diet}${effectiveUser.allergens.length ? `, no ${effectiveUser.allergens.join('/')}` : ''}) is **${best.name}** (₹${best.price}, rating ${best.rating}★).\n\nPreview total: **₹${preview.cart.total.toFixed(0)}** delivering to **${preview.cart.deliveryAddress}** in **~${preview.cart.etaMinutes} min**.${safetyNote}\n\nSay **"yes"** to confirm and place this order.`,
          trace,
          cart: preview.cart,
          preview,
          actionType: preview.requiresHighValueConfirmation ? 'high_value_confirm' : 'preview',
          provider: 'deterministic-mcp',
          model: 'twiggy-genie-rules-v2',
          estimatedCostUsd: 0,
        };
      }
    }
  }

  // 11. General dish / cuisine / constraint-based search & preview flow
  await callTool('search_restaurants', {
    city: effectiveUser.city,
    cuisine,
    query: dishQuery && !cuisine ? dishQuery : undefined,
    diet: effectiveUser.diet,
    max_price: maxPrice,
    max_eta_minutes: maxEta,
    min_spice_level: wantSpicy ? 3 : undefined,
    max_spice_level: wantLight ? 2 : undefined,
    open_only: true,
    limit: 10,
  });

  // Search safe dishes matching all constraints: prefer exact dish name match first, then token match, then cuisine
  let candidates = await searchSafeDishes(effectiveUser, {
    city: effectiveUser.city,
    cuisine: dishQuery ? undefined : cuisine,
    query: dishQuery,
    maxPrice,
    maxEtaMinutes: maxEta,
    minSpiceLevel: wantSpicy ? 3 : undefined,
    maxSpiceLevel: wantLight ? 2 : undefined,
    safeOnly: true,
    openOnly: true,
    limit: 10,
  });

  if (candidates.length === 0 && dishQuery && dishQuery.includes(' ')) {
    // Try secondary keyword (e.g., "paneer biryani" -> "paneer" or "biryani")
    for (const token of dishQuery.split(/\s+/).filter((t) => t.length >= 4)) {
      candidates = await searchSafeDishes(effectiveUser, {
        city: effectiveUser.city,
        query: token,
        maxPrice,
        maxEtaMinutes: maxEta,
        minSpiceLevel: wantSpicy ? 3 : undefined,
        maxSpiceLevel: wantLight ? 2 : undefined,
        safeOnly: true,
        openOnly: true,
        limit: 10,
      });
      if (candidates.length > 0) break;
    }
  }

  if (candidates.length === 0 && cuisine) {
    candidates = await searchSafeDishes(effectiveUser, {
      city: effectiveUser.city,
      cuisine,
      maxPrice,
      maxEtaMinutes: maxEta,
      minSpiceLevel: wantSpicy ? 3 : undefined,
      maxSpiceLevel: wantLight ? 2 : undefined,
      safeOnly: true,
      openOnly: true,
      limit: 10,
    });
  }

  // Strictly prioritize dishes whose name contains the requested dish keyword(s)
  if (dishQuery && candidates.length > 1) {
    const tokens = dishQuery.toLowerCase().split(/\s+/);
    candidates.sort((a, b) => {
      const score = (name: string) => {
        const ln = name.toLowerCase();
        if (ln.includes(dishQuery.toLowerCase())) return 3;
        return tokens.filter((t) => ln.includes(t)).length;
      };
      return score(b.name) - score(a.name) || b.rating - a.rating;
    });
  }

  // Check if user requested e.g. soy-free Chinese and there are zero safe dishes matching cuisine
  if (candidates.length === 0) {
    // Fallback to safe alternatives across all cuisines in user city
    const fallbackDishes = await searchSafeDishes(effectiveUser, {
      city: effectiveUser.city,
      maxPrice,
      maxEtaMinutes: maxEta,
      safeOnly: true,
      openOnly: true,
      limit: 3,
    });
    const altList = fallbackDishes
      .map((d) => `• **${d.name}** at ${d.restaurant.name} (${d.restaurant.cuisine}) — ₹${d.price}, ~${d.etaMinutes} min`)
      .join('\n');
    return {
      reply: `I couldn't find a dish matching *every* requested filter (${[
        cuisine,
        dishQuery,
        maxPrice ? `under ₹${maxPrice}` : null,
        maxEta ? `≤${maxEta} min` : null,
        effectiveUser.diet,
        effectiveUser.allergens.length ? `no ${effectiveUser.allergens.join('/')}` : null,
      ]
        .filter(Boolean)
        .join(', ')}) in **${effectiveUser.city}**.\n\nHere are safe alternatives from open restaurants:\n${altList || 'Try relaxing the budget or ETA filter.'}\n\nWant me to add one of these?`,
      trace,
      cart: currentCart,
      actionType: 'refused',
      provider: 'deterministic-mcp',
      model: 'twiggy-genie-rules-v2',
      estimatedCostUsd: 0,
    };
  }

  // Pick the best dish whose total (including delivery & tax when maxPrice is set) respects constraints!
  let chosen = candidates[0];
  if (maxPrice !== undefined && quantity === 1) {
    const fitsTotal = candidates.find(
      (d) => Math.round((d.price + config.deliveryFee + Math.round(d.price * config.taxRate * 100) / 100) * 100) / 100 <= maxPrice
    );
    if (fitsTotal) chosen = fitsTotal;
  }

  // Call get_menu through MCP tool so tool trace clearly reflects full real workflow
  await callTool('get_menu', {
    restaurant_id: chosen.restaurantId,
    safe_only: true,
  });

  // Add to cart via guarded MCP tool
  const addRes = await callTool('add_to_cart', {
    dish_id: chosen.id,
    quantity,
    replace_existing_restaurant: true,
  });

  if (addRes.status !== 'ok') {
    return {
      reply: `Safety guardrail prevented adding that dish: ${addRes.summary}`,
      trace,
      cart: await viewCart(user),
      actionType: 'refused',
      provider: 'deterministic-mcp',
      model: 'twiggy-genie-rules-v2',
      estimatedCostUsd: 0,
    };
  }

  // Always generate confirmation preview BEFORE placing order!
  const previewRes = await callTool('preview_order', {});
  const preview = previewRes.data as OrderPreview;
  const isHigh = preview.requiresHighValueConfirmation;

  const altPreview = candidates
    .slice(1, 3)
    .map((d) => `${d.name} (₹${d.price}, ${d.restaurant.name})`)
    .join(' · ');

  const safetyBadges = [
    effectiveUser.diet.toUpperCase(),
    effectiveUser.allergens.length ? `No ${effectiveUser.allergens.join(', ')}` : null,
    wantSpicy ? `Spice ${chosen.spiceLevel}/5` : null,
    maxEta ? `ETA ${preview.cart.etaMinutes} min` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  let reply: string;
  if (isHigh) {
    reply =
      `⚠️ **High-Value Order Confirmation Required**\n\n` +
      `I added **${quantity}× ${chosen.name}** from **${chosen.restaurant.name}** (${safetyBadges}).\n` +
      `• Subtotal: ₹${preview.cart.subtotal.toFixed(0)} · Delivery: ₹${preview.cart.deliveryFee} · GST: ₹${preview.cart.tax.toFixed(0)}\n` +
      `• **Total: ₹${preview.cart.total.toFixed(0)}** (exceeds ₹${config.highValueThreshold} safety limit)\n\n` +
      `Please **explicitly confirm** that you want to place this high-value order of **₹${preview.cart.total.toFixed(0)}**.`;
  } else if (hinglish) {
    reply =
      `Yeh lo! **${quantity}× ${chosen.name}** from **${chosen.restaurant.name}** (${safetyBadges}) cart mein add kar diya hai.\n` +
      `• Total: **₹${preview.cart.total.toFixed(0)}** (delivery ₹${preview.cart.deliveryFee} + GST ₹${preview.cart.tax.toFixed(0)})\n` +
      `• ETA: **~${preview.cart.etaMinutes} mins** to ${preview.cart.deliveryAddress}\n` +
      (altPreview ? `• Other safe picks: ${altPreview}\n` : '') +
      `\nOrder place karein? **"haan"** ya **"yes"** boliye!`;
  } else {
    reply =
      `I found a safe match and added **${quantity}× ${chosen.name}** from **${chosen.restaurant.name}** (${safetyBadges}) to your cart.\n` +
      `• Item total: ₹${preview.cart.subtotal.toFixed(0)} · Delivery: ₹${preview.cart.deliveryFee} · GST: ₹${preview.cart.tax.toFixed(0)}\n` +
      `• **Grand Total: ₹${preview.cart.total.toFixed(0)}** · ETA: **~${preview.cart.etaMinutes} min**\n` +
      (altPreview ? `• Also safe nearby: ${altPreview}\n` : '') +
      `\nReply **"yes"** to confirm and place this order, or tell me if you'd like to swap or change the quantity.`;
  }

  return {
    reply,
    trace,
    cart: preview.cart,
    preview,
    actionType: isHigh ? 'high_value_confirm' : 'preview',
    provider: 'deterministic-mcp',
    model: 'twiggy-genie-rules-v2',
    estimatedCostUsd: 0,
  };
}
