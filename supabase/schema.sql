-- ORZ Games multiplayer schema
-- Run this once in the Supabase SQL Editor (Dashboard -> SQL Editor -> New query).
-- Accounts use a derived internal email (username@orz.games); users only ever
-- see/eneter a username + password in the app.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- profiles
create table if not exists public.profiles (
  id uuid primary key,
  username text not null unique,
  display_name text,
  created_at timestamptz not null default now()
);

-- For projects created before display names or avatars existed:
alter table public.profiles add column if not exists display_name text;
alter table public.profiles add column if not exists avatar_url text;

-- ----------------------------------------------------------------- matches
create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  game_id text not null,
  host_user_id uuid,
  host_username text not null default 'unknown',
  guest_user_id uuid,
  guest_username text,
  status text not null default 'waiting'
    check (status in ('waiting', 'playing', 'finished', 'abandoned')),
  state jsonb not null default '{}'::jsonb,
  turn_user_id uuid,
  winner_user_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------- invites
create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  game_id text not null,
  from_user_id uuid,
  from_username text not null default 'unknown',
  to_user_id uuid,
  to_username text,
  kind text not null check (kind in ('username', 'link')),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  match_id uuid references public.matches (id) on delete set null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists invites_to_user_idx on public.invites (to_user_id, status);
create index if not exists invites_to_username_idx on public.invites (to_username, status);
create index if not exists matches_status_idx on public.matches (status, created_at desc);

-- ------------------------------------------------------------- updated_at
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists matches_touch on public.matches;
create trigger matches_touch
  before update on public.matches
  for each row execute function public.touch_updated_at();

-- --------------------------------------------------------------------- RLS
alter table public.profiles enable row level security;
alter table public.matches enable row level security;
alter table public.invites enable row level security;

-- Demo-grade policies: link guests (possibly signed out, shown as "unknown")
-- must be able to read/join a match, and invitees must read their inbox.
-- Tighten these (participant-only checks via auth.uid()) before any real launch.
drop policy if exists profiles_select_all on public.profiles;
create policy profiles_select_all on public.profiles
  for select to anon, authenticated using (true);

drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
  for insert to authenticated with check (id = auth.uid());

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists matches_select_all on public.matches;
create policy matches_select_all on public.matches
  for select to anon, authenticated using (true);

drop policy if exists matches_insert_all on public.matches;
create policy matches_insert_all on public.matches
  for insert to anon, authenticated with check (true);

drop policy if exists matches_update_all on public.matches;
create policy matches_update_all on public.matches
  for update to anon, authenticated using (true) with check (true);

drop policy if exists invites_select_all on public.invites;
create policy invites_select_all on public.invites
  for select to anon, authenticated using (true);

drop policy if exists invites_insert_all on public.invites;
create policy invites_insert_all on public.invites
  for insert to anon, authenticated with check (true);

drop policy if exists invites_update_all on public.invites;
create policy invites_update_all on public.invites
  for update to anon, authenticated using (true) with check (true);

-- --------------------------------------------------------------- Realtime
alter table public.matches replica identity full;
alter table public.invites replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.matches;
exception
  when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.invites;
exception
  when duplicate_object then null;
end $$;

-- ------------------------------------------------------------------- chat
-- 1v1 chat between signed-in players. Every row carries an expires_at so the
-- content is permanently removed 24 hours after it was sent (see cleanup job).
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null,
  sender_username text not null,
  recipient_id uuid not null,
  recipient_username text not null,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);

create index if not exists chat_messages_sender_idx on public.chat_messages (sender_id, created_at desc);
create index if not exists chat_messages_recipient_idx on public.chat_messages (recipient_id, created_at desc);
create index if not exists chat_messages_expires_idx on public.chat_messages (expires_at);

-- Fallback retention sweep: every new message first removes anything past 24h,
-- so the table stays clean even when pg_cron is unavailable.
create or replace function public.purge_expired_chat_messages()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.chat_messages where expires_at < now();
  return new;
end;
$$;

drop trigger if exists chat_messages_purge_expired on public.chat_messages;
create trigger chat_messages_purge_expired
  before insert on public.chat_messages
  for each row execute function public.purge_expired_chat_messages();

alter table public.chat_messages enable row level security;

-- Only the two participants can read or delete a message; only the sender can
-- write it, and it can never live longer than 24 hours.
drop policy if exists chat_messages_select_participant on public.chat_messages;
create policy chat_messages_select_participant on public.chat_messages
  for select to authenticated
  using (auth.uid() = sender_id or auth.uid() = recipient_id);

drop policy if exists chat_messages_insert_own on public.chat_messages;
create policy chat_messages_insert_own on public.chat_messages
  for insert to authenticated
  with check (
    auth.uid() = sender_id
    and expires_at <= now() + interval '24 hours' + interval '1 minute'
  );

drop policy if exists chat_messages_delete_participant on public.chat_messages;
create policy chat_messages_delete_participant on public.chat_messages
  for delete to authenticated
  using (auth.uid() = sender_id or auth.uid() = recipient_id);

alter table public.chat_messages replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.chat_messages;
exception
  when duplicate_object then null;
end $$;

-- Hard-delete everything past its 24h window.
create or replace function public.delete_expired_chat_messages()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  removed integer;
begin
  delete from public.chat_messages where expires_at < now();
  get diagnostics removed = row_count;
  return removed;
end;
$$;

-- Best-effort scheduled cleanup (every 10 minutes). If pg_cron is not enabled
-- on this project the block is skipped; rows are still hidden from the app
-- after 24h and the client also prunes its local fallback store.
do $$
begin
  create extension if not exists pg_cron;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.unschedule('orz-chat-24h-cleanup');
    exception
      when others then null;
    end;
    perform cron.schedule(
      'orz-chat-24h-cleanup',
      '*/10 * * * *',
      'select public.delete_expired_chat_messages();'
    );
  end if;
exception
  when others then
    raise notice 'pg_cron unavailable; chat rows expire logically after 24h.';
end $$;
