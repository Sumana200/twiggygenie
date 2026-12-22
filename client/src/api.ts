import type {
  CartView,
  ChatMessage,
  Diet,
  Dish,
  GroupOrderView,
  OrderPreview,
  OrderRecord,
  PreferencesData,
  Restaurant,
  SuggestionsData,
  ToolTraceEvent,
  UserProfile,
} from './types';

const TOKEN_KEY = 'twiggy_genie_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) ?? {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((data as { message?: string }).message ?? `Request failed (${res.status})`) as Error & {
      code?: string;
      status?: number;
    };
    err.code = (data as { error?: string }).error;
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export const api = {
  getDemoUsers: () =>
    apiFetch<{ users: Array<Pick<UserProfile, 'id' | 'email' | 'name' | 'city' | 'diet' | 'allergens' | 'budget'>> }>(
      '/api/auth/demo-users'
    ),
  login: (email: string, password: string) =>
    apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  signup: (payload: {
    email: string;
    password: string;
    name: string;
    city: string;
    address?: string;
    diet: Diet;
    allergens: string[];
    budget: number;
  }) =>
    apiFetch<{ token: string; user: UserProfile }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getProfile: () => apiFetch<{ user: UserProfile; token: string }>('/api/profile'),
  updateProfile: (patch: Partial<Pick<UserProfile, 'name' | 'city' | 'address' | 'diet' | 'allergens' | 'budget'>>) =>
    apiFetch<{ user: UserProfile }>('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  getRestaurants: (params: Record<string, string | number | boolean | undefined> = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    }
    return apiFetch<{ count: number; restaurants: Restaurant[] }>(`/api/restaurants?${qs.toString()}`);
  },
  getMenu: (restaurantId: string, safeOnly = false) =>
    apiFetch<{ restaurant: Restaurant; dishes: Dish[]; filteredOutCount: number }>(
      `/api/restaurants/${restaurantId}/menu?safeOnly=${safeOnly}`
    ),
  getCart: () => apiFetch<{ cart: CartView }>('/api/cart'),
  addToCart: (dishId: string, quantity = 1, replaceExistingRestaurant = false) =>
    apiFetch<{ cart: CartView }>('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({ dishId, quantity, replaceExistingRestaurant }),
    }),
  updateCartItem: (dishId: string, quantity: number) =>
    apiFetch<{ cart: CartView }>(`/api/cart/items/${dishId}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    }),
  clearCart: () => apiFetch<{ cart: CartView }>('/api/cart', { method: 'DELETE' }),
  previewOrder: () => apiFetch<OrderPreview>('/api/orders/preview', { method: 'POST' }),
  placeOrder: (confirmationId: string, highValueConfirmed = false) =>
    apiFetch<{ order: OrderRecord }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ confirmationId, highValueConfirmed }),
    }),
  getOrders: () => apiFetch<{ orders: OrderRecord[] }>('/api/orders'),
  cancelOrder: (orderId: string) => apiFetch<{ order: OrderRecord }>(`/api/orders/${orderId}/cancel`, { method: 'POST' }),
  advanceOrder: (orderId: string) => apiFetch<{ order: OrderRecord }>(`/api/orders/${orderId}/advance`, { method: 'POST' }),
  getPreferences: () => apiFetch<PreferencesData>('/api/preferences'),
  getSuggestions: () => apiFetch<SuggestionsData>('/api/suggestions'),
  getChatHistory: () =>
    apiFetch<{ messages: ChatMessage[]; agent: { provider: string; model: string } }>('/api/chat/history'),
  clearChatHistory: () => apiFetch<{ ok: boolean }>('/api/chat/history', { method: 'DELETE' }),
  createGroup: (title?: string, restaurantId?: string) =>
    apiFetch<{ group: GroupOrderView }>('/api/groups', {
      method: 'POST',
      body: JSON.stringify({ title, restaurantId }),
    }),
  getGroup: (code: string) =>
    apiFetch<{
      group: GroupOrderView;
      restaurants: Restaurant[];
      menu: { restaurant: Restaurant; dishes: Dish[] } | null;
    }>(`/api/groups/${code}`),
  addGroupItem: (code: string, participantName: string, dishId: string, quantity = 1) =>
    apiFetch<{ group: GroupOrderView }>(`/api/groups/${code}/items`, {
      method: 'POST',
      body: JSON.stringify({ participantName, dishId, quantity }),
    }),
  importGroupToCart: (code: string) =>
    apiFetch<{ cart: CartView | null; skipped: Array<{ dishName: string; reason: string }> }>(
      `/api/groups/${code}/import-to-cart`,
      { method: 'POST' }
    ),
};

export interface StreamHandlers {
  onToken: (text: string) => void;
  onTool: (ev: ToolTraceEvent) => void;
  onCart: (cart: CartView) => void;
  onPreview: (preview: OrderPreview) => void;
  onOrder: (order: OrderRecord) => void;
  onDone: (payload: {
    reply: string;
    trace: ToolTraceEvent[];
    cart: CartView;
    preview: OrderPreview | null;
    order: OrderRecord | null;
    actionType?: string;
    provider?: string;
  }) => void;
  onError: (message: string) => void;
}

export async function streamChat(
  message: string,
  context: { pendingConfirmationId?: string | null; pendingHighValue?: boolean; lastOrderId?: string | null },
  handlers: StreamHandlers
): Promise<void> {
  const token = getStoredToken();
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ message, stream: true, ...context }),
  });

  if (!res.ok || !res.body) {
    handlers.onError(`Chat failed (${res.status})`);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() ?? '';

    for (const block of blocks) {
      const lines = block.split('\n');
      let event = 'message';
      let dataLine = '';
      for (const line of lines) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
      }
      if (!dataLine) continue;
      try {
        const parsed = JSON.parse(dataLine);
        if (event === 'token') handlers.onToken(parsed.text);
        else if (event === 'tool') handlers.onTool(parsed);
        else if (event === 'cart') handlers.onCart(parsed.cart);
        else if (event === 'preview') handlers.onPreview(parsed.preview);
        else if (event === 'order') handlers.onOrder(parsed.order);
        else if (event === 'done') handlers.onDone(parsed);
        else if (event === 'error') handlers.onError(parsed.message);
      } catch {
        // ignore malformed chunk
      }
    }
  }
}
