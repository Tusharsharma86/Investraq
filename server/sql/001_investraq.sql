-- Investraq tables. Run once in a Supabase project's SQL editor (a new project is best).
-- RLS is on with no policies: only the server's service key can read or write.
create table if not exists public.investraq_watchlist (
  symbol     text primary key check (symbol ~ '^\^?[A-Z0-9&_.\-]{1,25}$'),
  name       text,
  exchange   text,
  note       text check (char_length(note) <= 280),
  added_at   timestamptz not null default now()
);

create table if not exists public.investraq_alerts (
  id              uuid primary key default gen_random_uuid(),
  symbol          text not null references public.investraq_watchlist(symbol) on delete cascade,
  kind            text not null check (kind in ('above', 'below', 'move_pct')),
  value           numeric not null check (value > 0),
  note            text check (char_length(note) <= 280),
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  triggered_at    timestamptz,
  triggered_price numeric
);
create index if not exists investraq_alerts_symbol_idx on public.investraq_alerts(symbol);

alter table public.investraq_watchlist enable row level security;
alter table public.investraq_alerts enable row level security;
revoke all on public.investraq_watchlist, public.investraq_alerts from anon, authenticated;
