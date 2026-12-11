-- Der Torästhet: Datenbank für Supabase
-- Einmal komplett im SQL Editor von Supabase ausführen.

create table if not exists public.experts (
  user_id uuid primary key references auth.users on delete cascade,
  name text not null
);

create table if not exists public.votes (
  goal_id bigint not null,
  match_id bigint not null,
  user_id uuid not null references public.experts(user_id) on delete cascade,
  score smallint not null check (score between 0 and 10),
  updated_at timestamptz not null default now(),
  primary key (goal_id, user_id)
);

create table if not exists public.videos (
  match_id bigint primary key,
  url text not null check (url ~ '^https://(www\.|m\.)?(youtube\.com|youtu\.be)/'),
  updated_by uuid default auth.uid()
);

create table if not exists public.clips (
  goal_id bigint primary key,
  seconds int not null check (seconds between 0 and 36000),
  updated_by uuid default auth.uid()
);

alter table public.experts enable row level security;
alter table public.votes enable row level security;
alter table public.videos enable row level security;
alter table public.clips enable row level security;

-- Hilfsfunktionen (laufen mit Rechten des Besitzers, damit die Regeln sich nicht selbst blockieren)
create or replace function public.is_expert() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.experts where user_id = auth.uid())
$$;

create or replace function public.goal_vote_count(gid bigint) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.votes where goal_id = gid
$$;

-- Wie viele Experten pro Tor schon abgestimmt haben (ohne die Noten zu verraten)
create or replace function public.vote_counts() returns table (goal_id bigint, n int)
language sql stable security definer set search_path = public as $$
  select v.goal_id, count(*)::int from public.votes v group by v.goal_id
$$;

grant execute on function public.vote_counts() to anon, authenticated;
grant execute on function public.is_expert() to anon, authenticated;
grant execute on function public.goal_vote_count(bigint) to anon, authenticated;

-- Regeln
drop policy if exists "experten lesen" on public.experts;
create policy "experten lesen" on public.experts for select to anon, authenticated using (true);

-- Noten: eigene immer, fremde erst wenn alle drei abgestimmt haben
drop policy if exists "noten lesen" on public.votes;
create policy "noten lesen" on public.votes for select to anon, authenticated
  using (user_id = auth.uid() or public.goal_vote_count(goal_id) >= 3);

drop policy if exists "noten eintragen" on public.votes;
create policy "noten eintragen" on public.votes for insert to authenticated
  with check (user_id = auth.uid() and public.is_expert());

drop policy if exists "noten aendern" on public.votes;
create policy "noten aendern" on public.votes for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_expert());

drop policy if exists "videos lesen" on public.videos;
create policy "videos lesen" on public.videos for select to anon, authenticated using (true);
drop policy if exists "videos eintragen" on public.videos;
create policy "videos eintragen" on public.videos for insert to authenticated with check (public.is_expert());
drop policy if exists "videos aendern" on public.videos;
create policy "videos aendern" on public.videos for update to authenticated using (public.is_expert()) with check (public.is_expert());

drop policy if exists "stellen lesen" on public.clips;
create policy "stellen lesen" on public.clips for select to anon, authenticated using (true);
drop policy if exists "stellen eintragen" on public.clips;
create policy "stellen eintragen" on public.clips for insert to authenticated with check (public.is_expert());
drop policy if exists "stellen aendern" on public.clips;
create policy "stellen aendern" on public.clips for update to authenticated using (public.is_expert()) with check (public.is_expert());

grant select on public.experts, public.votes, public.videos, public.clips to anon, authenticated;
grant insert, update on public.votes, public.videos, public.clips to authenticated;

-- ------------------------------------------------------------------
-- Danach: die drei Experten eintragen.
-- 1. In Supabase unter Authentication > Users drei Nutzer anlegen
--    ("Add user" > "Create new user", E-Mail + Passwort, "Auto Confirm User" anhaken).
-- 2. Diese drei Zeilen anpassen (E-Mail und Anzeigename) und ausführen:
--
-- insert into public.experts (user_id, name) select id, 'Chris'  from auth.users where email = 'chris@example.com';
-- insert into public.experts (user_id, name) select id, 'Name 2' from auth.users where email = 'freund1@example.com';
-- insert into public.experts (user_id, name) select id, 'Name 3' from auth.users where email = 'freund2@example.com';
