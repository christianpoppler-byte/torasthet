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

-- ------------------------------------------------------------------
-- Fan-Noten und Besucherzähler (Dezember 2026)
-- Fans stimmen ohne Login ab: eine zufällige Geräte-ID pro Browser, eine Stimme pro Gerät und Tor.
-- Die Tabellen sind nur über die Funktionen erreichbar (RLS an, keine Policies).

create table if not exists public.community_votes (
  goal_id bigint not null,
  voter uuid not null,
  score smallint not null check (score between 0 and 10),
  updated_at timestamptz not null default now(),
  primary key (goal_id, voter)
);
alter table public.community_votes enable row level security;

create or replace function public.community_vote(p_goal bigint, p_voter uuid, p_score int)
returns void language sql security definer set search_path = public as $$
  insert into public.community_votes(goal_id, voter, score)
  values (p_goal, p_voter, p_score)
  on conflict (goal_id, voter) do update set score = excluded.score, updated_at = now();
$$;

create or replace function public.community_scores()
returns table(goal_id bigint, n int, avg numeric) language sql stable security definer set search_path = public as $$
  select c.goal_id, count(*)::int, round(avg(c.score), 2) from public.community_votes c group by c.goal_id
$$;

create or replace function public.my_community_votes(p_voter uuid)
returns table(goal_id bigint, score smallint) language sql stable security definer set search_path = public as $$
  select c.goal_id, c.score from public.community_votes c where c.voter = p_voter
$$;

create table if not exists public.site_visits (
  day date not null default (now() at time zone 'Europe/Berlin')::date,
  visitor uuid not null,
  views int not null default 1,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (day, visitor)
);
alter table public.site_visits enable row level security;

create or replace function public.log_visit(p_visitor uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.site_visits(day, visitor) values ((now() at time zone 'Europe/Berlin')::date, p_visitor)
  on conflict (day, visitor) do update set views = public.site_visits.views + 1, last_seen = now();
$$;

create or replace function public.visit_stats()
returns table(day date, besucher int, aufrufe int) language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_expert() then raise exception 'nur fuer Experten'; end if;
  return query select v.day, count(*)::int, sum(v.views)::int from public.site_visits v group by v.day order by v.day desc;
end $$;

revoke all on function public.community_vote(bigint, uuid, int) from public;
revoke all on function public.community_scores() from public;
revoke all on function public.my_community_votes(uuid) from public;
revoke all on function public.log_visit(uuid) from public;
revoke all on function public.visit_stats() from public, anon;
grant execute on function public.community_vote(bigint, uuid, int) to anon, authenticated;
grant execute on function public.community_scores() to anon, authenticated;
grant execute on function public.my_community_votes(uuid) to anon, authenticated;
grant execute on function public.log_visit(uuid) to anon, authenticated;
grant execute on function public.visit_stats() to authenticated;

-- Besucher im SQL Editor ansehen:
-- select day, count(*) as besucher, sum(views) as aufrufe from public.site_visits group by day order by day desc;

-- ------------------------------------------------------------------
-- Community-Konten mit Benutzername (Dezember 2026)
-- Wer will, registriert sich mit Benutzername und Passwort und hat seine Community-Noten auf jedem Gerät.
-- Die Tabelle ist nur über die Funktionen erreichbar (RLS an, keine Policies). Passwörter liegen nur als bcrypt-Hash vor.

create table if not exists public.community_users (
  id uuid primary key,
  username text not null,
  pw_hash text not null,
  created_at timestamptz not null default now(),
  failed int not null default 0,
  locked_until timestamptz
);
create unique index if not exists community_users_username_lower on public.community_users (lower(username));
alter table public.community_users enable row level security;

create or replace function public.community_register(p_username text, p_password text, p_device uuid)
returns table(id uuid, username text) language plpgsql security definer set search_path = public, extensions as $$
declare u text := btrim(coalesce(p_username,'')); new_id uuid;
begin
  if u !~ '^[A-Za-z0-9ÄÖÜäöüß_.-]{3,20}$' then raise exception 'name_invalid'; end if;
  if length(coalesce(p_password,'')) < 6 then raise exception 'pw_short'; end if;
  if exists (select 1 from public.community_users c where lower(c.username) = lower(u)) then raise exception 'name_taken'; end if;
  -- Die Geräte-ID wird zur Konto-ID, damit bisherige Community-Noten dieses Geräts erhalten bleiben
  if p_device is not null and not exists (select 1 from public.community_users c where c.id = p_device) then new_id := p_device; else new_id := gen_random_uuid(); end if;
  insert into public.community_users(id, username, pw_hash) values (new_id, u, crypt(p_password, gen_salt('bf', 8)));
  return query select new_id, u;
end $$;

create or replace function public.community_login(p_username text, p_password text)
returns table(id uuid, username text) language plpgsql security definer set search_path = public, extensions as $$
declare r public.community_users;
begin
  select * into r from public.community_users c where lower(c.username) = lower(btrim(coalesce(p_username,'')));
  if r.id is null then raise exception 'login_failed'; end if;
  if r.locked_until is not null and r.locked_until > now() then raise exception 'locked'; end if;
  if r.pw_hash <> crypt(coalesce(p_password,''), r.pw_hash) then
    update public.community_users c set failed = case when c.failed >= 4 then 0 else c.failed + 1 end,
      locked_until = case when c.failed >= 4 then now() + interval '5 minutes' else c.locked_until end where c.id = r.id;
    return; -- leere Antwort = falsches Passwort (Fehlversuch bleibt gespeichert)
  end if;
  update public.community_users c set failed = 0, locked_until = null where c.id = r.id;
  return query select r.id, r.username;
end $$;

revoke all on function public.community_register(text, text, uuid) from public;
revoke all on function public.community_login(text, text) from public;
grant execute on function public.community_register(text, text, uuid) to anon, authenticated;
grant execute on function public.community_login(text, text) to anon, authenticated;

-- ------------------------------------------------------------------
-- Anmeldung mit Ablaufdatum, Abstimmen nur mit Konto (Dezember 2026)
-- Der Browser bekommt einen zufälligen Schlüssel (30 Tage gültig), gespeichert wird nur dessen Hash.
-- Ersetzt community_register/community_login von oben (die sind für anon/authenticated gesperrt).

create table if not exists public.community_sessions (
  token_hash bytea primary key,
  user_id uuid not null references public.community_users(id) on delete cascade,
  expires_at timestamptz not null
);
create index if not exists community_sessions_user on public.community_sessions(user_id);
alter table public.community_sessions enable row level security;
-- Funktionen: _community_new_session, _community_user (intern), community_signup, community_signin,
-- community_me, community_logout, community_vote_auth, my_community_votes_auth.
-- Vollständiger Code: Supabase-Migration "community_sessions" (siehe Database > Migrations).
-- Gast-Abstimmen abschalten:
-- revoke execute on function public.community_vote(bigint, uuid, int) from anon, authenticated;

-- Passwort ändern (Community): community_change_password(p_token, p_old, p_new)
-- prüft das alte Passwort, setzt das neue und beendet alle anderen Anmeldungen des Kontos.

-- Community-Konten für Experten: community_user_stats() liefert Benutzername, Registrierung und Zahl der Noten
-- (nur angemeldete Experten, sonst Fehler 'nur fuer Experten').

-- Kommentare unter Toren (Dezember 2026): Tabelle goal_comments, nur über Funktionen erreichbar.
-- comment_counts(), goal_comments_list(p_goal, p_token), comment_add(p_goal, p_body, p_token), comment_delete(p_id, p_token).
-- Schreiben: angemeldete Experten oder Community-Konten (max. 10 Kommentare in 10 Minuten, je 500 Zeichen).
-- Löschen: eigene Kommentare, Experten dürfen alle löschen.
-- Bearbeiten: nur eigene Kommentare, über comment_edit(p_id, p_body, p_token). Der Beleidigungsfilter gilt auch hier.

-- Sperrliste für Benutzernamen (Dezember 2026): _username_blocked(name) sperrt rechtsextreme Codes
-- (z. B. 88, 18, 1488, HH, SS) und Begriffe. community_signup meldet dann 'name_blocked'.

-- Beleidigungsfilter für Kommentare (Dezember 2026): _comment_blocked(text) normalisiert Schreibweisen
-- (Ziffern statt Buchstaben, Umlaute, wiederholte Buchstaben, Trennzeichen) und prüft gegen eine Wortliste.
-- comment_add meldet dann 'body_blocked'.

-- ------------------------------------------------------------------
-- Bewertung pro Spiel bestätigen (Dezember 2026)
-- Ein Experte sieht die Noten der anderen für ein Spiel erst, wenn er seine eigenen bestätigt hat.
-- Danach sind seine Noten für dieses Spiel fest.
create table if not exists public.confirmations (
  match_id bigint not null,
  user_id uuid not null references public.experts(user_id) on delete cascade,
  confirmed_at timestamptz not null default now(),
  primary key (match_id, user_id)
);
alter table public.confirmations enable row level security;
drop policy if exists "bestaetigungen lesen" on public.confirmations;
create policy "bestaetigungen lesen" on public.confirmations for select to anon, authenticated using (true);
drop policy if exists "bestaetigen" on public.confirmations;
create policy "bestaetigen" on public.confirmations for insert to authenticated
  with check (user_id = auth.uid() and public.is_expert());
grant select on public.confirmations to anon, authenticated;
grant insert on public.confirmations to authenticated;

create or replace function public.has_confirmed(mid bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.confirmations where match_id = mid and user_id = auth.uid())
$$;
grant execute on function public.has_confirmed(bigint) to anon, authenticated;

-- Fremde Noten: für Experten erst nach eigener Bestätigung des Spiels
drop policy if exists "noten lesen" on public.votes;
create policy "noten lesen" on public.votes for select to anon, authenticated
  using (user_id = auth.uid() or (public.goal_vote_count(goal_id) >= 3 and (not public.is_expert() or public.has_confirmed(match_id))));

-- Nach dem Bestätigen sind die eigenen Noten für das Spiel fest
drop policy if exists "noten eintragen" on public.votes;
create policy "noten eintragen" on public.votes for insert to authenticated
  with check (user_id = auth.uid() and public.is_expert() and not public.has_confirmed(match_id));
drop policy if exists "noten aendern" on public.votes;
create policy "noten aendern" on public.votes for update to authenticated
  using (user_id = auth.uid() and not public.has_confirmed(match_id))
  with check (user_id = auth.uid() and public.is_expert() and not public.has_confirmed(match_id));
-- provisional_scores (vorläufiger Schnitt) liefert Experten nur Spiele, die sie bestätigt haben.

-- ------------------------------------------------------------------
-- Eigene Kommentare bearbeiten (Dezember 2026)
alter table public.goal_comments add column if not exists edited_at timestamptz;

create or replace function public.comment_edit(p_id bigint, p_body text, p_token text default null)
returns void language plpgsql security definer set search_path = public as $$
declare b text := btrim(coalesce(p_body,'')); cu uuid; eu uuid;
begin
  if public.is_expert() then eu := auth.uid(); else cu := public._community_user(p_token); end if;
  if eu is null and cu is null then raise exception 'not_logged_in'; end if;
  if char_length(b) < 1 or char_length(b) > 500 then raise exception 'body_invalid'; end if;
  if public._comment_blocked(b) then raise exception 'body_blocked'; end if;
  update public.goal_comments c set body = b, edited_at = now()
    where c.id = p_id and ((eu is not null and c.expert_user = eu) or (cu is not null and c.community_user = cu));
  if not found then raise exception 'not_allowed'; end if;
end $$;
revoke all on function public.comment_edit(bigint, text, text) from public;
grant execute on function public.comment_edit(bigint, text, text) to anon, authenticated;

drop function if exists public.goal_comments_list(bigint, text);
create function public.goal_comments_list(p_goal bigint, p_token text default null)
returns table(id bigint, name text, is_expert boolean, body text, created_at timestamptz, own boolean, edited_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, coalesce(e.name, u.username, 'Unbekannt'), c.expert_user is not null, c.body, c.created_at,
    coalesce((c.expert_user is not null and c.expert_user = auth.uid()) or (c.community_user is not null and c.community_user = public._community_user(p_token)), false),
    c.edited_at
  from public.goal_comments c
  left join public.experts e on e.user_id = c.expert_user
  left join public.community_users u on u.id = c.community_user
  where c.goal_id = p_goal order by c.created_at
$$;
revoke all on function public.goal_comments_list(bigint, text) from public;
grant execute on function public.goal_comments_list(bigint, text) to anon, authenticated;

-- ------------------------------------------------------------------
-- Spiel einloggen (Dezember 2026), ersetzt das Bestätigen pro Experte
-- Der Experte, der als Letzter abstimmt, loggt das Spiel ein. Bis dahin können alle ihre Noten ändern,
-- danach sind sie fest und die einzelnen Noten für alle sichtbar.
create table if not exists public.match_locks (
  match_id bigint primary key,
  user_id uuid not null references public.experts(user_id) on delete cascade,
  locked_at timestamptz not null default now()
);
alter table public.match_locks enable row level security;
create policy "einloggen lesen" on public.match_locks for select to anon, authenticated using (true);
create policy "einloggen" on public.match_locks for insert to authenticated with check (user_id = auth.uid() and public.is_expert());
grant select on public.match_locks to anon, authenticated;
grant insert on public.match_locks to authenticated;
-- is_locked(mid), match_last_voter(): wer pro Spiel als Letzter seine erste Note abgegeben hat (votes.created_at).
-- Der letzte Experte sieht in der App bis zum Einloggen keinen Schnitt.
-- votes: fremde Noten erst nach dem Einloggen lesbar, eintragen/ändern nur vorher.
-- provisional_scores: Experten bekommen den Schnitt nur für Tore, die sie selbst bewertet haben.

-- ------------------------------------------------------------------
-- Spiel bestätigen (Dezember 2026), ersetzt das Einloggen durch den letzten Experten
create table if not exists public.match_confirms (
  match_id bigint not null,
  user_id uuid not null references public.experts(user_id) on delete cascade,
  confirmed_at timestamptz not null default now(),
  primary key (match_id, user_id)
);
alter table public.match_confirms enable row level security;
drop policy if exists "spiel bestaetigungen lesen" on public.match_confirms;
create policy "spiel bestaetigungen lesen" on public.match_confirms for select to anon, authenticated using (true);
drop policy if exists "spiel bestaetigen" on public.match_confirms;
create policy "spiel bestaetigen" on public.match_confirms for insert to authenticated
  with check (user_id = auth.uid() and public.is_expert() and not public.is_locked(match_id)
    and exists (select 1 from public.votes v where v.match_id = match_confirms.match_id and v.user_id = auth.uid()));
grant select on public.match_confirms to anon, authenticated;
grant insert on public.match_confirms to authenticated;

create or replace function public.i_confirmed(mid bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.match_confirms where match_id = mid and user_id = auth.uid())
$$;
grant execute on function public.i_confirmed(bigint) to anon, authenticated;

create or replace function public._match_confirm_lock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.match_confirms c join public.experts e on e.user_id = c.user_id where c.match_id = new.match_id)
     >= (select count(*) from public.experts) then
    insert into public.match_locks(match_id, user_id) values (new.match_id, new.user_id) on conflict (match_id) do nothing;
  end if;
  return new;
end $$;
revoke all on function public._match_confirm_lock() from public, anon, authenticated;
drop trigger if exists match_confirm_lock on public.match_confirms;
create trigger match_confirm_lock after insert on public.match_confirms for each row execute function public._match_confirm_lock();

drop policy if exists "einloggen" on public.match_locks;
revoke insert on public.match_locks from authenticated;

drop policy if exists "noten eintragen" on public.votes;
create policy "noten eintragen" on public.votes for insert to authenticated
  with check (user_id = auth.uid() and public.is_expert() and not public.is_locked(match_id) and not public.i_confirmed(match_id));
drop policy if exists "noten aendern" on public.votes;
create policy "noten aendern" on public.votes for update to authenticated
  using (user_id = auth.uid() and not public.is_locked(match_id) and not public.i_confirmed(match_id))
  with check (user_id = auth.uid() and public.is_expert() and not public.is_locked(match_id) and not public.i_confirmed(match_id));
