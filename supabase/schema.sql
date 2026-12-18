-- Supermarket Tycoon — online rooms schema (no-auth / invite-code model).
-- Run this in the Supabase SQL editor. Safe to re-run (idempotent).
-- Identity is a client-generated UUID stored in each player's browser;
-- the room invite code is the access control.

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null default 'Supermarket Battle',
  host_user_id uuid not null,
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'finished')),
  day integer not null default 1,
  market_event jsonb,
  game_state jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.room_players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null,
  display_name text not null,
  role text not null check (role in ('seller', 'buyer', 'cashier')),
  store_theme text,
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (room_id, user_id)
);

create table if not exists public.room_orders (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  buyer_user_id uuid not null,
  seller_user_id uuid not null,
  product_key text not null,
  quantity integer not null check (quantity > 0),
  unit_price integer not null check (unit_price >= 0),
  status text not null default 'open' check (status in ('open', 'accepted', 'rejected', 'fulfilled')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

alter table public.rooms enable row level security;
alter table public.room_players enable row level security;
alter table public.room_orders enable row level security;

-- Drop auth.users foreign keys if an older version of this schema created
-- them: identities are client-generated UUIDs, not auth users.
alter table public.rooms drop constraint if exists rooms_host_user_id_fkey;
alter table public.room_players drop constraint if exists room_players_user_id_fkey;
alter table public.room_orders drop constraint if exists room_orders_buyer_user_id_fkey;
alter table public.room_orders drop constraint if exists room_orders_seller_user_id_fkey;

-- Access to the game tables. The publishable key only grants low-privilege
-- roles; the invite code + in-app rules are the gate for a demo party game.

grant select, insert, update, delete on public.rooms to anon, authenticated;
grant select, insert, update, delete on public.room_players to anon, authenticated;
grant select, insert on public.room_orders to anon, authenticated;

drop policy if exists "rooms readable" on public.rooms;
drop policy if exists "rooms insertable" on public.rooms;
drop policy if exists "rooms updatable" on public.rooms;
drop policy if exists "rooms updatable by host" on public.rooms;
drop policy if exists "room players readable" on public.room_players;
drop policy if exists "room players readable by members" on public.room_players;
drop policy if exists "room players insertable" on public.room_players;
drop policy if exists "room players removable" on public.room_players;
drop policy if exists "room players self cleanup" on public.room_players;
drop policy if exists "orders readable" on public.room_orders;
drop policy if exists "orders readable by members" on public.room_orders;
drop policy if exists "orders insertable" on public.room_orders;
drop policy if exists "orders insertable by members" on public.room_orders;

create policy "rooms readable"
  on public.rooms for select to anon, authenticated
  using (true);

create policy "rooms insertable"
  on public.rooms for insert to anon, authenticated
  with check (true);

create policy "rooms updatable"
  on public.rooms for update to anon, authenticated
  using (true) with check (true);

create policy "room players readable"
  on public.room_players for select to anon, authenticated
  using (true);

create policy "room players insertable"
  on public.room_players for insert to anon, authenticated
  with check (true);

create policy "room players removable"
  on public.room_players for delete to anon, authenticated
  using (true);

create policy "orders readable"
  on public.room_orders for select to anon, authenticated
  using (true);

create policy "orders insertable"
  on public.room_orders for insert to anon, authenticated
  with check (true);

-- Realtime: broadcast the players + orders rows inside each room.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'room_players'
  ) then
    alter publication supabase_realtime add table public.room_players;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'room_orders'
  ) then
    alter publication supabase_realtime add table public.room_orders;
  end if;
end $$;
