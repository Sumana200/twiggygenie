import { LogOut, MapPin, Plug, ShieldCheck, Store, User, Users, Utensils } from 'lucide-react';
import type { UserProfile } from '../types';

interface HeaderProps {
  user: UserProfile;
  cartCount: number;
  onOpenBrowse: () => void;
  onOpenMcp: () => void;
  onOpenProfile: () => void;
  onCreateGroup: () => void;
  onLogout: () => void;
}

const DIET_STYLE: Record<string, string> = {
  veg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  jain: 'bg-lime-50 text-lime-800 border-lime-200',
  eggetarian: 'bg-amber-50 text-amber-800 border-amber-200',
  nonveg: 'bg-rose-50 text-rose-700 border-rose-200',
};

export function Header({
  user,
  onOpenBrowse,
  onOpenMcp,
  onOpenProfile,
  onCreateGroup,
  onLogout,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 lg:px-6">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#FC8019] to-[#E26A07] text-white shadow-sm">
            <Utensils className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-lg font-extrabold tracking-tight text-slate-900">Twiggy</span>
              <span className="rounded-full bg-[#FFF3E8] px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[#E26A07]">
                Genie · MCP
              </span>
            </div>
            <div className="hidden sm:flex items-center gap-1.5 text-xs text-stone-500 truncate">
              <MapPin className="h-3 w-3 shrink-0 text-[#FC8019]" />
              <span className="font-medium text-stone-700">{user.city}</span>
              <span className="text-stone-300">•</span>
              <span className="truncate">{user.address}</span>
            </div>
          </div>
        </div>

        <div className="hidden xl:flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold capitalize ${DIET_STYLE[user.diet] ?? DIET_STYLE.veg}`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {user.diet}
          </span>
          {user.allergens.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">
              No {user.allergens.join(', ')}
            </span>
          )}
          <span className="inline-flex items-center rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs font-medium text-stone-700">
            Budget ₹{user.budget}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            onClick={onOpenBrowse}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-2 text-xs font-semibold text-stone-700 transition hover:border-[#FC8019]/50 hover:bg-[#FFF3E8]/50 hover:text-[#E26A07] cursor-pointer"
          >
            <Store className="h-4 w-4" />
            <span className="hidden sm:inline">Browse</span>
          </button>
          <button
            onClick={onCreateGroup}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-2 text-xs font-semibold text-stone-700 transition hover:border-[#FC8019]/50 hover:bg-[#FFF3E8]/50 hover:text-[#E26A07] cursor-pointer"
            title="Start a shared group order link"
          >
            <Users className="h-4 w-4" />
            <span className="hidden md:inline">Group Order</span>
          </button>
          <button
            onClick={onOpenMcp}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 cursor-pointer"
            title="Connect Claude Desktop, Cursor, or MCP Inspector"
          >
            <Plug className="h-4 w-4" />
            <span className="hidden sm:inline">MCP</span>
          </button>
          <button
            onClick={onOpenProfile}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-2 text-xs font-semibold text-stone-800 transition hover:bg-stone-100 cursor-pointer"
          >
            <User className="h-4 w-4 text-[#FC8019]" />
            <span className="hidden md:inline">{user.name.split(' ')[0]}</span>
          </button>
          <button
            onClick={onLogout}
            className="inline-flex items-center justify-center rounded-lg border border-stone-200 bg-white p-2 text-stone-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 cursor-pointer"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
