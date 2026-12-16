-- Finclue AI: Tagesbudget für kostenlose Fragen und vorbereitete Beispielantworten.

-- Kostenlose Fragen kennzeichnen, damit sich ihre Kosten je Tag summieren lassen
alter table public.ai_usage add column if not exists free boolean not null default false;
create index if not exists ai_usage_free_day_idx on public.ai_usage (created_at) where free;

-- Eine vorbereitete Antwort je Superinvestor für Besucher ohne Konto, erzeugt
-- einmal je Meldung (scripts/ai-investor-examples.ts). Nur der Server liest und schreibt.
create table if not exists public.ai_investor_examples (
  slug text primary key,
  filing_date date not null,
  question text not null,
  content text not null,
  payload jsonb not null,
  model text not null,
  cost_usd numeric(10, 6),
  created_at timestamptz not null default now()
);
alter table public.ai_investor_examples enable row level security;
revoke all on public.ai_investor_examples from anon, authenticated;
grant select, insert, update, delete on public.ai_investor_examples to service_role;
