-- Öffentlich geteilte Depots: je Depot höchstens ein Link (finclue.de/depot/<token>).
-- Die öffentliche Seite zeigt nur Gewichte und Renditen in Prozent, nie Beträge,
-- Stückzahlen oder Buchungen. Link aus = Zeile gelöscht.
-- Nur der Server liest und schreibt (/api/portfolio/share, lib/depotShareServer).
create table if not exists public.portfolio_shares (
  portfolio_id uuid primary key references public.portfolios(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique check (token ~ '^[a-z0-9]{10,32}$'),
  -- Überschrift der öffentlichen Seite; null = "Geteiltes Depot"
  title text check (title is null or char_length(title) between 1 and 60),
  show_performance boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists portfolio_shares_user_idx on public.portfolio_shares (user_id);
alter table public.portfolio_shares enable row level security;
revoke all on public.portfolio_shares from anon, authenticated;
grant select, insert, update, delete on public.portfolio_shares to service_role;
