<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Shop catalog lives in the `shop_products` table, not code; add items with data inserts. Why: catalog must scale to hundreds of items.
- Without accounts, progress is keyed by a per-browser device id (`src/lib/device.ts`) and backed up to `player_profiles`; localStorage is a cache. Why: browser storage alone was getting wiped.
- Context providers must gate localStorage writes on a `useState` hydration flag, never a ref set in the load effect. Why: the ref pattern saved defaults over stored data on every load.
- AI lesson generation lives in `src/routes/api/lessons.ts` using the AI Gateway SDK; finished videos are uploaded to app storage and lesson metadata is cached locally. Why: AI keys stay server-side and completed videos remain playable after the provider's temporary copy expires.
