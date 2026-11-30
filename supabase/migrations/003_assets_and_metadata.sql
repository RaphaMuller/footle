-- 1. Bucket público para assets hospedados na nossa infraestrutura (Supabase Storage)
insert into storage.buckets (id, name, public)
values ('footle-assets', 'footle-assets', true)
on conflict (id) do nothing;

-- Política de leitura pública no bucket footle-assets
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'Public read footle-assets'
  ) then
    create policy "Public read footle-assets"
      on storage.objects for select
      using (bucket_id = 'footle-assets');
  end if;
end $$;

-- 2. Tabela de ligas com logo hospedado no Storage
create table if not exists public.leagues (
  id serial primary key,
  slug text not null unique,
  name text not null unique,
  logo_url text not null,
  storage_path text,
  created_at timestamptz default now()
);

create index if not exists idx_leagues_name on public.leagues (name);

-- 3. Tabela de países/nacionalidades com bandeira hospedada no Storage
create table if not exists public.countries (
  code text primary key,
  code3 text not null,
  name text not null unique,
  flag_url text not null,
  storage_path text,
  created_at timestamptz default now()
);

create index if not exists idx_countries_name on public.countries (name);

-- 4. Coluna storage_path em players e clubs para rastrear o arquivo no bucket
alter table public.players
  add column if not exists storage_path text;

alter table public.clubs
  add column if not exists storage_path text;

-- 5. Permissões e RLS para leagues e countries
grant select on table public.leagues to anon, authenticated;
grant select on table public.countries to anon, authenticated;
grant all on table public.leagues to service_role;
grant all on table public.countries to service_role;
grant all on sequence public.leagues_id_seq to service_role;

alter table public.leagues enable row level security;
alter table public.countries enable row level security;

create policy "Public read leagues" on public.leagues for select using (true);
create policy "Public read countries" on public.countries for select using (true);
