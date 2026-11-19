CREATE TABLE public.shop_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  cost integer NOT NULL DEFAULT 0,
  category text NOT NULL,
  medium text NOT NULL DEFAULT 'visual',
  kind text NOT NULL DEFAULT 'item',
  icon text NOT NULL DEFAULT 'Sparkles',
  accent text NOT NULL DEFAULT 'from-amber-400 to-orange-600',
  rarity text NOT NULL DEFAULT 'common',
  badge text,
  featured boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX shop_products_category_idx ON public.shop_products(category);
CREATE INDEX shop_products_cost_idx ON public.shop_products(cost);
GRANT SELECT ON public.shop_products TO anon, authenticated;
GRANT ALL ON public.shop_products TO service_role;
ALTER TABLE public.shop_products ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can browse the shop" ON public.shop_products FOR SELECT USING (true);