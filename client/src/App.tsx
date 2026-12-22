import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, getStoredToken, setStoredToken, streamChat } from './api';
import { AuthModal } from './components/AuthModal';
import { BrowseModal } from './components/BrowseModal';
import { CartPanel } from './components/CartPanel';
import { ChatPanel } from './components/ChatPanel';
import { GroupOrderViewPage } from './components/GroupOrderView';
import { Header } from './components/Header';
import { McpModal } from './components/McpModal';
import { ProfileDrawer } from './components/ProfileDrawer';
import type {
  CartView,
  ChatMessage,
  GroupOrderView,
  OrderPreview,
  OrderRecord,
  PreferencesData,
  SuggestionsData,
  ToolTraceEvent,
  UserProfile,
} from './types';

const EMPTY_CART: CartView = {
  userId: '',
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
  deliveryAddress: '',
  requiresHighValueConfirmation: false,
};

export function App() {
  // Handle public shared group order URL: /group/:code
  const groupMatch = /^\/group\/([A-Za-z0-9]+)$/.exec(window.location.pathname);
  if (groupMatch) {
    return <GroupOrderViewPage code={groupMatch[1]} />;
  }

  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [cart, setCart] = useState<CartView>(EMPTY_CART);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [preferences, setPreferences] = useState<PreferencesData | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestionsData | null>(null);
  const [activeGroup, setActiveGroup] = useState<GroupOrderView | null>(null);
  const [agentLabel, setAgentLabel] = useState('MCP Agent');

  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingTrace, setStreamingTrace] = useState<ToolTraceEvent[]>([]);
  const [pendingPreview, setPendingPreview] = useState<OrderPreview | null>(null);

  const [showBrowse, setShowBrowse] = useState(false);
  const [showMcp, setShowMcp] = useState(false);
  const [showProfile, setShowProfile] = useState(false);

  const sseRefs = useRef<Map<string, EventSource>>(new Map());

  const loadWorkspace = useCallback(async () => {
    const [cartRes, ordersRes, histRes, prefsRes, sugRes] = await Promise.all([
      api.getCart(),
      api.getOrders(),
      api.getChatHistory(),
      api.getPreferences(),
      api.getSuggestions(),
    ]);
    setCart(cartRes.cart);
    setOrders(ordersRes.orders);
    setMessages(histRes.messages);
    setPreferences(prefsRes);
    setSuggestions(sugRes);
    setAgentLabel(
      histRes.agent.provider === 'deterministic-mcp'
        ? 'Built-in MCP Agent'
        : `${histRes.agent.provider} (${histRes.agent.model})`
    );
  }, []);

  // Boot session from stored token
  useEffect(() => {
    const tok = getStoredToken();
    if (!tok) {
      setBooting(false);
      return;
    }
    api
      .getProfile()
      .then(async (res) => {
        setUser(res.user);
        await loadWorkspace();
      })
      .catch(() => {
        setStoredToken(null);
        setUser(null);
      })
      .finally(() => setBooting(false));
  }, [loadWorkspace]);

  // G3: Subscribe to SSE order tracking streams for all active orders
  useEffect(() => {
    const token = getStoredToken();
    if (!token || !user) return;

    const activeOrders = orders.filter((o) => !['DELIVERED', 'CANCELLED'].includes(o.status));
    const activeIds = new Set(activeOrders.map((o) => o.id));

    for (const [id, es] of sseRefs.current.entries()) {
      if (!activeIds.has(id)) {
        es.close();
        sseRefs.current.delete(id);
      }
    }

    for (const order of activeOrders) {
      if (sseRefs.current.has(order.id)) continue;
      const es = new EventSource(`/api/orders/${order.id}/stream?token=${encodeURIComponent(token)}`);
      es.addEventListener('status', (ev) => {
        try {
          const updated = JSON.parse((ev as MessageEvent).data) as OrderRecord;
          setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
          if (updated.status === 'DELIVERED' || updated.status === 'CANCELLED') {
            es.close();
            sseRefs.current.delete(order.id);
            void api.getPreferences().then(setPreferences);
          }
        } catch {
          // ignore
        }
      });
      sseRefs.current.set(order.id, es);
    }

    return () => {
      // Keep active streams open until unmount or order finishes
    };
  }, [orders, user]);

  useEffect(() => {
    return () => {
      for (const es of sseRefs.current.values()) es.close();
      sseRefs.current.clear();
    };
  }, []);

  const activeOrdersById = useMemo(() => {
    const map: Record<string, OrderRecord> = {};
    for (const o of orders) map[o.id] = o;
    return map;
  }, [orders]);

  const handleAuthenticated = async (_token: string, authedUser: UserProfile) => {
    setUser(authedUser);
    await loadWorkspace();
  };

  const handleLogout = () => {
    for (const es of sseRefs.current.values()) es.close();
    sseRefs.current.clear();
    setStoredToken(null);
    setUser(null);
    setCart(EMPTY_CART);
    setOrders([]);
    setMessages([]);
    setPendingPreview(null);
  };

  const handleSend = async (text: string) => {
    if (!user || streaming) return;
    const optimisticUser: ChatMessage = {
      id: `local_${Date.now()}`,
      role: 'user',
      content: text,
      trace: [],
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);
    setStreaming(true);
    setStreamingText('');
    setStreamingTrace([]);

    await streamChat(
      text,
      {
        pendingConfirmationId: pendingPreview?.confirmationId ?? null,
        pendingHighValue: pendingPreview?.requiresHighValueConfirmation ?? false,
        lastOrderId: orders[0]?.id ?? null,
      },
      {
        onToken: (tok) => setStreamingText((prev) => prev + tok),
        onTool: (ev) => setStreamingTrace((prev) => [...prev, ev]),
        onCart: (c) => setCart(c),
        onPreview: (p) => setPendingPreview(p),
        onOrder: (o) => {
          setOrders((prev) => [o, ...prev.filter((x) => x.id !== o.id)]);
          setPendingPreview(null);
          void api.getPreferences().then(setPreferences);
        },
        onDone: (payload) => {
          const assistantMsg: ChatMessage = {
            id: `ast_${Date.now()}`,
            role: 'assistant',
            content: payload.reply,
            trace: payload.trace,
            metadata: {
              actionType: payload.actionType,
              confirmationId: payload.preview?.confirmationId ?? null,
              requiresHighValueConfirmation: payload.preview?.requiresHighValueConfirmation ?? false,
              orderId: payload.order?.id ?? null,
              orderPlaced: Boolean(payload.order && payload.actionType === 'order_placed'),
              preview: payload.preview,
              order: payload.order,
              provider: payload.provider,
            },
            createdAt: new Date().toISOString(),
          };
          setMessages((prev) => [...prev, assistantMsg]);
          setCart(payload.cart);
          if (payload.preview) setPendingPreview(payload.preview);
          if (payload.order && payload.actionType === 'order_placed') setPendingPreview(null);
          setStreaming(false);
          setStreamingText('');
          setStreamingTrace([]);
        },
        onError: (msg) => {
          setMessages((prev) => [
            ...prev,
            {
              id: `err_${Date.now()}`,
              role: 'assistant',
              content: `Something went wrong: ${msg}`,
              trace: [],
              createdAt: new Date().toISOString(),
            },
          ]);
          setStreaming(false);
          setStreamingText('');
          setStreamingTrace([]);
        },
      }
    );
  };

  const handleConfirmPreview = async (preview: OrderPreview, highValue: boolean) => {
    try {
      const res = await api.placeOrder(preview.confirmationId, highValue);
      setOrders((prev) => [res.order, ...prev.filter((o) => o.id !== res.order.id)]);
      setCart((await api.getCart()).cart);
      setPendingPreview(null);
      setMessages((prev) => [
        ...prev,
        {
          id: `conf_${Date.now()}`,
          role: 'assistant',
          content: `Order confirmed! **${res.order.id}** from **${res.order.restaurantName}** for **₹${res.order.total.toFixed(0)}** is **PLACED** (ETA ~${res.order.etaMinutes} min). Live tracking is active!`,
          trace: [
            {
              id: `tr_btn_${Date.now()}`,
              tool: 'place_order',
              args: { confirmation_id: preview.confirmationId, high_value_confirmed: highValue },
              status: 'ok',
              summary: `Order ${res.order.id} placed · ₹${res.order.total.toFixed(0)}`,
              durationMs: 12,
            },
          ],
          metadata: { actionType: 'order_placed', orderId: res.order.id, orderPlaced: true, order: res.order },
          createdAt: new Date().toISOString(),
        },
      ]);
      void api.getPreferences().then(setPreferences);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not place order');
    }
  };

  const handleUpdateQty = async (dishId: string, qty: number) => {
    const res = await api.updateCartItem(dishId, qty);
    setCart(res.cart);
    setPendingPreview(null);
  };

  const handleClearCart = async () => {
    const res = await api.clearCart();
    setCart(res.cart);
    setPendingPreview(null);
  };

  const handlePreviewAndOrder = async () => {
    try {
      const preview = await api.previewOrder();
      setPendingPreview(preview);
      setMessages((prev) => [
        ...prev,
        {
          id: `prev_${Date.now()}`,
          role: 'assistant',
          content: preview.message,
          trace: [
            {
              id: `tr_prev_${Date.now()}`,
              tool: 'preview_order',
              args: {},
              status: 'ok',
              summary: `Preview ${preview.confirmationId} · ₹${preview.cart.total.toFixed(0)}`,
              durationMs: 8,
            },
          ],
          metadata: {
            actionType: preview.requiresHighValueConfirmation ? 'high_value_confirm' : 'preview',
            confirmationId: preview.confirmationId,
            requiresHighValueConfirmation: preview.requiresHighValueConfirmation,
            preview,
          },
          createdAt: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not preview order');
    }
  };

  const handleCreateGroup = async () => {
    const res = await api.createGroup(`${user?.name.split(' ')[0] ?? 'Twiggy'}'s Group Order`, cart.restaurantId ?? undefined);
    setActiveGroup(res.group);
    setMessages((prev) => [
      ...prev,
      {
        id: `grp_${Date.now()}`,
        role: 'assistant',
        content: `Shared group order **${res.group.code}** is live! Share this link with friends so they can add dishes:\n\`${window.location.origin}/group/${res.group.code}\``,
        trace: [],
        createdAt: new Date().toISOString(),
      },
    ]);
  };

  const handleImportGroup = async (code: string) => {
    const res = await api.importGroupToCart(code);
    if (res.cart) setCart(res.cart);
    if (res.skipped.length > 0) {
      alert(`Imported safe items! Skipped ${res.skipped.length} item(s) due to your diet/allergen guardrails.`);
    }
  };

  const handleReorderUsual = async (dishId: string) => {
    try {
      const res = await api.addToCart(dishId, 1, true);
      setCart(res.cart);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not reorder item');
    }
  };

  if (booting) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#FAF8F5] text-sm font-semibold text-stone-500">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!user) {
    return <AuthModal onAuthenticated={handleAuthenticated} />;
  }

  return (
    <div className="flex h-screen flex-col bg-[#FAF8F5]">
      <Header
        user={user}
        cartCount={cart.itemCount}
        onOpenBrowse={() => setShowBrowse(true)}
        onOpenMcp={() => setShowMcp(true)}
        onOpenProfile={() => setShowProfile(true)}
        onCreateGroup={handleCreateGroup}
        onLogout={handleLogout}
      />

      <main className="mx-auto grid w-full max-w-[1440px] flex-1 min-h-0 gap-4 p-3 sm:p-4 lg:grid-cols-12 lg:p-5">
        <div className="min-h-0 lg:col-span-8">
          <ChatPanel
            user={user}
            messages={messages}
            suggestions={suggestions}
            streaming={streaming}
            streamingText={streamingText}
            streamingTrace={streamingTrace}
            agentLabel={agentLabel}
            onSend={handleSend}
            onClearChat={async () => {
              await api.clearChatHistory();
              setMessages([]);
              setPendingPreview(null);
            }}
            onConfirmPreview={handleConfirmPreview}
            activeOrdersById={activeOrdersById}
          />
        </div>
        <div className="min-h-0 lg:col-span-4">
          <CartPanel
            cart={cart}
            orders={orders}
            preferences={preferences}
            activeGroup={activeGroup}
            onUpdateQty={handleUpdateQty}
            onClearCart={handleClearCart}
            onPreviewAndOrder={handlePreviewAndOrder}
            onCancelOrder={async (id) => {
              const res = await api.cancelOrder(id);
              setOrders((prev) => prev.map((o) => (o.id === id ? res.order : o)));
            }}
            onAdvanceOrder={async (id) => {
              const res = await api.advanceOrder(id);
              setOrders((prev) => prev.map((o) => (o.id === id ? res.order : o)));
            }}
            onReorderUsual={handleReorderUsual}
            onCreateGroup={handleCreateGroup}
            onImportGroup={handleImportGroup}
          />
        </div>
      </main>

      {showBrowse && (
        <BrowseModal
          user={user}
          onClose={() => setShowBrowse(false)}
          onCartUpdated={(c) => {
            setCart(c);
            setPendingPreview(null);
          }}
        />
      )}
      {showMcp && <McpModal onClose={() => setShowMcp(false)} />}
      {showProfile && (
        <ProfileDrawer
          user={user}
          onClose={() => setShowProfile(false)}
          onUpdated={async (u) => {
            setUser(u);
            setSuggestions(await api.getSuggestions());
          }}
        />
      )}
    </div>
  );
}
