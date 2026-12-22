import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  FastForward,
  History,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  Truck,
  Users,
  XCircle,
} from 'lucide-react';
import {
  ORDER_STEPS,
  type CartView,
  type GroupOrderView,
  type OrderRecord,
  type PreferencesData,
} from '../types';

interface CartPanelProps {
  cart: CartView;
  orders: OrderRecord[];
  preferences: PreferencesData | null;
  activeGroup: GroupOrderView | null;
  onUpdateQty: (dishId: string, qty: number) => void;
  onClearCart: () => void;
  onPreviewAndOrder: () => void;
  onCancelOrder: (orderId: string) => void;
  onAdvanceOrder: (orderId: string) => void;
  onReorderUsual: (dishId: string) => void;
  onCreateGroup: () => void;
  onImportGroup: (code: string) => void;
}

export function CartPanel({
  cart,
  orders,
  preferences,
  activeGroup,
  onUpdateQty,
  onClearCart,
  onPreviewAndOrder,
  onCancelOrder,
  onAdvanceOrder,
  onReorderUsual,
  onCreateGroup,
  onImportGroup,
}: CartPanelProps) {
  const [tab, setTab] = useState<'cart' | 'orders' | 'extras'>('cart');
  const [copiedLink, setCopiedLink] = useState(false);

  const activeOrderCount = orders.filter((o) => !['DELIVERED', 'CANCELLED'].includes(o.status)).length;
  const groupShareUrl = activeGroup ? `${window.location.origin}/group/${activeGroup.code}` : '';

  const copyGroupUrl = () => {
    if (!groupShareUrl) return;
    void navigator.clipboard.writeText(groupShareUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  return (
    <div className="flex h-full min-h-0 flex-col rounded-2xl border border-stone-200 bg-white shadow-sm overflow-hidden">
      {/* Tabs */}
      <div className="grid grid-cols-3 border-b border-stone-200 bg-stone-50/70 p-1 gap-1">
        <button
          onClick={() => setTab('cart')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition cursor-pointer ${
            tab === 'cart' ? 'bg-white text-slate-900 shadow-sm' : 'text-stone-500 hover:text-stone-800'
          }`}
        >
          <ShoppingBag className="h-3.5 w-3.5 text-[#FC8019]" />
          Cart {cart.itemCount > 0 ? `(${cart.itemCount})` : ''}
        </button>
        <button
          onClick={() => setTab('orders')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition cursor-pointer ${
            tab === 'orders' ? 'bg-white text-slate-900 shadow-sm' : 'text-stone-500 hover:text-stone-800'
          }`}
        >
          <Truck className="h-3.5 w-3.5 text-[#FC8019]" />
          Orders {activeOrderCount > 0 ? `(${activeOrderCount})` : ''}
        </button>
        <button
          onClick={() => setTab('extras')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition cursor-pointer ${
            tab === 'extras' ? 'bg-white text-slate-900 shadow-sm' : 'text-stone-500 hover:text-stone-800'
          }`}
        >
          <Users className="h-3.5 w-3.5 text-[#FC8019]" />
          Usual
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 scrollbar-thin">
        {/* LIVE CART */}
        {tab === 'cart' && (
          <>
            {cart.items.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center py-12 text-center text-stone-400">
                <ShoppingBag className="h-10 w-10 mb-2 opacity-40" />
                <p className="text-sm font-semibold text-stone-600">Your cart is empty</p>
                <p className="mt-1 text-xs max-w-[220px]">
                  Chat with Genie or browse restaurants to safely add dishes here.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2 pb-3 border-b border-stone-100">
                  <div>
                    <p className="text-sm font-extrabold text-slate-900">{cart.restaurantName}</p>
                    <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-stone-500">
                      <Clock className="h-3 w-3 text-[#FC8019]" /> ETA ~{cart.etaMinutes} min
                    </p>
                  </div>
                  <button
                    onClick={onClearCart}
                    className="rounded-lg p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                    title="Clear cart"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="space-y-2.5">
                  {cart.items.map((item) => (
                    <div key={item.dishId} className="rounded-xl border border-stone-200 bg-stone-50/60 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`h-2 w-2 rounded-full shrink-0 ${
                                item.vegType === 'veg'
                                  ? 'bg-emerald-500'
                                  : item.vegType === 'egg'
                                    ? 'bg-amber-500'
                                    : 'bg-rose-500'
                              }`}
                            />
                            <p className="text-xs font-bold text-slate-900 truncate">{item.name}</p>
                          </div>
                          <p className="mt-0.5 text-[11px] text-stone-500">
                            ₹{item.unitPrice} each · spice {item.spiceLevel}/5
                          </p>
                        </div>
                        <span className="text-xs font-extrabold text-slate-900">₹{item.lineTotal.toFixed(0)}</span>
                      </div>

                      <div className="mt-2 flex items-center justify-end gap-2">
                        <div className="inline-flex items-center rounded-lg border border-stone-200 bg-white">
                          <button
                            onClick={() => onUpdateQty(item.dishId, item.quantity - 1)}
                            className="p-1.5 text-stone-600 hover:text-[#FC8019] cursor-pointer"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="px-2.5 text-xs font-bold text-slate-900">{item.quantity}</span>
                          <button
                            onClick={() => onUpdateQty(item.dishId, item.quantity + 1)}
                            className="p-1.5 text-stone-600 hover:text-[#FC8019] cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {cart.requiresHighValueConfirmation && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">High-value order (&gt;₹2,000)</p>
                      <p className="text-[11px] text-amber-800">
                        Extra explicit confirmation is required by our server guardrail before placing this order.
                      </p>
                    </div>
                  </div>
                )}

                <div className="space-y-1.5 rounded-xl bg-stone-50 p-3 text-xs">
                  <div className="flex justify-between text-stone-600">
                    <span>Subtotal</span>
                    <span>₹{cart.subtotal.toFixed(0)}</span>
                  </div>
                  <div className="flex justify-between text-stone-600">
                    <span>Delivery fee</span>
                    <span>₹{cart.deliveryFee.toFixed(0)}</span>
                  </div>
                  <div className="flex justify-between text-stone-600">
                    <span>GST (5%)</span>
                    <span>₹{cart.tax.toFixed(0)}</span>
                  </div>
                  <div className="flex justify-between border-t border-stone-200 pt-2 text-sm font-extrabold text-slate-900">
                    <span>Total</span>
                    <span>₹{cart.total.toFixed(0)}</span>
                  </div>
                </div>

                <button
                  onClick={onPreviewAndOrder}
                  className="w-full rounded-xl bg-[#FC8019] py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#E26A07] cursor-pointer"
                >
                  Preview &amp; Confirm Order
                </button>
              </div>
            )}
          </>
        )}

        {/* LIVE ORDERS TRACKER */}
        {tab === 'orders' && (
          <div className="space-y-3">
            {orders.length === 0 ? (
              <div className="py-12 text-center text-stone-400">
                <Truck className="mx-auto h-10 w-10 mb-2 opacity-40" />
                <p className="text-sm font-semibold text-stone-600">No orders yet</p>
              </div>
            ) : (
              orders.map((order) => {
                const idx = ORDER_STEPS.indexOf(order.status);
                const isCancelled = order.status === 'CANCELLED';
                const canCancel = ['PLACED', 'ACCEPTED', 'PREPARING'].includes(order.status);
                const canAdvance = !isCancelled && order.status !== 'DELIVERED';

                return (
                  <div key={order.id} className="rounded-xl border border-stone-200 bg-white p-3.5 shadow-2xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-extrabold text-slate-900">{order.id}</p>
                        <p className="text-[11px] font-medium text-stone-600">{order.restaurantName}</p>
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          isCancelled
                            ? 'bg-red-100 text-red-700'
                            : order.status === 'DELIVERED'
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-[#FFF3E8] text-[#E26A07]'
                        }`}
                      >
                        {order.status.replace(/_/g, ' ')}
                      </span>
                    </div>

                    <p className="mt-1.5 text-[11px] text-stone-500">
                      {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                    </p>
                    <p className="mt-1 text-xs font-bold text-slate-900">
                      ₹{order.total.toFixed(0)} · ETA ~{order.etaMinutes} min
                    </p>

                    {!isCancelled && (
                      <div className="mt-3">
                        <div className="grid grid-cols-5 gap-1">
                          {ORDER_STEPS.map((step, sIdx) => (
                            <div
                              key={step}
                              className={`h-1.5 rounded-full transition-all ${
                                sIdx <= idx ? 'bg-[#FC8019]' : 'bg-stone-200'
                              }`}
                              title={step}
                            />
                          ))}
                        </div>
                        <div className="mt-1 flex justify-between text-[9px] font-semibold uppercase text-stone-400">
                          <span>Placed</span>
                          <span>Prep</span>
                          <span>Delivered</span>
                        </div>
                      </div>
                    )}

                    {(canCancel || canAdvance) && (
                      <div className="mt-3 flex gap-2">
                        {canAdvance && (
                          <button
                            onClick={() => onAdvanceOrder(order.id)}
                            className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-stone-200 bg-stone-50 py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-100 cursor-pointer"
                          >
                            <FastForward className="h-3 w-3" /> Next Step
                          </button>
                        )}
                        {canCancel && (
                          <button
                            onClick={() => onCancelOrder(order.id)}
                            className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-red-200 bg-red-50 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                          >
                            <XCircle className="h-3 w-3" /> Cancel
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* PREFERENCE MEMORY & GROUP ORDERS */}
        {tab === 'extras' && (
          <div className="space-y-5">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-stone-500 mb-2">
                <History className="h-3.5 w-3.5" /> Your Usual (Preference Memory)
              </div>
              {preferences && preferences.usualItems.length > 0 ? (
                <div className="space-y-2">
                  {preferences.usualItems.map((u) => (
                    <div
                      key={u.dishId}
                      className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50/70 p-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{u.name}</p>
                        <p className="text-[11px] text-stone-500 truncate">
                          {u.restaurantName} · ₹{u.unitPrice} · {u.count}× ordered
                        </p>
                      </div>
                      <button
                        onClick={() => {
                          onReorderUsual(u.dishId);
                          setTab('cart');
                        }}
                        className="shrink-0 rounded-lg bg-[#FC8019] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#E26A07] cursor-pointer"
                      >
                        Reorder
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-xl border border-dashed border-stone-200 p-4 text-center text-xs text-stone-400">
                  Place your first order to unlock one-click &ldquo;your usual&rdquo; memory!
                </p>
              )}
            </div>

            <div className="border-t border-stone-100 pt-4">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-stone-500 mb-2">
                <Users className="h-3.5 w-3.5" /> Shared Group Order
              </div>
              {!activeGroup ? (
                <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3.5 text-center">
                  <p className="text-xs text-stone-600 mb-3">
                    Create a shareable link so friends can add dishes to a single Twiggy cart without logging in!
                  </p>
                  <button
                    onClick={onCreateGroup}
                    className="w-full rounded-xl bg-slate-900 py-2 text-xs font-bold text-white hover:bg-slate-800 cursor-pointer"
                  >
                    Create Shareable Group Link
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-indigo-900">Code: {activeGroup.code}</span>
                    <button
                      onClick={copyGroupUrl}
                      className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 text-[10px] font-bold text-indigo-700 border border-indigo-200 cursor-pointer"
                    >
                      {copiedLink ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      {copiedLink ? 'Copied' : 'Copy Link'}
                    </button>
                  </div>
                  <p className="text-[11px] text-indigo-800 break-all">{groupShareUrl}</p>
                  <p className="text-[11px] text-stone-600">
                    {activeGroup.items.length} item(s) · ₹{activeGroup.subtotal}
                    {activeGroup.participants.length ? ` · ${activeGroup.participants.join(', ')}` : ''}
                  </p>
                  <button
                    onClick={() => {
                      onImportGroup(activeGroup.code);
                      setTab('cart');
                    }}
                    disabled={activeGroup.items.length === 0}
                    className="w-full rounded-lg bg-indigo-600 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                  >
                    Import Group Items to My Cart
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
