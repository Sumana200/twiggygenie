import { useEffect, useState, type FormEvent } from 'react';
import { ShieldCheck, Sparkles, Utensils } from 'lucide-react';
import { api, setStoredToken } from '../api';
import { ALLERGENS, CITIES, type Diet, type UserProfile } from '../types';

interface AuthModalProps {
  onAuthenticated: (token: string, user: UserProfile) => void;
}

export function AuthModal({ onAuthenticated }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [diet, setDiet] = useState<Diet>('veg');
  const [allergens, setAllergens] = useState<string[]>(['peanut']);
  const [budget, setBudget] = useState(500);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [demoUsers, setDemoUsers] = useState<
    Array<Pick<UserProfile, 'id' | 'email' | 'name' | 'city' | 'diet' | 'allergens' | 'budget'>>
  >([]);

  useEffect(() => {
    api.getDemoUsers().then((r) => setDemoUsers(r.users)).catch(() => {});
  }, []);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await api.login(email, password)
          : await api.signup({ email, password, name, city, diet, allergens, budget });
      setStoredToken(res.token);
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const quickLogin = async (demoEmail: string) => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.login(demoEmail, 'demo1234');
      setStoredToken(res.token);
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#FFF3E8] via-[#FAF8F5] to-stone-100 flex items-center justify-center p-4">
      <div className="grid w-full max-w-4xl overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-xl lg:grid-cols-5">
        {/* Left brand showcase */}
        <div className="relative flex flex-col justify-between bg-gradient-to-br from-[#1C1917] via-[#292524] to-[#431407] p-8 text-white lg:col-span-2">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FC8019] shadow-lg">
                <Utensils className="h-6 w-6" />
              </div>
              <div>
                <h1 className="text-2xl font-extrabold tracking-tight">Twiggy Genie</h1>
                <p className="text-xs font-medium text-orange-300">MCP-powered AI food ordering</p>
              </div>
            </div>

            <h2 className="mt-8 text-2xl font-bold leading-snug">
              Order safely from any AI assistant — or right here in chat.
            </h2>
            <p className="mt-3 text-sm text-stone-300 leading-relaxed">
              120 restaurants, 3,000 dishes across 6 cities. Hard code-level guardrails protect your diet, allergens, budget, and delivery address.
            </p>
          </div>

          <div className="mt-8 space-y-2.5 text-xs text-stone-200">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>Code-enforced allergen, diet &amp; ₹2,000 guardrails</span>
            </div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-orange-400 shrink-0" />
              <span>Remote Streamable HTTP MCP at <code className="text-orange-200">/mcp</code></span>
            </div>
            <div className="flex items-center gap-2">
              <Utensils className="h-4 w-4 text-amber-400 shrink-0" />
              <span>Voice ordering, Hinglish &amp; shared Group Orders</span>
            </div>
          </div>
        </div>

        {/* Right form */}
        <div className="p-6 sm:p-8 lg:col-span-3">
          <div className="flex rounded-xl bg-stone-100 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 rounded-lg py-2 text-sm font-semibold transition cursor-pointer ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError(null);
              }}
              className={`flex-1 rounded-lg py-2 text-sm font-semibold transition cursor-pointer ${
                mode === 'signup' ? 'bg-white text-slate-900 shadow-sm' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              Create Account
            </button>
          </div>

          {error && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
            {mode === 'signup' && (
              <div>
                <label className="text-xs font-semibold text-stone-600">Full Name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Riya Verma"
                  className="mt-1 w-full rounded-xl border border-stone-200 px-3.5 py-2.5 text-sm outline-none focus:border-[#FC8019] focus:ring-2 focus:ring-[#FC8019]/15"
                />
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold text-stone-600">Email</label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1 w-full rounded-xl border border-stone-200 px-3.5 py-2.5 text-sm outline-none focus:border-[#FC8019] focus:ring-2 focus:ring-[#FC8019]/15"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-stone-600">Password</label>
                <input
                  required
                  type="password"
                  minLength={mode === 'signup' ? 6 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••"
                  className="mt-1 w-full rounded-xl border border-stone-200 px-3.5 py-2.5 text-sm outline-none focus:border-[#FC8019] focus:ring-2 focus:ring-[#FC8019]/15"
                />
              </div>
            </div>

            {mode === 'signup' && (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="text-xs font-semibold text-stone-600">City</label>
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#FC8019]"
                    >
                      {CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-stone-600">Diet</label>
                    <select
                      value={diet}
                      onChange={(e) => setDiet(e.target.value as Diet)}
                      className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#FC8019]"
                    >
                      <option value="veg">Vegetarian</option>
                      <option value="jain">Jain</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-veg</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-stone-600">Budget (₹)</label>
                    <input
                      type="number"
                      min={100}
                      max={50000}
                      value={budget}
                      onChange={(e) => setBudget(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2.5 text-sm outline-none focus:border-[#FC8019]"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-stone-600">Allergens to strictly block</label>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {ALLERGENS.map((a) => {
                      const active = allergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          className={`rounded-full border px-2.5 py-1 text-xs font-medium capitalize transition cursor-pointer ${
                            active
                              ? 'border-red-300 bg-red-50 text-red-700'
                              : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                          }`}
                        >
                          {a.replace('_', ' ')}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-[#FC8019] py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#E26A07] disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'Please wait...' : mode === 'login' ? 'Sign In to Genie' : 'Create Profile & Start Ordering'}
            </button>
          </form>

          {/* 1-click demo profiles */}
          {demoUsers.length > 0 && (
            <div className="mt-6 border-t border-stone-100 pt-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-400">
                Or jump in with a demo profile
              </p>
              <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
                {demoUsers.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    disabled={loading}
                    onClick={() => quickLogin(u.email)}
                    className="rounded-xl border border-stone-200 bg-stone-50/70 p-2.5 text-left transition hover:border-[#FC8019] hover:bg-[#FFF3E8]/60 cursor-pointer"
                  >
                    <p className="text-xs font-bold text-slate-900">{u.name.split(' ')[0]}</p>
                    <p className="text-[11px] text-stone-500">{u.city}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold capitalize text-emerald-700 border border-stone-200">
                        {u.diet}
                      </span>
                      {u.allergens.map((a) => (
                        <span
                          key={a}
                          className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700 border border-red-100"
                        >
                          No {a}
                        </span>
                      ))}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
