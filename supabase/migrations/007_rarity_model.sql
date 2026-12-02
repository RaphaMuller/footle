-- Phase 2B: 4-Layer Rarity Model (Superstar / Known / Specialist / Catalog)
-- Additive migration: widens difficulty_tier to 1..4, stores market & appearance rarity signals,
-- and refreshes mv_players_playable with rarity_score ordering.

-- 1. Widen difficulty_tier CHECK constraint from (1,2,3) to (1,2,3,4) on players and player_stats
do $$
declare
  c_name text;
begin
  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.players'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%difficulty_tier%'
  loop
    execute format('alter table public.players drop constraint %I', c_name);
  end loop;

  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.player_stats'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%difficulty_tier%'
  loop
    execute format('alter table public.player_stats drop constraint %I', c_name);
  end loop;
end $$;

alter table public.players
  add constraint players_difficulty_tier_check check (difficulty_tier in (1, 2, 3, 4));

alter table public.player_stats
  add constraint player_stats_difficulty_tier_check check (difficulty_tier in (1, 2, 3, 4));

-- 2. Add rarity metrics on public.player_stats (T3 dynamic layer)
alter table public.player_stats
  add column if not exists market_value_eur integer not null default 0 check (market_value_eur >= 0),
  add column if not exists peak_market_value_eur integer not null default 0 check (peak_market_value_eur >= 0),
  add column if not exists big_five_appearances integer not null default 0 check (big_five_appearances >= 0),
  add column if not exists rarity_score integer not null default 0 check (rarity_score >= 0);

create index if not exists idx_player_stats_tier_rarity
  on public.player_stats (difficulty_tier, rarity_score desc);

-- 3. Rebuild mv_players_playable exposing rarity_score and market metrics
drop materialized view if exists public.mv_players_playable;

create materialized view public.mv_players_playable as
select
  p.id,
  p.external_ids,
  p.name,
  p.known_name,
  coalesce(c.name, p.nationality) as nationality,
  coalesce(p.nationality_country_code, c.code) as nationality_code,
  coalesce(c.continent, p.continent) as continent,
  coalesce(p.current_club_id, cur_c.id) as current_club_id,
  coalesce(cur_c.name, p.current_club) as current_club,
  cur_l.id as current_league_id,
  coalesce(cur_l.name, p.league) as league,
  coalesce(pos_agg.primary_position, p.primary_position) as primary_position,
  coalesce(pos_agg.positions, p.positions) as positions,
  p.birth_date,
  p.age,
  p.height,
  coalesce(ps.sitelinks, p.sitelinks, 10) as sitelinks,
  coalesce(ps.career_goals, p.career_goals, 0) as career_goals,
  coalesce(ps.career_assists, 0) as career_assists,
  coalesce(ps.career_appearances, 0) as career_appearances,
  coalesce(ps.big_five_appearances, 0) as big_five_appearances,
  coalesce(ps.market_value_eur, 0) as market_value_eur,
  coalesce(ps.peak_market_value_eur, 0) as peak_market_value_eur,
  coalesce(stint_agg.past_clubs, p.past_clubs) as past_clubs,
  coalesce(stint_agg.club_history_ids, '{}'::integer[]) as club_history_ids,
  coalesce(stint_agg.big_five_club_ids, '{}'::integer[]) as big_five_club_ids,
  p.photo_url,
  coalesce(ps.popularity_score, p.popularity_score, 0) as popularity_score,
  coalesce(ps.rarity_score, ps.popularity_score, p.popularity_score, 0) as rarity_score,
  coalesce(ps.difficulty_tier, p.difficulty_tier, 2) as difficulty_tier,
  coalesce(p.is_daily_eligible, true) as is_daily_eligible,
  coalesce(p.is_icon, false) as is_icon,
  coalesce(p.is_retired, false) as is_retired,
  array(
    select distinct m
    from unnest(
      coalesce(lgm_agg.mode_slugs, '{}'::text[])
      || case when coalesce(p.is_icon, false) then array['icons']::text[] else '{}'::text[] end
      || coalesce(p.game_modes, '{}'::text[])
      || array['all']::text[]
    ) as m
    where m is not null and m <> ''
  ) as game_modes,
  lower(trim(concat_ws(' ', p.known_name, p.name, coalesce(cur_c.name, p.current_club)))) as search_text,
  coalesce(ps.updated_at, nullif(p.updated_at::text, '')::timestamptz) as updated_at
from public.players p
left join public.countries c
  on c.code = p.nationality_country_code
left join public.clubs cur_c
  on cur_c.id = p.current_club_id
left join public.leagues cur_l
  on cur_l.id = cur_c.current_league_id
left join public.player_stats ps
  on ps.player_id = p.id
left join lateral (
  select
    max(pos.primary_group) filter (where pp.is_primary) as primary_position,
    array_agg(pos.label_pt order by pp.is_primary desc, pos.code) as positions
  from public.player_positions pp
  join public.positions pos on pos.code = pp.position_code
  where pp.player_id = p.id
) pos_agg on true
left join lateral (
  select
    array_agg(distinct s.club_id) filter (where s.club_id is not null) as club_history_ids,
    array_agg(distinct s.club_id) filter (where sl.is_big_five = true) as big_five_club_ids,
    array_agg(distinct sc.name) filter (where sc.name is not null) as past_clubs
  from public.player_club_stints s
  join public.clubs sc on sc.id = s.club_id
  left join public.leagues sl on sl.id = sc.current_league_id
  where s.player_id = p.id
) stint_agg on true
left join lateral (
  select
    array_agg(distinct lgm.game_mode_slug) as mode_slugs
  from public.league_game_modes lgm
  where lgm.league_id = cur_l.id
) lgm_agg on true;

create unique index idx_mv_players_playable_id
  on public.mv_players_playable (id);

create index idx_mv_players_playable_game_modes
  on public.mv_players_playable using gin (game_modes);

create index idx_mv_players_playable_search_text
  on public.mv_players_playable using gin (search_text gin_trgm_ops);

create index idx_mv_players_playable_daily
  on public.mv_players_playable (difficulty_tier, rarity_score desc)
  where is_daily_eligible = true;

create index idx_mv_players_playable_rarity_order
  on public.mv_players_playable (rarity_score desc, id asc);

grant select on public.mv_players_playable to anon, authenticated, service_role;
