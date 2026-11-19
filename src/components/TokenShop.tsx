import { motion } from "framer-motion";
import {
  Coins, Check, Lock, Sparkles, Mountain, Palette, Wand2, Loader2,
  Music, Brush, Frame, Star, Search, Droplet, Grid3x3, BookOpen, Download,
  Snowflake, Flower2, Moon, Volume2, Landmark, Waves, SlidersHorizontal,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useReward, type ShopBackground, type ShopItem } from "@/context/RewardContext";

const ICONS: Record<string, typeof Coins> = {
  Coins, Sparkles, Mountain, Palette, Wand2, Music, Brush, Frame, Star, Droplet,
  Grid3x3, BookOpen, Download, Snowflake, Flower2, Moon, Volume2, Landmark, Waves,
};

// Backgrounds with a rendered scene; other "background" products are owned as collectibles.
const LIVE_BACKGROUNDS: ShopBackground[] = [
  "greek-mythology", "chinese-art", "renaissance-atelier", "ukiyo-e", "art-deco", "cosmic-observatory",
];

export interface Product {
  slug: string;
  name: string;
  description: string;
  cost: number;
  category: string;
  medium: string;
  kind: string;
  icon: string;
  accent: string;
  rarity: string;
  badge: string | null;
  featured: boolean;
  sort_order: number;
}

const CATEGORY_LABELS: Record<string, string> = {
  backgrounds: "Backgrounds", tools: "Tools", boosts: "Boosts", frames: "Frames", stickers: "Stickers",
  illustration: "Illustration", music: "Music", sfx: "Sound FX", poetry: "Poetry", ceramics: "Ceramics",
  textiles: "Textiles", photography: "Photography", sculpture: "Sculpture", animation: "Animation",
};
const MEDIUM_LABELS: Record<string, string> = {
  all: "All mediums", visual: "Visual", auditory: "Auditory", literary: "Literary", tactile: "Tactile", functional: "Functional",
};
const RARITY_ORDER: Record<string, number> = { common: 0, rare: 1, epic: 2, legendary: 3 };
const RARITY_STYLE: Record<string, string> = {
  common: "bg-sand/60 text-muted-brown",
  rare: "bg-sky-100 text-sky-700",
  epic: "bg-violet-100 text-violet-700",
  legendary: "bg-amber-100 text-amber-800",
};
const PAGE_SIZE = 24;

type SortKey = "featured" | "price-asc" | "price-desc" | "rarity" | "name";

interface TokenShopProps {
  open: boolean;
  onClose: () => void;
  onGenerateMasterpiece: () => void;
}

export default function TokenShop({ open, onClose, onGenerateMasterpiece }: TokenShopProps) {
  const { tokens, purchasedBackgrounds, purchasedItems, activeBackground, purchaseBackground, purchaseItem, setActiveBackground } = useReward();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [category, setCategory] = useState("all");
  const [medium, setMedium] = useState("all");
  const [rarity, setRarity] = useState("all");
  const [ownership, setOwnership] = useState<"all" | "owned" | "affordable">("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("featured");
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [toast, setToast] = useState<{ msg: string; type: "success" | "error" } | null>(null);

  useEffect(() => {
    if (!open || products.length) return;
    setLoading(true);
    setLoadError(null);
    supabase
      .from("shop_products")
      .select("slug,name,description,cost,category,medium,kind,icon,accent,rarity,badge,featured,sort_order")
      .order("sort_order", { ascending: true })
      .range(0, 1999)
      .then(({ data, error }) => {
        if (error) setLoadError("Couldn't load the shop. Please try again.");
        else setProducts((data ?? []) as Product[]);
        setLoading(false);
      });
  }, [open, products.length]);

  useEffect(() => setVisible(PAGE_SIZE), [category, medium, rarity, ownership, query, sort]);

  const isOwned = (p: Product) =>
    isLiveBg(p) ? purchasedBackgrounds.includes(p.slug as ShopBackground) : purchasedItems.includes(p.slug as ShopItem);
  const isLiveBg = (p: Product) => p.kind === "background" && LIVE_BACKGROUNDS.includes(p.slug as ShopBackground);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    products.forEach((p) => counts.set(p.category, (counts.get(p.category) ?? 0) + 1));
    return [...counts.entries()];
  }, [products]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = products.filter((p) =>
      (category === "all" || p.category === category) &&
      (medium === "all" || p.medium === medium) &&
      (rarity === "all" || p.rarity === rarity) &&
      (ownership === "all" || (ownership === "owned" ? isOwned(p) : tokens >= p.cost && !isOwned(p))) &&
      (!q || `${p.name} ${p.description} ${p.category} ${p.medium}`.toLowerCase().includes(q)),
    );
    const sorters: Record<SortKey, (a: Product, b: Product) => number> = {
      featured: (a, b) => Number(b.featured) - Number(a.featured) || a.sort_order - b.sort_order,
      "price-asc": (a, b) => a.cost - b.cost,
      "price-desc": (a, b) => b.cost - a.cost,
      rarity: (a, b) => (RARITY_ORDER[b.rarity] ?? 0) - (RARITY_ORDER[a.rarity] ?? 0) || a.cost - b.cost,
      name: (a, b) => a.name.localeCompare(b.name),
    };
    return list.sort(sorters[sort]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, category, medium, rarity, ownership, query, sort, tokens, purchasedItems, purchasedBackgrounds]);

  const showToast = (msg: string, type: "success" | "error" = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 2600);
  };

  const handlePurchase = (p: Product) => {
    const owned = isOwned(p);
    if (isLiveBg(p)) {
      const bg = p.slug as ShopBackground;
      if (owned) {
        const deactivate = activeBackground === bg;
        setActiveBackground(deactivate ? null : bg);
        showToast(deactivate ? `${p.name} deactivated` : `${p.name} activated!`);
      } else if (purchaseBackground(bg, p.cost)) showToast(`${p.name} unlocked! -${p.cost} tokens`);
      else showToast("Not enough tokens!", "error");
      return;
    }
    if (p.slug === "generate-masterpiece") {
      if (owned || purchaseItem(p.slug, p.cost)) {
        setGenerating(true);
        onGenerateMasterpiece();
      } else showToast("Not enough tokens!", "error");
      return;
    }
    if (owned) return showToast(`${p.name} already owned`, "error");
    if (purchaseItem(p.slug, p.cost)) showToast(`${p.name} unlocked! -${p.cost} tokens`);
    else showToast("Not enough tokens!", "error");
  };

  if (!open) return null;

  const chip = (active: boolean) =>
    `text-xs font-semibold rounded-full px-3 py-1.5 whitespace-nowrap transition-all ${
      active ? "bg-gradient-to-r from-accent-amber to-accent-coral text-white shadow-sticker" : "bg-white/60 text-muted-brown hover:bg-white/90"
    }`;
  const selectCls = "bg-white/70 border border-sand/50 rounded-full px-3 py-1.5 text-xs font-semibold text-muted-brown outline-none";

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-deep-earth/50 backdrop-blur-sm" />
      <motion.div
        initial={{ scale: 0.95, y: 20 }}
        animate={{ scale: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 300, damping: 25 }}
        onClick={(e) => e.stopPropagation()}
        className="relative bg-cream rounded-3xl shadow-card-warm border border-sand/50 w-full max-w-5xl h-[92vh] overflow-hidden flex flex-col"
      >
        <div className="bg-gradient-to-r from-pastel-amber/50 to-pastel-coral/40 px-4 sm:px-6 py-4 border-b border-sand/50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 shrink-0 rounded-xl bg-gradient-to-br from-accent-amber to-accent-coral flex items-center justify-center shadow-sticker">
              <Coins size={20} className="text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-deep-earth">Atelier Market</h2>
              <p className="text-xs text-muted-brown truncate">{products.length} items across visual, sound, poetry and craft</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 bg-white/70 rounded-full px-3 py-1.5 border border-accent-amber/30">
              <Coins size={14} className="text-accent-amber-deep" />
              <span className="font-bold text-deep-earth text-sm tabular-nums">{tokens}</span>
            </div>
            <button onClick={onClose} className="text-muted-brown hover:text-deep-earth text-sm font-medium" aria-label="Close shop">Close</button>
          </div>
        </div>

        <div className="px-4 sm:px-6 pt-3 flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[200px] flex items-center gap-2 bg-white/70 border border-sand/50 rounded-full px-3 py-1.5">
            <Search size={14} className="text-muted-brown" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search glazes, synths, sonnets…" className="flex-1 bg-transparent text-sm text-deep-earth placeholder:text-warm-taupe/60 outline-none" aria-label="Search shop items" />
          </div>
          <SlidersHorizontal size={14} className="text-muted-brown hidden sm:block" />
          <select value={medium} onChange={(e) => setMedium(e.target.value)} className={selectCls} aria-label="Filter by medium">
            {Object.entries(MEDIUM_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select value={rarity} onChange={(e) => setRarity(e.target.value)} className={selectCls} aria-label="Filter by rarity">
            <option value="all">Any rarity</option>
            {Object.keys(RARITY_ORDER).map((r) => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>)}
          </select>
          <select value={ownership} onChange={(e) => setOwnership(e.target.value as typeof ownership)} className={selectCls} aria-label="Filter by ownership">
            <option value="all">All items</option>
            <option value="affordable">Can afford</option>
            <option value="owned">Owned</option>
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className={selectCls} aria-label="Sort shop items">
            <option value="featured">Featured</option>
            <option value="price-asc">Price: low to high</option>
            <option value="price-desc">Price: high to low</option>
            <option value="rarity">Rarest first</option>
            <option value="name">A–Z</option>
          </select>
        </div>

        <div className="flex gap-2 px-4 sm:px-6 py-3 border-b border-sand/30 overflow-x-auto scroll-warm">
          <button onClick={() => setCategory("all")} className={chip(category === "all")}>All · {products.length}</button>
          {categories.map(([c, n]) => (
            <button key={c} onClick={() => setCategory(c)} className={chip(category === c)}>
              {CATEGORY_LABELS[c] ?? c} · {n}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto scroll-warm p-4 sm:p-6">
          {loading && <div className="flex justify-center py-16 text-muted-brown"><Loader2 className="animate-spin" /></div>}
          {loadError && <p className="text-center text-sm text-accent-coral py-10">{loadError}</p>}
          {!loading && !loadError && filtered.length === 0 && (
            <p className="text-center text-sm text-muted-brown py-16">No items match those filters.</p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filtered.slice(0, visible).map((p) => {
              const owned = isOwned(p);
              const active = isLiveBg(p) && activeBackground === p.slug;
              const disabled = !owned && tokens < p.cost;
              const Icon = ICONS[p.icon] ?? Sparkles;
              const isMasterpiece = p.slug === "generate-masterpiece";
              return (
                <div key={p.slug} className={`relative bg-white/70 rounded-2xl border-2 p-4 flex flex-col transition-all ${
                  active ? "border-accent-sage shadow-glow-sage" : owned ? "border-accent-sage/40" : disabled ? "border-sand/40 opacity-70" : "border-sand/50 hover:border-accent-amber/50 hover:-translate-y-0.5"
                }`}>
                  {p.badge && (
                    <div className="absolute -top-2 right-3 bg-gradient-to-r from-accent-rose to-accent-coral text-white text-[9px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full shadow-sticker">{p.badge}</div>
                  )}
                  <div className="flex items-start gap-3">
                    <div className={`shrink-0 w-11 h-11 rounded-xl bg-gradient-to-br ${p.accent} flex items-center justify-center shadow-sticker`}>
                      <Icon size={22} className="text-white" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-display font-bold text-deep-earth text-sm leading-tight">{p.name}</h3>
                      <div className="flex gap-1 mt-1">
                        <span className={`text-[9px] uppercase font-bold tracking-wide rounded-full px-1.5 py-0.5 ${RARITY_STYLE[p.rarity] ?? RARITY_STYLE.common}`}>{p.rarity}</span>
                        <span className="text-[9px] uppercase font-bold tracking-wide rounded-full px-1.5 py-0.5 bg-white text-muted-brown border border-sand/50">{CATEGORY_LABELS[p.category] ?? p.category}</span>
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-muted-brown leading-relaxed mt-2 flex-1">{p.description}</p>
                  <div className="flex items-center justify-between mt-3">
                    <div className="flex items-center gap-1">
                      <Coins size={13} className="text-accent-amber-deep" />
                      <span className="font-bold text-deep-earth text-sm tabular-nums">{p.cost}</span>
                    </div>
                    <button
                      onClick={() => handlePurchase(p)}
                      disabled={disabled || (isMasterpiece && generating)}
                      className={`text-xs font-semibold rounded-full px-3 py-1.5 flex items-center gap-1 transition-all ${
                        owned ? "bg-accent-sage/15 text-accent-sage-deep" : disabled ? "bg-sand/40 text-warm-taupe cursor-not-allowed" : "bg-gradient-to-r from-accent-amber to-accent-coral text-white shadow-sticker hover:scale-105"
                      }`}
                    >
                      {isMasterpiece && generating ? <><Loader2 size={12} className="animate-spin" /> Creating</>
                        : isLiveBg(p) && owned ? (active ? <><Check size={12} /> Active</> : "Activate")
                        : isMasterpiece && owned ? <><Wand2 size={12} /> Generate</>
                        : owned ? <><Check size={12} /> Owned</>
                        : disabled ? <><Lock size={12} /> Locked</>
                        : "Buy"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {visible < filtered.length && (
            <div className="flex justify-center mt-5">
              <button onClick={() => setVisible((v) => v + PAGE_SIZE)} className={chip(false) + " border border-sand/60"}>
                Show more ({filtered.length - visible} left)
              </button>
            </div>
          )}
        </div>

        {toast && (
          <div className={`absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full px-4 py-2 text-sm font-semibold shadow-card-warm ${
            toast.type === "success" ? "bg-accent-sage text-white" : "bg-accent-coral text-white"
          }`}>{toast.msg}</div>
        )}
      </motion.div>
    </motion.div>
  );
}
