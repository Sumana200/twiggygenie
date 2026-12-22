import { useEffect, useState } from 'react';
import { ArrowLeft, Plus, Users, Utensils } from 'lucide-react';
import { api } from '../api';
import type { Dish, GroupOrderView, Restaurant } from '../types';

export function GroupOrderViewPage({ code }: { code: string }) {
  const [group, setGroup] = useState<GroupOrderView | null>(null);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [menu, setMenu] = useState<{ restaurant: Restaurant; dishes: Dish[] } | null>(null);
  const [name, setName] = useState('');
  const [selectedRestId, setSelectedRestId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await api.getGroup(code);
      setGroup(res.group);
      setRestaurants(res.restaurants);
      setMenu(res.menu);
      if (res.group.restaurantId) setSelectedRestId(res.group.restaurantId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load group order');
    }
  };

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 6000);
    return () => clearInterval(t);
  }, [code]);

  const handleSelectRestaurant = async (rest: Restaurant) => {
    setSelectedRestId(rest.id);
    const res = await fetch(`/api/groups/${code}`);
    if (res.ok) {
      const detail = await api.getGroup(code);
      if (detail.menu) setMenu(detail.menu);
      else {
        // Publicly read restaurant list already returned; pick first dish via guest endpoint fallback
        setMenu({ restaurant: rest, dishes: [] });
      }
    }
  };

  const handleAdd = async (dish: Dish) => {
    if (!name.trim()) {
      setNotice('Please enter your name first so your host knows who ordered what!');
      return;
    }
    try {
      const res = await api.addGroupItem(code, name.trim(), dish.id, 1);
      setGroup(res.group);
      setNotice(`Added ${dish.name} for ${name.trim()}!`);
      setTimeout(() => setNotice(null), 2500);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not add item');
    }
  };

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAF8F5] p-6 text-center">
        <p className="text-lg font-bold text-slate-900">Group order not found</p>
        <p className="mt-1 text-sm text-stone-500">{error}</p>
        <a href="/" className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#FC8019] px-4 py-2 text-sm font-bold text-white">
          <ArrowLeft className="h-4 w-4" /> Back to Twiggy Genie
        </a>
      </div>
    );
  }

  if (!group) {
    return <div className="flex min-h-screen items-center justify-center text-sm text-stone-500">Loading group order...</div>;
  }

  return (
    <div className="min-h-screen bg-[#FAF8F5] p-4 sm:p-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FC8019] text-white">
              <Users className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-slate-900">{group.title}</h1>
              <p className="text-xs text-stone-500">
                Hosted by {group.hostName} · {group.city} · Code <code className="font-bold text-indigo-700">{group.code}</code>
              </p>
            </div>
          </div>
          <a href="/" className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50">
            <ArrowLeft className="h-3.5 w-3.5" /> Open Genie
          </a>
        </div>

        <div className="grid gap-5 md:grid-cols-5">
          <div className="md:col-span-3 space-y-4">
            <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
              <label className="text-xs font-bold text-stone-600">Your Name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Rohan"
                className="mt-1 w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-[#FC8019]"
              />
              {notice && <p className="mt-2 text-xs font-semibold text-[#E26A07]">{notice}</p>}
            </div>

            {menu ? (
              <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm space-y-2.5">
                <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <Utensils className="h-4 w-4 text-[#FC8019]" /> {menu.restaurant.name}
                </h2>
                {menu.dishes.map((d) => (
                  <div key={d.id} className="flex items-center justify-between rounded-xl border border-stone-200 p-3">
                    <div>
                      <p className="text-xs font-bold text-slate-900">{d.name}</p>
                      <p className="text-[11px] text-stone-500">₹{d.price} · {d.vegType}</p>
                    </div>
                    <button
                      onClick={() => handleAdd(d)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#FC8019] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#E26A07] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm space-y-2">
                <h2 className="text-sm font-bold text-slate-900">Ask host to pick a restaurant first — or pick one below:</h2>
                {restaurants.slice(0, 6).map((r) => (
                  <button
                    key={r.id}
                    onClick={() => handleSelectRestaurant(r)}
                    className={`w-full rounded-xl border p-3 text-left text-xs cursor-pointer ${
                      selectedRestId === r.id ? 'border-[#FC8019] bg-[#FFF3E8]' : 'border-stone-200 hover:bg-stone-50'
                    }`}
                  >
                    <p className="font-bold text-slate-900">{r.name}</p>
                    <p className="text-stone-500">{r.cuisine} · {r.rating}★</p>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="md:col-span-2">
            <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm space-y-3">
              <h2 className="text-sm font-extrabold text-slate-900">Group Cart ({group.items.length})</h2>
              {group.items.length === 0 ? (
                <p className="text-xs text-stone-400 py-6 text-center">No items added yet.</p>
              ) : (
                <div className="space-y-2">
                  {group.items.map((item) => (
                    <div key={item.id} className="flex justify-between rounded-lg bg-stone-50 p-2.5 text-xs">
                      <div>
                        <p className="font-bold text-slate-900">{item.quantity}× {item.dishName}</p>
                        <p className="text-[11px] text-stone-500">Added by {item.participantName}</p>
                      </div>
                      <span className="font-bold">₹{item.lineTotal}</span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t border-stone-200 pt-2 text-sm font-extrabold">
                    <span>Subtotal</span>
                    <span>₹{group.subtotal}</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
