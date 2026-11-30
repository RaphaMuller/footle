-- 1. Adiciona métricas de relevância, dificuldade e data de nascimento em public.players
alter table public.players
  add column if not exists birth_date date,
  add column if not exists popularity_score integer not null default 0,
  add column if not exists difficulty_tier smallint not null default 2 check (difficulty_tier in (1, 2, 3)),
  add column if not exists is_daily_eligible boolean not null default true;

-- 2. Índice parcial para seleção rápida de atletas elegíveis por tier e popularidade
create index if not exists idx_players_daily_eligible_tier
  on public.players (difficulty_tier, popularity_score desc)
  where is_daily_eligible = true;
