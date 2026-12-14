-- Vermögen, Konten und Cashflow im Depot (Ansichten /vermoegen, /konten, /cashflow).
--
-- Vorher kannte manual_assets nur den aktuellen Wert: jede Änderung überschrieb
-- ihn, ein Verlauf war nicht möglich. Jetzt gilt:
--
--   manual_asset_valuations    fester Stand an einem Tag ("am 11.12. waren es 5.000 €")
--   manual_asset_transactions  Buchungen dazwischen
--   manual_assets.value        heutiger Stand = letzter fester Stand + Buchungen danach
--
-- Den heutigen Stand rechnet die Datenbank selbst nach (Trigger), damit Buchung
-- und Saldo nie auseinanderlaufen. Eine Buchung VOR dem letzten festen Stand ändert
-- ihn nicht, sie steckt dort schon drin. Das macht den Import alter Umsätze möglich.
--
-- Abwärtskompatibel: Der bisherige Code (Wert direkt in manual_assets ändern,
-- record_account_transaction, delete_account_transaction) funktioniert weiter.

-- ---------------------------------------------------------------------------
-- 1. Angaben je Vermögenswert
-- ---------------------------------------------------------------------------
alter table public.manual_assets
  add column if not exists institution text,
  add column if not exists interest_rate numeric,
  add column if not exists monthly_payment numeric,
  add column if not exists maturity_date date,
  add column if not exists purchase_price numeric,
  add column if not exists purchase_date date,
  add column if not exists closed_on date;

alter table public.manual_assets
  drop constraint if exists manual_assets_institution_check,
  drop constraint if exists manual_assets_interest_rate_check,
  drop constraint if exists manual_assets_monthly_payment_check,
  drop constraint if exists manual_assets_purchase_price_check;
alter table public.manual_assets
  add constraint manual_assets_institution_check check (institution is null or char_length(institution) <= 60),
  add constraint manual_assets_interest_rate_check check (interest_rate is null or interest_rate between 0 and 100),
  add constraint manual_assets_monthly_payment_check check (monthly_payment is null or monthly_payment between 0 and 1000000),
  add constraint manual_assets_purchase_price_check check (purchase_price is null or purchase_price between 0 and 1000000000);

-- ---------------------------------------------------------------------------
-- 2. Feste Stände
-- ---------------------------------------------------------------------------
create table if not exists public.manual_asset_valuations (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.manual_assets(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null default current_date check (date >= date '1950-01-01'),
  value numeric not null check (abs(value) <= 1000000000),
  -- Reihenfolge innerhalb eines Tages: Buchungen ab diesem Zeitpunkt zählen dazu
  recorded_at timestamptz not null default clock_timestamp(),
  unique (asset_id, date)
);
create index if not exists manual_asset_valuations_user_idx on public.manual_asset_valuations (user_id);

-- ---------------------------------------------------------------------------
-- 3. Wiederkehrende Buchungen und Zuordnungsregeln
-- ---------------------------------------------------------------------------
create table if not exists public.manual_recurring (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  asset_id uuid not null references public.manual_assets(id) on delete cascade,
  amount numeric not null check (amount <> 0 and abs(amount) <= 100000000),
  description text not null check (char_length(description) between 1 and 120),
  category text check (category is null or char_length(category) <= 40),
  interval_months smallint not null default 1 check (interval_months in (1, 2, 3, 6, 12)),
  -- Tag im Monat; in kürzeren Monaten gilt der letzte Tag
  anchor_day smallint not null check (anchor_day between 1 and 31),
  next_date date not null,
  end_date date,
  created_at timestamptz not null default now()
);
create index if not exists manual_recurring_user_idx on public.manual_recurring (user_id);
create index if not exists manual_recurring_asset_idx on public.manual_recurring (asset_id);

-- "Netflix" → Abos: gilt für alle künftigen Importe
create table if not exists public.manual_category_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  match text not null check (char_length(match) between 2 and 80),
  category text not null check (char_length(category) <= 40),
  created_at timestamptz not null default now(),
  unique (user_id, match)
);

-- ---------------------------------------------------------------------------
-- 4. Buchungen: Kategorie, Gegenseite, Import-Schlüssel, Umbuchungspaar
-- ---------------------------------------------------------------------------
alter table public.manual_asset_transactions
  add column if not exists category text,
  add column if not exists counterparty text,
  add column if not exists external_id text,
  add column if not exists transfer_id uuid,
  add column if not exists recurring_id uuid references public.manual_recurring(id) on delete set null;

alter table public.manual_asset_transactions
  alter column created_at set default clock_timestamp();

alter table public.manual_asset_transactions
  drop constraint if exists manual_asset_transactions_category_check,
  drop constraint if exists manual_asset_transactions_counterparty_check,
  drop constraint if exists manual_asset_transactions_description_check,
  drop constraint if exists manual_asset_transactions_external_id_check,
  drop constraint if exists manual_asset_transactions_amount_check,
  drop constraint if exists manual_asset_transactions_external_key;
alter table public.manual_asset_transactions
  add constraint manual_asset_transactions_category_check check (category is null or char_length(category) <= 40),
  add constraint manual_asset_transactions_counterparty_check check (counterparty is null or char_length(counterparty) <= 140),
  add constraint manual_asset_transactions_description_check check (description is null or char_length(description) <= 300),
  add constraint manual_asset_transactions_external_id_check check (external_id is null or char_length(external_id) <= 80),
  add constraint manual_asset_transactions_amount_check check (amount <> 0 and abs(amount) <= 100000000),
  -- Gegen doppelte Zeilen bei überlappenden Exporten; null (von Hand) darf mehrfach vorkommen
  add constraint manual_asset_transactions_external_key unique (asset_id, external_id);

create index if not exists manual_asset_transactions_user_date_idx
  on public.manual_asset_transactions (user_id, date desc);
create index if not exists manual_asset_transactions_transfer_idx
  on public.manual_asset_transactions (transfer_id) where transfer_id is not null;

-- ---------------------------------------------------------------------------
-- 5. Heutigen Stand nachrechnen
-- ---------------------------------------------------------------------------
create or replace function public.recalc_manual_asset(p_asset_id uuid)
returns void
language plpgsql
set search_path to 'public'
as $function$
declare
  v_date date;
  v_value numeric;
  v_recorded timestamptz;
  v_sum numeric;
begin
  select date, value, recorded_at into v_date, v_value, v_recorded
  from manual_asset_valuations
  where asset_id = p_asset_id
  order by date desc
  limit 1;

  select coalesce(sum(amount), 0) into v_sum
  from manual_asset_transactions
  where asset_id = p_asset_id
    and (v_date is null or date > v_date or (date = v_date and created_at >= v_recorded));

  update manual_assets
  set value = coalesce(v_value, 0) + v_sum, updated_at = now()
  where id = p_asset_id and value is distinct from coalesce(v_value, 0) + v_sum;
end $function$;

-- Je Anweisung statt je Zeile: ein Import mit tausenden Zeilen rechnet nur einmal
create or replace function public.manual_assets_after_change()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
declare
  v_asset uuid;
begin
  if tg_op = 'INSERT' then
    for v_asset in select distinct asset_id from new_rows loop
      perform recalc_manual_asset(v_asset);
    end loop;
  elsif tg_op = 'DELETE' then
    for v_asset in select distinct asset_id from old_rows loop
      perform recalc_manual_asset(v_asset);
    end loop;
  else
    for v_asset in select asset_id from new_rows union select asset_id from old_rows loop
      perform recalc_manual_asset(v_asset);
    end loop;
  end if;
  return null;
end $function$;

drop trigger if exists manual_asset_transactions_recalc_ins on public.manual_asset_transactions;
drop trigger if exists manual_asset_transactions_recalc_upd on public.manual_asset_transactions;
drop trigger if exists manual_asset_transactions_recalc_del on public.manual_asset_transactions;
create trigger manual_asset_transactions_recalc_ins after insert on public.manual_asset_transactions
  referencing new table as new_rows for each statement execute function public.manual_assets_after_change();
create trigger manual_asset_transactions_recalc_upd after update on public.manual_asset_transactions
  referencing new table as new_rows old table as old_rows for each statement execute function public.manual_assets_after_change();
create trigger manual_asset_transactions_recalc_del after delete on public.manual_asset_transactions
  referencing old table as old_rows for each statement execute function public.manual_assets_after_change();

drop trigger if exists manual_asset_valuations_recalc_ins on public.manual_asset_valuations;
drop trigger if exists manual_asset_valuations_recalc_upd on public.manual_asset_valuations;
drop trigger if exists manual_asset_valuations_recalc_del on public.manual_asset_valuations;
create trigger manual_asset_valuations_recalc_ins after insert on public.manual_asset_valuations
  referencing new table as new_rows for each statement execute function public.manual_assets_after_change();
create trigger manual_asset_valuations_recalc_upd after update on public.manual_asset_valuations
  referencing new table as new_rows old table as old_rows for each statement execute function public.manual_assets_after_change();
create trigger manual_asset_valuations_recalc_del after delete on public.manual_asset_valuations
  referencing old table as old_rows for each statement execute function public.manual_assets_after_change();

-- Wert direkt in manual_assets gesetzt (neuer Eintrag, bisheriger Code): wird zum
-- festen Stand von heute. Die Nachrechnung oben läuft verschachtelt und ist ausgenommen.
create or replace function public.manual_assets_value_to_valuation()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if pg_trigger_depth() > 1 then
    return null;
  end if;
  insert into manual_asset_valuations (asset_id, user_id, date, value, recorded_at)
  values (new.id, new.user_id, (now() at time zone 'Europe/Berlin')::date, new.value, clock_timestamp())
  on conflict (asset_id, date) do update set value = excluded.value, recorded_at = excluded.recorded_at;
  return null;
end $function$;

-- Bestand: der letzte bekannte Wert ist der erste feste Stand
insert into public.manual_asset_valuations (asset_id, user_id, date, value, recorded_at)
select id, user_id, (updated_at at time zone 'Europe/Berlin')::date, value, updated_at
from public.manual_assets
on conflict (asset_id, date) do nothing;

drop trigger if exists manual_assets_value_ins on public.manual_assets;
drop trigger if exists manual_assets_value_upd on public.manual_assets;
create trigger manual_assets_value_ins after insert on public.manual_assets
  for each row execute function public.manual_assets_value_to_valuation();
create trigger manual_assets_value_upd after update of value on public.manual_assets
  for each row when (old.value is distinct from new.value) execute function public.manual_assets_value_to_valuation();

-- ---------------------------------------------------------------------------
-- 6. Funktionen
-- ---------------------------------------------------------------------------
-- Bisherige Funktionen: den Saldo rechnet jetzt der Trigger
create or replace function public.record_account_transaction(p_asset_id uuid, p_amount numeric, p_description text, p_date date)
returns uuid
language plpgsql
set search_path to 'public'
as $function$
declare
  v_tx_id uuid;
begin
  if not exists (select 1 from manual_assets where id = p_asset_id and user_id = auth.uid()) then
    raise exception 'Konto nicht gefunden';
  end if;
  insert into manual_asset_transactions (asset_id, user_id, amount, description, date)
  values (p_asset_id, auth.uid(), p_amount, left(coalesce(p_description, ''), 120), coalesce(p_date, current_date))
  returning id into v_tx_id;
  return v_tx_id;
end $function$;

create or replace function public.delete_account_transaction(p_tx_id uuid)
returns void
language plpgsql
set search_path to 'public'
as $function$
begin
  delete from manual_asset_transactions where id = p_tx_id and user_id = auth.uid();
  if not found then
    raise exception 'Buchung nicht gefunden';
  end if;
end $function$;

-- Fester Stand an einem Tag; ein zweiter Eintrag am selben Tag ersetzt den ersten
create or replace function public.set_manual_asset_value(p_asset_id uuid, p_value numeric, p_date date)
returns void
language plpgsql
set search_path to 'public'
as $function$
begin
  if not exists (select 1 from manual_assets where id = p_asset_id and user_id = auth.uid()) then
    raise exception 'Eintrag nicht gefunden';
  end if;
  if p_date > (now() at time zone 'Europe/Berlin')::date then
    raise exception 'Das Datum liegt in der Zukunft';
  end if;
  insert into manual_asset_valuations (asset_id, user_id, date, value, recorded_at)
  values (p_asset_id, auth.uid(), p_date, p_value, clock_timestamp())
  on conflict (asset_id, date) do update set value = excluded.value, recorded_at = excluded.recorded_at;
end $function$;

-- Fällige wiederkehrende Buchungen eintragen. Läuft beim Öffnen der Ansicht; die
-- Zeilensperre verhindert doppelte Buchungen aus zwei offenen Fenstern.
create or replace function public.post_due_manual_recurring()
returns integer
language plpgsql
set search_path to 'public'
as $function$
declare
  r record;
  v_today date := (now() at time zone 'Europe/Berlin')::date;
  v_next date;
  v_month date;
  v_count integer := 0;
begin
  for r in
    select m.* from manual_recurring m
    join manual_assets a on a.id = m.asset_id
    where m.user_id = auth.uid() and m.next_date <= v_today and a.closed_on is null
    for update of m
  loop
    v_next := r.next_date;
    while v_next <= v_today and (r.end_date is null or v_next <= r.end_date) and v_count < 2000 loop
      insert into manual_asset_transactions (asset_id, user_id, amount, description, category, date, recurring_id)
      values (r.asset_id, r.user_id, r.amount, r.description, r.category, v_next, r.id);
      v_count := v_count + 1;
      v_month := (date_trunc('month', v_next) + make_interval(months => r.interval_months))::date;
      v_next := least(
        v_month + (r.anchor_day - 1),
        (v_month + interval '1 month' - interval '1 day')::date
      );
    end loop;
    update manual_recurring set next_date = v_next where id = r.id;
  end loop;
  return v_count;
end $function$;

-- ---------------------------------------------------------------------------
-- 7. Rechte: jeder sieht und ändert nur seine eigenen Zeilen
-- ---------------------------------------------------------------------------
alter table public.manual_asset_valuations enable row level security;
alter table public.manual_recurring enable row level security;
alter table public.manual_category_rules enable row level security;

drop policy if exists manual_asset_valuations_select_own on public.manual_asset_valuations;
drop policy if exists manual_asset_valuations_insert_own on public.manual_asset_valuations;
drop policy if exists manual_asset_valuations_update_own on public.manual_asset_valuations;
drop policy if exists manual_asset_valuations_delete_own on public.manual_asset_valuations;
create policy manual_asset_valuations_select_own on public.manual_asset_valuations for select using (auth.uid() = user_id);
create policy manual_asset_valuations_insert_own on public.manual_asset_valuations for insert
  with check (auth.uid() = user_id and exists (select 1 from public.manual_assets a where a.id = asset_id and a.user_id = auth.uid()));
create policy manual_asset_valuations_update_own on public.manual_asset_valuations for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.manual_assets a where a.id = asset_id and a.user_id = auth.uid()));
create policy manual_asset_valuations_delete_own on public.manual_asset_valuations for delete using (auth.uid() = user_id);

drop policy if exists manual_recurring_select_own on public.manual_recurring;
drop policy if exists manual_recurring_insert_own on public.manual_recurring;
drop policy if exists manual_recurring_update_own on public.manual_recurring;
drop policy if exists manual_recurring_delete_own on public.manual_recurring;
create policy manual_recurring_select_own on public.manual_recurring for select using (auth.uid() = user_id);
create policy manual_recurring_insert_own on public.manual_recurring for insert
  with check (auth.uid() = user_id and exists (select 1 from public.manual_assets a where a.id = asset_id and a.user_id = auth.uid()));
create policy manual_recurring_update_own on public.manual_recurring for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.manual_assets a where a.id = asset_id and a.user_id = auth.uid()));
create policy manual_recurring_delete_own on public.manual_recurring for delete using (auth.uid() = user_id);

drop policy if exists manual_category_rules_own on public.manual_category_rules;
create policy manual_category_rules_own on public.manual_category_rules for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Buchungen: bisher ließ sich eine Zeile auf ein fremdes Konto anlegen (ohne
-- Wirkung auf dessen Saldo). Ändern war gar nicht vorgesehen, Kategorien brauchen es.
drop policy if exists mat_insert_own on public.manual_asset_transactions;
drop policy if exists mat_update_own on public.manual_asset_transactions;
create policy mat_insert_own on public.manual_asset_transactions for insert
  with check (auth.uid() = user_id and exists (select 1 from public.manual_assets a where a.id = asset_id and a.user_id = auth.uid()));
create policy mat_update_own on public.manual_asset_transactions for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.manual_assets a where a.id = asset_id and a.user_id = auth.uid()));

-- Per SQL angelegte Tabellen bekommen keine Rechte von selbst
revoke all on public.manual_asset_valuations, public.manual_recurring, public.manual_category_rules from anon;
grant select, insert, update, delete on public.manual_asset_valuations, public.manual_recurring, public.manual_category_rules to authenticated;
grant select, insert, update, delete on public.manual_asset_valuations, public.manual_recurring, public.manual_category_rules to service_role;
grant update on public.manual_asset_transactions to authenticated;

revoke execute on function public.recalc_manual_asset(uuid) from public, anon;
revoke execute on function public.set_manual_asset_value(uuid, numeric, date) from public, anon;
revoke execute on function public.post_due_manual_recurring() from public, anon;
grant execute on function public.recalc_manual_asset(uuid) to authenticated, service_role;
grant execute on function public.set_manual_asset_value(uuid, numeric, date) to authenticated, service_role;
grant execute on function public.post_due_manual_recurring() to authenticated, service_role;

notify pgrst, 'reload schema';
