# Supermarket Tycoon — Business Game

Vite 8 + React 18 + plain CSS. A shop-management simulator: players run a
virtual store — buying supplies, pricing, serving customers, upgrading —
in a risk-free virtual economy.

## Commands

- `npm run dev` — dev server (add `-- --host` so other devices on the LAN can join)
- `npm run build` — production build to `dist/`

## Modes

- **SOLO** — run a store on this device.
- **MULTIPLAYER** — Supabase room: one player creates a room (6-char code),
  others join with the code from any device. Roles: `seller`, `cashier`.
  No login — each browser gets a `crypto.randomUUID()` identity.

## Roles

- **Seller** — buys supplies via the 🛒 cart panel (per-unit prices,
  capped by stockCap), cycles price tiers, serves the checkout queue, and
  UPGRADEs (STORE LV = 1 + expansions, raises stock capacity). HUD shows
  Cash, Stock, Active Customers, Sales/Costs/Net Profit ledger.
- **Cashier** — serves sellers' queues remotely.
- **Chat** — broadcast chat in the lobby and in-game (💬 dock, bottom-right).

## Online architecture

Host-authoritative over Supabase Realtime Broadcast:

- The host browser runs the customer simulation (`advanceStore` tick) and
  broadcasts `state-snapshot`; guests apply it read-only.
- Guests send `player-action` (`restock` with units, `cycle-price`,
  `expand`, `serve`); host applies via `applyGameAction`.
- `chat` broadcasts carry room chat.
- Roster lives in `room_players` (postgres_changes); orders persist to
  `room_orders`.

## Supabase setup

1. Run `supabase/schema.sql` in the project's SQL editor
   (idempotent: tables, grants for `anon`, open policies, realtime).
2. `.env.local`: `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`, restart dev.

## Files

- `src/App.jsx` — game logic + all UI components
- `src/lib/supabase.js` — client + local identity
- `src/lib/onlineGame.js` — room CRUD + realtime helpers
- `supabase/schema.sql` — tables, grants, policies, realtime publication
