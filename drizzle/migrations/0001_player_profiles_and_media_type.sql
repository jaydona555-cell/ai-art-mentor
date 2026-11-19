CREATE TABLE public.player_profiles (
  device_id text PRIMARY KEY,
  display_name text NOT NULL DEFAULT 'Anonymous Artist',
  tokens integer NOT NULL DEFAULT 0,
  total_earned integer NOT NULL DEFAULT 0,
  submissions integer NOT NULL DEFAULT 0,
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX player_profiles_total_idx ON public.player_profiles(total_earned DESC);
GRANT SELECT, INSERT, UPDATE ON public.player_profiles TO anon, authenticated;
GRANT ALL ON public.player_profiles TO service_role;
ALTER TABLE public.player_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can view profiles" ON public.player_profiles FOR SELECT USING (true);
CREATE POLICY "Anyone can create a profile" ON public.player_profiles FOR INSERT WITH CHECK (true);
CREATE POLICY "Anyone can update a profile" ON public.player_profiles FOR UPDATE USING (true) WITH CHECK (true);
ALTER TABLE public.portfolio_entries ADD COLUMN media_type text NOT NULL DEFAULT 'image';