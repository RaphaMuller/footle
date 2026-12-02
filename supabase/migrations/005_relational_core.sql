-- Phase 1: Relational core organized by data mutability (T0-T3)
-- Additive and idempotent migration. Does not drop legacy columns on public.players.

-- 1. T0: Countries (continent lives on countries instead of repeating on every player)
alter table public.countries
  add column if not exists continent text;

-- 2. T1/T2: Leagues metadata + league <-> game_mode mapping
alter table public.leagues
  add column if not exists country_code text references public.countries(code),
  add column if not exists is_big_five boolean not null default false,
  add column if not exists tier smallint not null default 1;

create table if not exists public.league_game_modes (
  league_id integer not null references public.leagues(id) on delete cascade,
  game_mode_slug text not null references public.game_modes(slug) on delete cascade,
  primary key (league_id, game_mode_slug)
);

-- 3. T1/T2: Clubs normalized links (slug, country, current league)
alter table public.clubs
  add column if not exists slug text,
  add column if not exists country_code text references public.countries(code),
  add column if not exists current_league_id integer references public.leagues(id),
  add column if not exists is_national_team boolean not null default false;

create unique index if not exists idx_clubs_slug_unique
  on public.clubs (slug)
  where slug is not null;

create index if not exists idx_clubs_current_league_id
  on public.clubs (current_league_id);

-- 4. T0: Closed catalog of tactical positions
create table if not exists public.positions (
  code text primary key,
  primary_group text not null check (
    primary_group in ('Goleiro', 'Defensor', 'Meio-campista', 'Atacante')
  ),
  label_pt text not null unique
);

insert into public.positions (code, primary_group, label_pt) values
  ('GK',  'Goleiro',       'Goleiro'),
  ('DEF', 'Defensor',      'Defensor'),
  ('CB',  'Defensor',      'Zagueiro'),
  ('LB',  'Defensor',      'Lateral-esquerdo'),
  ('RB',  'Defensor',      'Lateral-direito'),
  ('MID', 'Meio-campista', 'Meio-campista'),
  ('CDM', 'Meio-campista', 'Volante'),
  ('CM',  'Meio-campista', 'Meia Central'),
  ('CAM', 'Meio-campista', 'Meia Ofensivo'),
  ('FWD', 'Atacante',      'Atacante'),
  ('LW',  'Atacante',      'Ponta-esquerda'),
  ('RW',  'Atacante',      'Ponta-direita'),
  ('W',   'Atacante',      'Ponta'),
  ('SS',  'Atacante',      'Segundo Atacante'),
  ('ST',  'Atacante',      'Centroavante')
on conflict (code) do nothing;

-- 5. T0: Multi-provider external ID bridge (Wikidata, FotMob, API-Football, etc.)
create table if not exists public.entity_external_ids (
  id bigserial primary key,
  entity_type text not null check (entity_type in ('player', 'club', 'league')),
  entity_id bigint not null,
  provider text not null,
  external_id text not null,
  created_at timestamptz not null default now(),
  unique (entity_type, provider, external_id),
  unique (entity_type, entity_id, provider)
);

create index if not exists idx_entity_external_ids_lookup
  on public.entity_external_ids (entity_type, entity_id);

-- 6. T3: Dynamic player metrics (1:1 isolated from players search indexes)
create table if not exists public.player_stats (
  player_id bigint primary key references public.players(id) on delete cascade,
  career_goals integer not null default 0 check (career_goals >= 0),
  career_assists integer not null default 0 check (career_assists >= 0),
  career_appearances integer not null default 0 check (career_appearances >= 0),
  sitelinks integer not null default 0 check (sitelinks >= 0),
  popularity_score integer not null default 0 check (popularity_score >= 0),
  difficulty_tier smallint not null default 2 check (difficulty_tier in (1, 2, 3)),
  stats_source text not null default 'wikidata',
  updated_at timestamptz not null default now()
);

create index if not exists idx_player_stats_tier_pop
  on public.player_stats (difficulty_tier, popularity_score desc);

-- 7. T2: Seasonal / career club stints (preserves history across transfers)
create table if not exists public.player_club_stints (
  id bigserial primary key,
  player_id bigint not null references public.players(id) on delete cascade,
  club_id integer not null references public.clubs(id) on delete cascade,
  period_key text not null default 'career',
  started_on date,
  ended_on date,
  is_current boolean not null default false,
  is_loan boolean not null default false,
  goals integer check (goals is null or goals >= 0),
  assists integer check (assists is null or assists >= 0),
  appearances integer check (appearances is null or appearances >= 0),
  source text not null default 'wikidata',
  updated_at timestamptz not null default now(),
  unique (player_id, club_id, period_key)
);

create index if not exists idx_player_club_stints_player_current
  on public.player_club_stints (player_id, is_current);

create index if not exists idx_player_club_stints_club
  on public.player_club_stints (club_id);

-- 8. T1: Normalized N:N player positions
create table if not exists public.player_positions (
  player_id bigint not null references public.players(id) on delete cascade,
  position_code text not null references public.positions(code),
  is_primary boolean not null default false,
  primary key (player_id, position_code)
);

create index if not exists idx_player_positions_primary
  on public.player_positions (player_id)
  where is_primary = true;

-- 9. Additive foreign keys on public.players (preserves id and legacy columns)
alter table public.players
  add column if not exists nationality_country_code text references public.countries(code),
  add column if not exists current_club_id integer references public.clubs(id),
  add column if not exists is_retired boolean not null default false;

create index if not exists idx_players_current_club_id
  on public.players (current_club_id);

create index if not exists idx_players_nationality_country_code
  on public.players (nationality_country_code);

-- 10. Row Level Security & Grants
alter table public.positions enable row level security;
alter table public.league_game_modes enable row level security;
alter table public.entity_external_ids enable row level security;
alter table public.player_stats enable row level security;
alter table public.player_club_stints enable row level security;
alter table public.player_positions enable row level security;

-- entity_external_ids: internal sync bridge, restricted to service_role
revoke all on table public.entity_external_ids from anon, authenticated;
revoke all on sequence public.entity_external_ids_id_seq from anon, authenticated;
grant all on table public.entity_external_ids to service_role;
grant all on sequence public.entity_external_ids_id_seq to service_role;

-- Public read-only tables (writes restricted to service_role)
grant select on table public.positions to anon, authenticated;
grant select on table public.league_game_modes to anon, authenticated;
grant select on table public.player_stats to anon, authenticated;
grant select on table public.player_club_stints to anon, authenticated;
grant select on table public.player_positions to anon, authenticated;

grant all on table public.positions to service_role;
grant all on table public.league_game_modes to service_role;
grant all on table public.player_stats to service_role;
grant all on table public.player_club_stints to service_role;
grant all on table public.player_positions to service_role;
grant all on sequence public.player_club_stints_id_seq to service_role;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'positions' and policyname = 'Public read positions') then
    create policy "Public read positions" on public.positions for select using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'league_game_modes' and policyname = 'Public read league_game_modes') then
    create policy "Public read league_game_modes" on public.league_game_modes for select using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'player_stats' and policyname = 'Public read player_stats') then
    create policy "Public read player_stats" on public.player_stats for select using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'player_club_stints' and policyname = 'Public read player_club_stints') then
    create policy "Public read player_club_stints" on public.player_club_stints for select using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'player_positions' and policyname = 'Public read player_positions') then
    create policy "Public read player_positions" on public.player_positions for select using (true);
  end if;
end $$;
