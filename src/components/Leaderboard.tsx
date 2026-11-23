import { motion } from "framer-motion";
import { Crown, Loader2, Medal, Trophy, X } from "lucide-react";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { getDeviceId } from "@/lib/device";
import { useReward } from "@/context/RewardContext";

interface Row { device_id: string; display_name: string; total_earned: number; tokens: number }

export default function Leaderboard({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { totalEarned } = useReward();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [me, setMe] = useState("");
  const [name, setName] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!open) return;
    const id = getDeviceId();
    setMe(id);
    setLoading(true);
    Promise.all([
      supabase.from("player_profiles").select("device_id,display_name,total_earned,tokens").gt("total_earned", 0).order("total_earned", { ascending: false }).limit(50),
      supabase.from("player_profiles").select("display_name").eq("device_id", id).maybeSingle(),
    ]).then(([list, mine]) => {
      setRows((list.data ?? []) as Row[]);
      setName(mine.data?.display_name ?? "");
      setLoading(false);
    });
  }, [open, totalEarned]);

  const saveName = async () => {
    const clean = name.trim().slice(0, 32);
    if (!clean) return;
    await supabase.from("player_profiles").upsert({ device_id: me, display_name: clean, total_earned: totalEarned }, { onConflict: "device_id" });
    setRows((r) => r.map((x) => (x.device_id === me ? { ...x, display_name: clean } : x)));
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  if (!open) return null;
  const myRank = rows.findIndex((r) => r.device_id === me);

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-deep-earth/50 backdrop-blur-sm" />
      <motion.div initial={{ scale: 0.95, y: 20 }} animate={{ scale: 1, y: 0 }} onClick={(e) => e.stopPropagation()}
        className="relative bg-cream rounded-3xl shadow-card-warm border border-sand/50 w-full max-w-lg max-h-[90vh] overflow-hidden flex flex-col">
        <div className="bg-gradient-to-r from-pastel-amber/60 to-pastel-sage/50 px-5 py-4 border-b border-sand/50 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent-amber to-accent-coral flex items-center justify-center shadow-sticker"><Trophy size={20} className="text-white" /></div>
            <div>
              <h2 className="font-display text-lg font-bold text-deep-earth">Leaderboard</h2>
              <p className="text-xs text-muted-brown">{myRank >= 0 ? `You're #${myRank + 1}` : "Earn tokens to join the ranks"}</p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close leaderboard" className="text-muted-brown hover:text-deep-earth"><X size={18} /></button>
        </div>
        <div className="px-5 py-3 flex gap-2 border-b border-sand/30">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={32} placeholder="Your artist name"
            className="flex-1 bg-white/70 border border-sand/50 rounded-full px-3 py-1.5 text-sm text-deep-earth outline-none" aria-label="Your artist name" />
          <button onClick={saveName} className="text-xs font-semibold rounded-full px-4 py-1.5 bg-gradient-to-r from-accent-amber to-accent-coral text-white shadow-sticker">{saved ? "Saved" : "Save"}</button>
        </div>
        <div className="overflow-y-auto scroll-warm p-4 space-y-2">
          {loading && <div className="flex justify-center py-10 text-muted-brown"><Loader2 className="animate-spin" /></div>}
          {!loading && rows.length === 0 && <p className="text-center text-sm text-muted-brown py-10">No ranked artists yet — be the first!</p>}
          {rows.map((r, i) => {
            const mine = r.device_id === me;
            const Icon = i === 0 ? Crown : i < 3 ? Medal : null;
            return (
              <div key={r.device_id} className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 border ${mine ? "border-accent-amber bg-pastel-amber/40" : "border-sand/40 bg-white/60"}`}>
                <span className={`w-8 text-center font-display font-bold ${i < 3 ? "text-accent-amber-deep" : "text-muted-brown"}`}>
                  {Icon ? <Icon size={18} className="inline" /> : `#${i + 1}`}
                </span>
                <span className="flex-1 truncate font-semibold text-deep-earth text-sm">{r.display_name}{mine && " (you)"}</span>
                <span className="text-sm font-bold tabular-nums text-deep-earth">{r.total_earned}</span>
                <span className="text-[10px] text-muted-brown">earned</span>
              </div>
            );
          })}
        </div>
      </motion.div>
    </motion.div>
  );
}
