import { useState, useEffect, useCallback } from "react";
import { supabase, ARTWORKS_BUCKET } from "@/lib/supabase";
import type { SkillLevel, CritiquePin } from "@/lib/scoring";
import { isVideoFile } from "@/lib/image-utils";
import type { Json } from "@/integrations/supabase/types";

const SIGNED_URL_TTL = 60 * 60 * 24 * 7;

async function withSignedUrl(row: PortfolioEntry): Promise<PortfolioEntry> {
  const { data } = await supabase.storage
    .from(ARTWORKS_BUCKET)
    .createSignedUrl(row.image_path, SIGNED_URL_TTL);
  return data?.signedUrl ? { ...row, image_url: data.signedUrl } : row;
}

export interface PortfolioEntry {
  id: string;
  image_url: string;
  image_path: string;
  skill_level: SkillLevel;
  tokens_earned: number;
  feedback: string;
  critique_pins: CritiquePin[];
  medium: string;
  medium_match: boolean;
  is_analog: boolean;
  experimentation_level: "high" | "medium" | "low";
  media_type?: string;
  created_at: string;
}

export interface NewPortfolioEntry {
  file: File;
  skillLevel: SkillLevel;
  tokensEarned: number;
  feedback: string;
  critiquePins: CritiquePin[];
  medium: string;
  mediumMatch: boolean;
  isAnalog: boolean;
  experimentationLevel: "high" | "medium" | "low";
}

export function usePortfolio() {
  const [entries, setEntries] = useState<PortfolioEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchEntries = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: fetchError } = await supabase
        .from("portfolio_entries")
        .select("*")
        .order("created_at", { ascending: false });
      if (fetchError) throw fetchError;
      const rows = (data ?? []) as unknown as PortfolioEntry[];
      setEntries(await Promise.all(rows.map(withSignedUrl)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load portfolio");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchEntries();
  }, [fetchEntries]);

  const addEntry = useCallback(
    async (entry: NewPortfolioEntry): Promise<PortfolioEntry | null> => {
      try {
        const fileName = `${Date.now()}-${entry.file.name.replace(/[^a-zA-Z0-9.-]/g, "_")}`;
        const filePath = `uploads/${fileName}`;

        const { error: uploadError } = await supabase.storage
          .from(ARTWORKS_BUCKET)
          .upload(filePath, entry.file, { cacheControl: "3600", upsert: false });
        if (uploadError) throw uploadError;

        const { data: urlData } = await supabase.storage
          .from(ARTWORKS_BUCKET)
          .createSignedUrl(filePath, SIGNED_URL_TTL);

        const { data, error: insertError } = await supabase
          .from("portfolio_entries")
          .insert({
            image_url: urlData?.signedUrl ?? "",
            image_path: filePath,
            skill_level: entry.skillLevel,
            tokens_earned: entry.tokensEarned,
            feedback: entry.feedback,
            critique_pins: entry.critiquePins as unknown as NonNullable<Json>,
            medium: entry.medium,
            medium_match: entry.mediumMatch,
            is_analog: entry.isAnalog,
            experimentation_level: entry.experimentationLevel,
            media_type: isVideoFile(entry.file) ? "video" : "image",
          })
          .select()
          .single();

        if (insertError) throw insertError;

        const newEntry = data as unknown as PortfolioEntry;
        setEntries((prev) => [newEntry, ...prev]);
        return newEntry;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to save artwork to portfolio");
        return null;
      }
    },
    []
  );

  const deleteEntry = useCallback(async (id: string): Promise<boolean> => {
    try {
      const entry = entries.find((e) => e.id === id);
      if (entry) {
        await supabase.storage.from(ARTWORKS_BUCKET).remove([entry.image_path]);
      }
      const { error: deleteError } = await supabase
        .from("portfolio_entries")
        .delete()
        .eq("id", id);
      if (deleteError) throw deleteError;
      setEntries((prev) => prev.filter((e) => e.id !== id));
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete portfolio entry");
      return false;
    }
  }, [entries]);

  return { entries, loading, error, addEntry, deleteEntry, refetch: fetchEntries };
}
