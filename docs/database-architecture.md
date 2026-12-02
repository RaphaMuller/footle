# Arquitetura e Escalonamento do Banco de Dados — Footle

**Atualizado em:** 2026-12-01  
**Status atual:** Fases 1 e 2 + Modelo de Raridade (4 Camadas) + Higiene de Dados concluídos e em produção no Supabase.

---

## 1. Resumo Executivo (O Que Foi Feito)

O banco do Footle foi migrado de uma tabela monolítica (`public.players` alimentada só pela Wikidata) para uma **arquitetura relacional separada por frequência de mutação (CQRS-lite no PostgreSQL)** com leitura pré-montada em Materialized View (`mv_players_playable`), suporte nativo a múltiplas fontes (`entity_external_ids`) e filtro de entrada por raridade em 4 camadas.

### Estado Real Atual no Supabase

| Indicador | Valor |
| :--- | :--- |
| **Atletas únicos no banco** | **7.825** *(após mesclagem segura de 196 duplicatas legadas)* |
| **Atletas enriquecidos via Transfermarkt** | **7.410** *(gols, assistências, jogos, altura, valor de mercado, `rarity_score`)* |
| **Distribuição por Camada de Raridade** | `L1=1.425` · `L2=4.242` · `L3=1.214` · `L4=529` |
| **Histórico relacional (`player_club_stints`)** | **20.708** passagens por clubes com datas, gols, assistências e jogos |
| **Clubes canônicos mapeados (`clubs`)** | **2.452** mapeamentos de nome/alias (escudos oficiais sem colisão) |
| **Fotos hospedadas no Supabase Storage** | **~99,86%** da base (`bucket: footle-assets`) |
| **Desafios diários (`daily_challenges`)** | Pré-alocados por 30 dias com pesos `35% / 45% / 15% / 5%` + trava anti-sequência difícil |

---

## 2. Separação por Frequência de Mutação (Camadas T0–T4)

Separar escrita por velocidade de mudança elimina reescritas desnecessárias no PostgreSQL (MVCC bloat em índices GIN de busca) e permite plugar fontes diferentes sem que uma sobrescreva o que a outra faz melhor.

| Camada | Frequência | Tabelas / Campos | Política de Escrita |
| :--- | :--- | :--- | :--- |
| **T0 · Imutável** | Nunca (só correção) | `players.id`, `name`, `birth_date`, `countries` (`code`, `code3`, `name`, `continent`), `positions`, `entity_external_ids` | Append-only (`ON CONFLICT DO NOTHING`). `players.id` nunca muda (âncora de `daily_challenges` e `localStorage`). |
| **T1 · Quase Estático** | Anos / raro | `players.known_name`, `height`, `nationality_country_code`, `photo_url`/`storage_path`, `clubs`, `leagues`, `game_modes`, `player_positions` | Preenche quando vazio/placeholder (`height = 180`). Nunca sobrescreve foto já migrada para `storage_path`. |
| **T2 · Sazonal / Janela** | 1–2x por ano | `clubs.current_league_id`, `league_game_modes`, `players.current_club_id`, `player_club_stints`, `is_retired`, `is_icon` | Transferência fecha stint anterior (`is_current = false`) e abre novo (`is_current = true`), preservando histórico. |
| **T3 · Dinâmico** | Semanal / rodada | `player_stats` (`career_goals`, `career_assists`, `career_appearances`, `big_five_appearances`, `market_value_eur`, `peak_market_value_eur`, `sitelinks`, `rarity_score`, `difficulty_tier`, `stats_source`) | Tabela 1:1 isolada de `players`. Respeita precedência: `api_football (30) > transfermarkt (20) > fotmob (15) > wikidata (10)`. |
| **T4 · Leitura O(1)** | Pós-sync | `mv_players_playable` (Materialized View) + `age` calculado em runtime a partir de `birth_date` | Atualizada sem downtime via RPC `public.refresh_players_playable()` (`REFRESH MATERIALIZED VIEW CONCURRENTLY`). |

---

## 3. Esquema Relacional e Índices

### Migrations Aplicadas (`supabase/migrations/`)

1. `001_multi_mode.sql` — `game_modes`, `daily_challenges`, `game_modes text[]` e índices trigram iniciais.
2. `002_clubs.sql` — `clubs` e índices por nome/liga.
3. `003_assets_and_metadata.sql` + `003_fix_clubs_rls.sql` — bucket `footle-assets`, `leagues`, `countries`, `storage_path` e RLS restrito a `service_role`.
4. `004_add_height_and_sitelinks.sql` + `004_players_metrics.sql` — `height`, `sitelinks`, `birth_date`, `popularity_score`, `difficulty_tier`, `is_daily_eligible`.
5. `005_relational_core.sql` — `countries.continent`, `leagues.is_big_five`/`country_code`, `league_game_modes`, `clubs.slug`/`current_league_id`, `positions`, `entity_external_ids`, `player_stats`, `player_club_stints`, `player_positions`, FKs aditivas em `players` e RLS completo.
6. `006_mv_players_playable.sql` — `mv_players_playable`, índices (`UNIQUE id`, `GIN game_modes`, `GIN search_text gin_trgm_ops`, parcial `is_daily_eligible`) e RPC `refresh_players_playable()`.
7. `007_rarity_model.sql` — amplia `CHECK (difficulty_tier in (1, 2, 3, 4))`, adiciona colunas de mercado/raridade em `player_stats` e reconstrói `mv_players_playable` com ordenação por `rarity_score desc`.

### Segurança e RLS

* **Leitura pública (`anon` / `authenticated`):** `SELECT` apenas nas tabelas de domínio público e em `mv_players_playable`.
* **Escrita:** restrita exclusivamente a `service_role` (scripts e backend server-only via `src/lib/supabase/admin.ts`).
* **Restritos ao `service_role` (sem `SELECT` público):** `public.entity_external_ids` e `EXECUTE` na função `public.refresh_players_playable()`.

### Fluxo de Leitura no Runtime (`src/lib/`)

* **`/api/guess`:** chama `getPlayerById(id)` (lookup direto por PK em `mv_players_playable` com `'use cache'`) + `getDailyPlayer()` + `getCachedAssetMetadata()` (paginado em lotes de 1.000 sem truncar clubes). Zero full-scan.
* **`/api/catalog`:** lê `mv_players_playable` filtrada pelo índice `GIN(game_modes)` e ordenada por `rarity_score desc, id asc` (estrelas aparecem primeiro no autocomplete), cacheada em `CacheStorage` até meia-noite BRT.
* **`evaluateGuess.ts`:** compara clubes prioritariamente por `currentClubId` / `clubHistoryIds` (inteiros), com fallback seguro por nome e filtro exato de `isBigFiveClub` (bloqueando times de base e homônimos).

---

## 4. Modelo de Raridade (4 Camadas) & Sorteio Diário

Implementado em `scripts/sync/rarity-model.ts` e aplicado no sorteio em `scripts/seed-daily.ts`:

| Camada | Peso no Sorteio | ~Dias/Mês | Regra de Classificação |
| :--- | :---: | :---: | :--- |
| **1 · Superestrela** (`tier 1`) | **35%** | ~10–11 | Pico `>= €35M` **ou** `sitelinks >= 45` **ou** `>= 200` jogos Big 5 |
| **2 · Titular Conhecido** (`tier 2`) | **45%** | ~13–14 | Pico `>= €10M` **ou** `>= 60` jogos Big 5 **ou** `sitelinks >= 22` **ou** (`>= 150` jogos e pico `>= €5M`) |
| **3 · Especialista / Raro** (`tier 3`) | **15%** | ~4–5 | Pico `>= €3M` **ou** `>= 20` jogos Big 5 **ou** `>= 50` jogos totais **ou** `sitelinks >= 12` |
| **4 · Catálogo / Ultra-raro** (`tier 4`) | **5%** | ~1–2 | `>= 15` jogos totais **ou** pico `>= €1M` (ativo em liga core) |
| **Bloqueado** | **0%** | — | Sem foto/nascimento/nacionalidade ou abaixo da Camada 4 (não entra no banco) |

### Escopo de Entrada (Opção 1)

* **Ligas Core ativas (`last_season >= 2024`):** 5 Grandes Ligas (`GB1`, `ES1`, `IT1`, `L1`, `FR1`) + `BRA1` + `SA1` → entram **Camadas 1 a 4**.
* **Outras ligas e aposentados/ex-Big Five** (`PO1`, `NL1`, `TR1`, `MLS1`, `ARG1`, etc.) → entram **apenas Camadas 1 e 2**.

### Travas de Qualidade do Sorteio (`scripts/seed-daily.ts`)

1. **Anti-sequência difícil:** se o dia anterior sorteou Camada 3 ou 4, o dia seguinte fica travado em Camada 1 (`43,8%`) ou Camada 2 (`56,2%`).
2. **Sem repetição recente:** janela de 90 dias sem repetir o mesmo jogador.
3. **Sem repetir clube:** evita o mesmo clube em dias consecutivos.

---

## 5. Pipeline Multi-Fonte e Comandos Operacionais

```text
[Fonte: Wikidata / Transfermarkt / Futura API]
        │
        ▼
[Adapter Zod] (scripts/providers/)
        │
        ▼
[Entity Resolver] (scripts/sync/entity-resolver.ts)
  ├─ 1º entity_external_ids (provider + external_id)
  ├─ 2º exact normalized name + birth_date
  └─ 3º token_dob (mesma nacionalidade + sobrenome + primeiro nome compatível — trava anti-gêmeos)
        │
        ▼
[Escrita por Camada] (T0/T1 preservado · T2 stints/clube · T3 stats por precedência)
        │
        ▼
[RPC refresh_players_playable()] ──► mv_players_playable pronta para o jogo
```

### Comandos Úteis (Terminal Local)

```powershell
# 1. Enriquecer base existente com Transfermarkt (simulação e gravação)
node --env-file=.env.local scripts/import-transfermarkt.ts --mode=enrich-only --dry-run
node --env-file=.env.local scripts/import-transfermarkt.ts --mode=enrich-only

# 2. Importar novos atletas elegíveis pelo modelo de raridade (Opção 1)
node --env-file=.env.local scripts/import-transfermarkt.ts --mode=full --dry-run
node --env-file=.env.local scripts/import-transfermarkt.ts --mode=full

# 3. Migrar novas fotos/escudos faltantes para Supabase Storage + refresh MV
node --env-file=.env.local scripts/sync-assets.ts

# 4. Agendar próximos 30 dias de desafios diários
node --env-file=.env.local scripts/seed-daily.ts

# 5. Utilitários de auditoria e manutenção
node --env-file=.env.local scripts/audit-transfermarkt-pool.ts
node --env-file=.env.local scripts/dedupe-players.ts          # dry-run; passar --apply para mesclar
node --env-file=.env.local scripts/repair-club-links.ts
```

*Variável necessária em `.env.local` (declarada em `.env.example`):* `TRANSFERMARKT_DATA_BASE_URL`.

---

## 6. Próximos Passos de Desenvolvimento

1. **Novos atributos / mecânicas na UI:**
   * Exibir **assistências na carreira** (`careerAssists`, já populado na `mv_players_playable`) ou **badge de raridade** (`difficultyTier` 1..4) no resultado/modal.
   * Criar modos adicionais aproveitando o banco já preparado (ex.: **Modo Hardcore** filtrando `difficulty_tier in (3, 4)`, **Liga Portugal**, **Eredivisie** ou **MLS**).
2. **Fonte ao vivo para temporada atual (quando houver orçamento/chave):**
   * Implementar `scripts/providers/api-football.adapter.ts` sobre o mesmo contrato `ProviderPlayerRecord` + `entity-resolver.ts` (prioridade `30`, acima do Transfermarkt `20`). Atualizará apenas `player_stats` (gols/assistências da rodada) e `player_club_stints` (transferências da janela) sem tocar em fotos nem histórico.
3. **Versionamento de cache no cliente (`usePlayerCatalog.ts`):**
   * Atualmente a chave em `CacheStorage` usa a data do dia (`YYYY-MM-DD`). Adicionar uma versão de catálogo (ex.: hash ou timestamp do último refresh) permite invalidar o cache do navegador automaticamente quando rodar um grande sync no meio do dia.
4. **Fase 3 — Limpeza de Colunas Legadas (opcional, após estabilidade em produção):**
   * Remover colunas redundantes mantidas por compatibilidade em `public.players` (`age`, `continent`, `league`, `current_club`, `past_clubs`, `career_goals`, `sitelinks`, `popularity_score`, `difficulty_tier`, `game_modes`), passando toda leitura/escrita exclusivamente para T0–T3 + `mv_players_playable`.
