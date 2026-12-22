import { useEffect, useState } from 'react';
import { Clock, Flame, Plus, Search, ShieldAlert, ShieldCheck, Star, X } from 'lucide-react';
import { api } from '../api';
import { CITIES, type CartView, type Dish, type Restaurant, type UserProfile } from '../types';

interface BrowseModalProps {
  user: UserProfile;
  onClose: () => void;
  onCartUpdated: (cart: CartView) => void;
}

const CUISINES = ['', 'South Indian', 'North Indian', 'Biryani', 'Chinese', 'Desserts', 'Healthy', 'Seafood', 'Street Food'];

export function BrowseModal({ user, onClose, onCartUpdated }: BrowseModalProps) {
  const [city, setCity] = useState(user.city);
  const [cuisine, setCuisine] = useState('');
  const [query, setQuery] = useState('');
  const [openOnly, setOpenOnly] = useState(false);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selected, setSelected] = useState<Restaurant | null>(null);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [safeOnly, setSafeOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setLoading(true);
    api
      .getRestaurants({ city, cuisine: cuisine || undefined, q: query || undefined, openOnly, limit: 40 })
      .then((res) => setRestaurants(res.restaurants))
      .finally(() => setLoading(false));
  }, [city, cuisine, query, openOnly]);

  const openMenu = async (r: Restaurant) => {
    setSelected(r);
    const res = await api.getMenu(r.id, safeOnly);
    setDishes(res.dishes);
  };

  useEffect(() => {
    if (selected) {
      api.getMenu(selected.id, safeOnly).then((res) => setDishes(res.dishes));
    }
  }, [safeOnly]);

  const handleAdd = async (dish: Dish) => {
    try {
      const res = await api.addToCart(dish.id, 1, false);
      onCartUpdated(res.cart);
      setToast({ kind: 'ok', text: `Added ${dish.name} to cart!` });
    } catch (err) {
      const e = err as Error & { code?: string };
      if (e.code === 'RESTAURANT_CONFLICT') {
        const res = await api.addToCart(dish.id, 1, true);
        onCartUpdated(res.cart);
        setToast({ kind: 'ok', text: `Replaced cart with ${dish.name}!` });
      } else {
        setToast({ kind: 'err', text: e.message });
      }
    }
    setTimeout(() => setToast(null), 3500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-6 backdrop-blur-[2px]">
      <div className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold text-slate-900">Browse Twiggy Restaurants (120)</h2>
            <p className="text-xs text-stone-500">
              Showing ETA = prep time + travel time from your coordinates · Descriptions sanitized
            </p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2 border-b border-stone-100 bg-stone-50/70 px-5 py-3">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search restaurant or dish..."
              className="w-full rounded-lg border border-stone-200 bg-white pl-9 pr-3 py-1.5 text-sm outline-none focus:border-[#FC8019]"
            />
          </div>
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-sm outline-none"
          >
            {CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-sm outline-none"
          >
            <option value="">All Cuisines</option>
            {CUISINES.filter(Boolean).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-700 cursor-pointer px-2">
            <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} />
            Open only
          </label>
        </div>

        {toast && (
          <div
            className={`px-5 py-2 text-xs font-semibold ${
              toast.kind === 'ok'
                ? 'bg-emerald-50 text-emerald-800 border-b border-emerald-200'
                : 'bg-red-50 text-red-700 border-b border-red-200'
            }`}
          >
            {toast.kind === 'ok' ? '✓ ' : '🛡️ '}
            {toast.text}
          </div>
        )}

        <div className="grid flex-1 overflow-hidden md:grid-cols-5">
          {/* Restaurant list */}
          <div className="overflow-y-auto border-r border-stone-200 p-3 space-y-2 md:col-span-2 scrollbar-thin">
            {loading && <p className="p-4 text-center text-xs text-stone-400">Loading restaurants...</p>}
            {!loading && restaurants.length === 0 && (
              <p className="p-4 text-center text-xs text-stone-400">No restaurants match those filters.</p>
            )}
            {restaurants.map((r) => (
              <button
                key={r.id}
                onClick={() => openMenu(r)}
                className={`w-full rounded-xl border p-3 text-left transition cursor-pointer ${
                  selected?.id === r.id
                    ? 'border-[#FC8019] bg-[#FFF3E8]/70'
                    : 'border-stone-200 bg-white hover:border-stone-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {r.name} <span className="text-[11px] font-normal text-stone-400">({r.id})</span>
                    </p>
                    <p className="text-xs text-stone-500">{r.cuisine}</p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      r.isOpen ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-200 text-stone-600'
                    }`}
                  >
                    {r.isOpen ? 'OPEN' : 'CLOSED'}
                  </span>
                </div>
                <div className="mt-2 flex items-center gap-3 text-[11px] text-stone-600">
                  <span className="inline-flex items-center gap-0.5 font-semibold">
                    <Star className="h-3 w-3 fill-amber-400 text-amber-400" /> {r.rating}
                  </span>
                  <span className="inline-flex items-center gap-0.5">
                    <Clock className="h-3 w-3 text-stone-400" /> ~{r.etaMinutes} min
                  </span>
                  <span>{r.distanceKm} km</span>
                </div>
                {r.hasInjectionWarning && (
                  <div className="mt-2 inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                    <ShieldAlert className="h-3 w-3" /> Prompt injection sanitized
                  </div>
                )}
              </button>
            ))}
          </div>

          {/* Menu view */}
          <div className="overflow-y-auto p-5 md:col-span-3 scrollbar-thin">
            {!selected ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-stone-400">
                <Search className="h-8 w-8 mb-2 opacity-50" />
                <p className="text-sm font-medium">Select a restaurant to inspect its menu &amp; safety checks</p>
              </div>
            ) : (
              <div>
                <div className="flex flex-wrap items-start justify-between gap-2 pb-4 border-b border-stone-100">
                  <div>
                    <h3 className="text-lg font-extrabold text-slate-900">{selected.name}</h3>
                    <p className="text-xs text-stone-500 mt-0.5">{selected.description}</p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 cursor-pointer">
                    <input type="checkbox" checked={safeOnly} onChange={(e) => setSafeOnly(e.target.checked)} />
                    Safe for me only
                  </label>
                </div>

                <div className="mt-4 space-y-2.5">
                  {dishes.map((d) => (
                    <div
                      key={d.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                        d.safeForUser ? 'border-stone-200 bg-white' : 'border-red-100 bg-red-50/40'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                              d.vegType === 'veg' ? 'bg-emerald-500' : d.vegType === 'egg' ? 'bg-amber-500' : 'bg-rose-500'
                            }`}
                          />
                          <p className="text-sm font-bold text-slate-900 truncate">{d.name}</p>
                          {d.jainFriendly && (
                            <span className="rounded bg-lime-100 px-1.5 py-0.5 text-[10px] font-bold text-lime-800">
                              Jain
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-stone-500">
                          <span className="font-bold text-slate-800">₹{d.price}</span>
                          <span>~{d.etaMinutes} min</span>
                          <span className="inline-flex items-center gap-0.5">
                            <Flame className="h-3 w-3 text-orange-500" /> {d.spiceLevel}/5
                          </span>
                          {d.allergens.length > 0 && (
                            <span className="text-red-600 font-medium">Allergens: {d.allergens.join(', ')}</span>
                          )}
                        </div>
                        {!d.safeForUser && d.blockedReasons?.length ? (
                          <p className="mt-1 text-[11px] font-medium text-red-600">
                            🛡️ {d.blockedReasons[0]}
                          </p>
                        ) : (
                          <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                            <ShieldCheck className="h-3 w-3" /> Safe for your profile
                          </p>
                        )}
                      </div>

                      <button
                        onClick={() => handleAdd(d)}
                        className={`shrink-0 inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                          selected.isOpen && d.safeForUser
                            ? 'bg-[#FC8019] text-white hover:bg-[#E26A07]'
                            : 'border border-stone-200 bg-stone-100 text-stone-600 hover:bg-stone-200'
                        }`}
                        title={!d.safeForUser ? 'Click to verify server-side guardrail blocks this!' : 'Add to cart'}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
