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

-- Admin/moderation fields. `role` is the ONLY admin signal (see is_admin());
-- browser metadata/localStorage must never be trusted for privilege.
alter table public.profiles add column if not exists role text not null default 'user';
alter table public.profiles add column if not exists is_disabled boolean not null default false;
alter table public.profiles add column if not exists disabled_at timestamptz;
alter table public.profiles add column if not exists disabled_reason text;
alter table public.profiles add column if not exists updated_at timestamptz not null default now();

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_role_check'
  ) then
    alter table public.profiles
      add constraint profiles_role_check check (role in ('user', 'admin'));
  end if;
end $$;

-- Usernames are login ids: store/compare them case-insensitively.
create unique index if not exists profiles_username_lower_idx
  on public.profiles (lower(username));
create index if not exists profiles_role_idx on public.profiles (role, is_disabled);

-- Privilege helper used by RLS. Reads the caller's profile row only.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and is_disabled is false
  );
$$;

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

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch
  before update on public.profiles
  for each row execute function public.touch_updated_at();

-- --------------------------------------------------------------------- RLS
alter table public.profiles enable row level security;
alter table public.matches enable row level security;
alter table public.invites enable row level security;

-- Demo-grade policies: link guests (possibly signed out, shown as "unknown")
-- must be able to read/join a match, and invitees must read their inbox.
-- Tighten these (participant-only checks via auth.uid()) before any real launch.
-- Profiles: signed-in users can read non-disabled profiles (needed for user
-- search/chat); admins can read everything. Users insert/update only their
-- own row and cannot change role/is_disabled themselves; admins manage
-- other users through the Admin page.
drop policy if exists profiles_select_all on public.profiles;
drop policy if exists profiles_select_readable on public.profiles;
create policy profiles_select_readable on public.profiles
  for select to authenticated
  using (is_disabled is false or id = auth.uid() or public.is_admin());

drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
  for insert to authenticated
  with check (id = auth.uid() and role = 'user' and is_disabled is false);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (
    id = auth.uid()
    and role = (select role from public.profiles p where p.id = auth.uid())
    and is_disabled = (select is_disabled from public.profiles p where p.id = auth.uid())
  );

drop policy if exists profiles_update_admin on public.profiles;
create policy profiles_update_admin on public.profiles
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists profiles_delete_admin on public.profiles;
create policy profiles_delete_admin on public.profiles
  for delete to authenticated
  using (public.is_admin() and id <> auth.uid());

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
-- Retained 1-1/group-envelope chat between signed-in players.
--
-- Retention model (Vietnam SaaS baseline, Luật An ninh mạng 116/2025 +
-- Nghị định 333/2026; Luật Bảo vệ dữ liệu cá nhân 91/2025 + Nghị định
-- 356/2025):
--   * Chat content and account data are NOT auto-deleted by age. There is no
--     24-hour TTL, purge trigger or scheduled hard-delete for chat rows.
--   * Data subject to in-country storage duties is kept at least 24 months
--     from when a lawful preservation/storage request is received, where such
--     a request applies. Deletion happens only under an approved legal/user
--     process (valid erasure request, violation handling, or end of a lawful
--     retention duty), never merely because a message turned 24 hours old.
--   * System/access logs kept for investigation are retained at least
--     12 months (see access_logs.retention_until below).
--   * `expires_at` is legacy-compatible only: existing projects may already
--     have the column (formerly NOT NULL with a 24h default). It is made
--     nullable and ignored by the app; a future migration may drop it after
--     all clients have upgraded.
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null,
  sender_username text not null,
  recipient_id uuid not null,
  recipient_username text not null,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  expires_at timestamptz
);

-- Compatibility for projects created with the old 24h-expiry schema.
alter table public.chat_messages alter column expires_at drop not null;
alter table public.chat_messages alter column expires_at drop default;
comment on column public.chat_messages.expires_at is
  'Legacy only. Retained chat has no time-based expiry; ignore this column.';

create index if not exists chat_messages_sender_idx on public.chat_messages (sender_id, created_at desc);
create index if not exists chat_messages_recipient_idx on public.chat_messages (recipient_id, created_at desc);

alter table public.chat_messages enable row level security;

-- Only the two participants can read a message; only the sender can write it.
-- There is intentionally no participant DELETE policy for content: erasure is
-- an operator/legal process (export/delete request workflow), not a client
-- self-service hard delete that could destroy the other party's record.
drop policy if exists chat_messages_select_participant on public.chat_messages;
create policy chat_messages_select_participant on public.chat_messages
  for select to authenticated
  using (auth.uid() = sender_id or auth.uid() = recipient_id);

drop policy if exists chat_messages_insert_own on public.chat_messages;
create policy chat_messages_insert_own on public.chat_messages
  for insert to authenticated
  with check (auth.uid() = sender_id);

drop policy if exists chat_messages_delete_participant on public.chat_messages;

-- Admin moderation: admins may read/search all retained messages and delete
-- violating rows from the Admin page. Regular users keep participant-only
-- access above and still cannot hard-delete content themselves.
drop policy if exists chat_messages_select_admin on public.chat_messages;
create policy chat_messages_select_admin on public.chat_messages
  for select to authenticated
  using (public.is_admin());

drop policy if exists chat_messages_delete_admin on public.chat_messages;
create policy chat_messages_delete_admin on public.chat_messages
  for delete to authenticated
  using (public.is_admin());

alter table public.chat_messages replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.chat_messages;
exception
  when duplicate_object then null;
end $$;

-- ------------------------------------------------------------- access logs
-- Append-only security/audit log for account and data-rights events.
-- Retention: at least 12 months (Nghị định 333/2026 Điều 20). Rows are
-- readable only by service_role (operator/maintenance access), never by anon
-- or ordinary authenticated clients. Writes from the browser use the
-- authenticated user context and are constrained to the caller's own id.
create table if not exists public.access_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  username text,
  event_type text not null check (char_length(event_type) between 1 and 80),
  ip_address text,
  user_agent text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  retention_until timestamptz not null default (now() + interval '12 months')
);

create index if not exists access_logs_user_idx on public.access_logs (user_id, created_at desc);
create index if not exists access_logs_retention_idx on public.access_logs (retention_until);

alter table public.access_logs enable row level security;

drop policy if exists access_logs_insert_own on public.access_logs;
create policy access_logs_insert_own on public.access_logs
  for insert to authenticated
  with check (user_id is null or user_id = auth.uid());

drop policy if exists access_logs_select_service_role on public.access_logs;
create policy access_logs_select_service_role on public.access_logs
  for select to service_role
  using (true);

-- Operator helper: export one data subject's own retained direct messages.
-- Run with service_role credentials only; never expose as a public RPC.
create or replace function public.export_user_chat_messages(target_user_id uuid)
returns table (
  id uuid,
  sender_id uuid,
  sender_username text,
  recipient_id uuid,
  recipient_username text,
  body text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    m.id,
    m.sender_id,
    m.sender_username,
    m.recipient_id,
    m.recipient_username,
    m.body,
    m.created_at
  from public.chat_messages m
  where m.sender_id = target_user_id or m.recipient_id = target_user_id
  order by m.created_at asc;
$$;

-- Retained-data cleanup is deliberately NOT scheduled here. Removing chat
-- content must follow a documented legal/user-request process and be logged;
-- only access_logs become eligible for disposal after retention_until.
