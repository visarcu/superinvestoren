// Gemeinsame Regeln für Depots, gleich wie auf dem Server (src/lib/sampleDepotShared.ts
// und src/hooks/usePortfolio.ts). Wer hier etwas ändert, muss es dort auch tun.
import { supabase } from './auth';

/** Kennzeichen im Feld portfolios.broker_name: daran erkennt man das Beispieldepot */
export const SAMPLE_DEPOT_BROKER_NAME = 'Finclue Beispiel';

export function isSampleDepot(depot: { broker_name?: string | null } | null | undefined): boolean {
  return depot?.broker_name === SAMPLE_DEPOT_BROKER_NAME;
}

/**
 * Depots, die in Summen zählen. Das Beispieldepot gehört nur dazu, solange es
 * kein eigenes Depot gibt (Server: countedDepots).
 */
export function countedDepots<T extends { broker_name?: string | null }>(depots: T[]): T[] {
  const own = depots.filter(d => !isSampleDepot(d));
  return own.length > 0 ? own : depots;
}

export interface BuyInput {
  portfolioId: string;
  symbol: string;
  name: string;
  quantity: number;
  /** Kaufkurs je Stück in Euro, ohne Gebühr */
  priceEur: number;
  /** Buchungsdatum als JJJJ-MM-TT */
  date: string;
  /** Gebühr des Kaufs in Euro */
  fees?: number;
}

/**
 * Führt das Depot Geld? Nur dann bewegen Käufe das Bargeld, wie im Web und
 * beim Import: sobald es Ein- oder Auszahlungen gibt.
 */
async function depotTracksCash(portfolioId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('portfolio_transactions')
    .select('id')
    .eq('portfolio_id', portfolioId)
    .in('type', ['cash_deposit', 'cash_withdrawal'])
    .limit(1);
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

async function shiftCash(portfolioId: string, delta: number): Promise<void> {
  if (Math.abs(delta) < 0.005) return;
  const { data, error } = await supabase
    .from('portfolios')
    .select('cash_position')
    .eq('id', portfolioId)
    .single();
  if (error) throw error;
  const next = Math.round(((Number(data.cash_position) || 0) + delta) * 100) / 100;
  const { error: updateError } = await supabase
    .from('portfolios')
    .update({ cash_position: next })
    .eq('id', portfolioId);
  if (updateError) throw updateError;
}

/**
 * Kauf buchen wie im Web (addPosition und topUpPosition): zuerst die Buchung,
 * danach der Bestand und, wenn das Depot Geld führt, das Bargeld. Scheitert
 * der zweite Schritt, kommt die Buchung wieder weg, damit nichts Halbes bleibt.
 * Vorher schrieb die App nur den Bestand: der Kauf fehlte unter Transaktionen
 * und im Wertverlauf.
 */
export async function bookBuy(input: BuyInput): Promise<void> {
  const { portfolioId, symbol, name, quantity, priceEur, date, fees = 0 } = input;
  if (!(quantity > 0)) throw new Error('Die Stückzahl muss größer als 0 sein');
  if (!(priceEur > 0)) throw new Error('Der Kaufkurs muss größer als 0 sein');
  if (!(fees >= 0)) throw new Error('Die Gebühr darf nicht negativ sein');

  // Die Gebühr gehört zum Einstand, wie im Web
  const priceWithFees = priceEur + fees / quantity;
  const total = quantity * priceEur + fees;

  const { data: existing, error: existingError } = await supabase
    .from('portfolio_holdings')
    .select('id, quantity, purchase_price, purchase_date')
    .eq('portfolio_id', portfolioId)
    .eq('symbol', symbol)
    .maybeSingle();
  if (existingError) throw existingError;

  const tracksCash = await depotTracksCash(portfolioId);

  const feeNote = fees > 0 ? `Gebühren: ${fees.toFixed(2)}€` : null;
  const notes = existing
    ? (feeNote ? `Aufstockung - ${feeNote}` : 'Aufstockung')
    : (feeNote ? `Kaufpreis: ${priceEur.toFixed(2)}€, ${feeNote}` : null);

  const { data: tx, error: txError } = await supabase
    .from('portfolio_transactions')
    .insert({
      portfolio_id: portfolioId,
      type: 'buy',
      symbol,
      name,
      quantity,
      price: priceWithFees,
      total_value: total,
      date,
      notes,
    })
    .select('id')
    .single();
  if (txError) throw txError;

  try {
    if (existing) {
      const oldQty = Number(existing.quantity) || 0;
      const oldPrice = Number(existing.purchase_price) || 0;
      const totalQty = oldQty + quantity;
      const avgPrice = (oldQty * oldPrice + quantity * priceWithFees) / totalQty;
      const oldDate = typeof existing.purchase_date === 'string' ? existing.purchase_date : date;
      const { error } = await supabase
        .from('portfolio_holdings')
        .update({
          quantity: totalQty,
          purchase_price: avgPrice,
          purchase_date: oldDate < date ? oldDate : date,
          purchase_currency: 'EUR',
        })
        .eq('id', existing.id);
      if (error) throw error;
    } else {
      // purchase_date ist Pflicht, purchase_currency muss 'EUR' sein (Vorgabe der
      // Spalte ist 'USD', die Datenbank lässt aber nur 'EUR' zu)
      const { error } = await supabase
        .from('portfolio_holdings')
        .insert({
          portfolio_id: portfolioId,
          symbol,
          name,
          quantity,
          purchase_price: priceWithFees,
          purchase_date: date,
          purchase_currency: 'EUR',
        });
      if (error) throw error;
    }
    if (tracksCash) await shiftCash(portfolioId, -total);
  } catch (applyError) {
    await supabase.from('portfolio_transactions').delete().eq('id', tx.id);
    throw applyError;
  }
}

// ---- Buchungen löschen und bearbeiten: Wirkung auf Bargeld und Bestand ----
// Übertragen aus src/hooks/usePortfolio.ts (deleteTransaction, updateTransaction,
// shiftHolding, cashEffect). Vorher änderte die App nur die Zeile: Ein gelöschter
// Kauf ließ die Position stehen, eine gelöschte Einzahlung das Bargeld.

interface StoredTransactionRow {
  id: string;
  portfolio_id: string;
  type: string;
  symbol: string;
  name: string | null;
  quantity: number | string | null;
  price: number | string | null;
  total_value: number | string | null;
  fee: number | string | null;
  date: string;
  notes: string | null;
}

const STORED_TRANSACTION_COLUMNS = 'id, portfolio_id, type, symbol, name, quantity, price, total_value, fee, date, notes';
const EPS_SHARES = 1e-6;
const num = (value: unknown): number => Number(value) || 0;

// Wie src/lib/spinoffAdjustment.ts: Das Minus ist U+2212, so steht es in den Notizen.
const GIVEN_RE = /Kostenbasis anteilig \(−(\d+(?:\.\d+)?) %\) abgegeben/g;

/** Betrag eines Mutter-Kaufs vor allen Spin-off-Abgaben: so floss er vom Konto ab */
function valueBeforeSpinoff(value: number, notes: string | null | undefined): number {
  if (!notes) return value;
  let retained = 1;
  GIVEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = GIVEN_RE.exec(notes)) !== null) {
    retained *= 1 - Number(match[1]) / 100;
  }
  return retained > 0 && retained < 1 ? value / retained : value;
}

type AmountFields = Pick<StoredTransactionRow, 'total_value' | 'quantity' | 'price'>;

/** Betrag einer Buchung: total_value, sonst Stück × Kurs */
function bookedAmount(tx: AmountFields): number {
  const total = num(tx.total_value);
  return total > 0 ? total : Math.abs(num(tx.quantity) * num(tx.price));
}

/** Einstand eines Kaufs, Kaufgebühren eingeschlossen */
function buyCost(tx: AmountFields & { fee: StoredTransactionRow['fee'] }): number {
  return bookedAmount(tx) + Math.abs(num(tx.fee));
}

/** Kontobewegung einer Buchung aus Sicht des Bargelds, dieselbe Regel wie beim Import */
function cashEffect(tx: StoredTransactionRow): number {
  const amount = bookedAmount(tx);
  const fee = Math.abs(num(tx.fee));
  switch (tx.type) {
    case 'cash_deposit': return amount;
    case 'cash_withdrawal': return -amount;
    case 'dividend': return amount;
    case 'buy': return -(valueBeforeSpinoff(amount, tx.notes) + fee);
    case 'sell': return amount - fee;
    default: return 0;
  }
}

const isCashBooking = (type: string) => type === 'cash_deposit' || type === 'cash_withdrawal';

async function loadStoredTransaction(txId: string): Promise<StoredTransactionRow> {
  const { data, error } = await supabase
    .from('portfolio_transactions')
    .select(STORED_TRANSACTION_COLUMNS)
    .eq('id', txId)
    .single();
  if (error) throw error;
  return data as unknown as StoredTransactionRow;
}

/**
 * Bestand eines Papiers um eine Buchung verschieben. deltaQuantity in Stück,
 * deltaCost in Euro; ohne deltaCost bleibt der Durchschnittskurs stehen
 * (Verkauf zurückgenommen oder geändert). Gibt es die Position nicht mehr und
 * kommen Stücke dazu, entsteht sie neu mit fallbackPrice als Einstand.
 */
async function shiftHolding(params: {
  portfolioId: string;
  symbol: string;
  name: string | null;
  date: string;
  deltaQuantity: number;
  deltaCost?: number;
  fallbackPrice: number;
}): Promise<void> {
  const { portfolioId, symbol, name, date, deltaQuantity, deltaCost, fallbackPrice } = params;
  if (Math.abs(deltaQuantity) < EPS_SHARES && !deltaCost) return;

  const { data: rows, error } = await supabase
    .from('portfolio_holdings')
    .select('id, quantity, purchase_price')
    .eq('portfolio_id', portfolioId)
    .eq('symbol', symbol)
    .order('quantity', { ascending: false })
    .limit(1);
  if (error) throw error;
  const holding = rows?.[0];

  if (!holding) {
    if (deltaQuantity <= EPS_SHARES) return;
    const price = deltaCost !== undefined && deltaCost > 0 ? deltaCost / deltaQuantity : fallbackPrice;
    const { error: insertError } = await supabase
      .from('portfolio_holdings')
      .insert({
        portfolio_id: portfolioId,
        symbol,
        name: name || symbol,
        quantity: deltaQuantity,
        purchase_price: price,
        purchase_date: date,
        purchase_currency: 'EUR',
      });
    if (insertError) throw insertError;
    return;
  }

  const oldQuantity = num(holding.quantity);
  const oldPrice = num(holding.purchase_price);
  const newQuantity = oldQuantity + deltaQuantity;
  if (newQuantity <= EPS_SHARES) {
    const { error: deleteError } = await supabase.from('portfolio_holdings').delete().eq('id', holding.id);
    if (deleteError) throw deleteError;
    return;
  }
  const newCost = deltaCost === undefined
    ? oldPrice * newQuantity
    : Math.max(0, oldQuantity * oldPrice + deltaCost);
  const { error: updateError } = await supabase
    .from('portfolio_holdings')
    .update({ quantity: newQuantity, purchase_price: newCost / newQuantity })
    .eq('id', holding.id);
  if (updateError) throw updateError;
}

/**
 * Buchung löschen und ihre Wirkung zurücknehmen. sellBasis ist der
 * Durchschnittskurs der Position zum Zeitpunkt des Verkaufs: Zu ihm kommen die
 * Stücke eines gelöschten Verkaufs zurück, nicht zum Verkaufskurs.
 * Depotüberträge bleiben Bestandssache des Nutzers, wie im Web.
 */
export async function deleteTransaction(txId: string, sellBasis?: number): Promise<void> {
  const row = await loadStoredTransaction(txId);

  const { error } = await supabase.from('portfolio_transactions').delete().eq('id', txId);
  if (error) throw error;

  // Ein- und Auszahlungen immer, Käufe, Verkäufe und Dividenden nur in Depots,
  // deren Bargeld aus den Buchungen stammt
  if (isCashBooking(row.type) || await depotTracksCash(row.portfolio_id)) {
    await shiftCash(row.portfolio_id, -cashEffect(row));
  }

  const position = { portfolioId: row.portfolio_id, symbol: row.symbol, name: row.name, date: row.date };
  if (row.type === 'buy') {
    await shiftHolding({ ...position, deltaQuantity: -num(row.quantity), deltaCost: -buyCost(row), fallbackPrice: num(row.price) });
  } else if (row.type === 'sell') {
    await shiftHolding({ ...position, deltaQuantity: num(row.quantity), fallbackPrice: sellBasis && sellBasis > 0 ? sellBasis : num(row.price) });
  }
}

export interface TransactionUpdates {
  date?: string;
  quantity?: number;
  price?: number;
  fee?: number;
  notes?: string | null;
}

/**
 * Buchung bearbeiten und die Wirkung nachziehen: das Bargeld um die Differenz
 * der Kontobewegung, bei Käufen und Verkäufen den Bestand um die geänderten Stücke.
 */
export async function updateTransaction(txId: string, updates: TransactionUpdates, sellBasis?: number): Promise<void> {
  if (updates.date !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(updates.date) || Number.isNaN(new Date(updates.date).getTime())) {
      throw new Error('Bitte ein gültiges Datum angeben');
    }
  }
  if (updates.quantity !== undefined && !(updates.quantity > 0)) throw new Error('Die Stückzahl muss größer als 0 sein');
  if (updates.price !== undefined && (!Number.isFinite(updates.price) || updates.price < 0)) throw new Error('Bitte einen gültigen Kurs angeben');
  if (updates.fee !== undefined && !(updates.fee >= 0)) throw new Error('Die Gebühr darf nicht negativ sein');

  const before = await loadStoredTransaction(txId);

  const payload: Record<string, unknown> = { ...updates };
  // total_value nur neu rechnen, wenn Stückzahl oder Kurs wirklich anders sind.
  // Importierte Käufe tragen den Kurs gerundet und den Betrag exakt; eine bloße
  // Notizänderung verschöbe sonst Bargeld und Einstand um Cents.
  const quantityChanged = updates.quantity !== undefined && Math.abs(updates.quantity - num(before.quantity)) > EPS_SHARES;
  const priceChanged = updates.price !== undefined && Math.abs(updates.price - num(before.price)) > 1e-9;
  if (quantityChanged || priceChanged) {
    const q = updates.quantity ?? num(before.quantity);
    const p = updates.price ?? num(before.price);
    payload.total_value = q * p;
  }
  const after = { ...before, ...payload } as StoredTransactionRow;

  const { error } = await supabase.from('portfolio_transactions').update(payload).eq('id', txId);
  if (error) throw error;

  const cashDelta = cashEffect(after) - cashEffect(before);
  if (cashDelta !== 0 && (isCashBooking(before.type) || await depotTracksCash(before.portfolio_id))) {
    await shiftCash(before.portfolio_id, cashDelta);
  }

  const quantityDelta = num(after.quantity) - num(before.quantity);
  const position = { portfolioId: before.portfolio_id, symbol: before.symbol, name: before.name, date: after.date };
  if (before.type === 'buy') {
    const costDelta = buyCost(after) - buyCost(before);
    if (Math.abs(quantityDelta) > EPS_SHARES || Math.abs(costDelta) > 0.005) {
      await shiftHolding({ ...position, deltaQuantity: quantityDelta, deltaCost: costDelta, fallbackPrice: num(after.price) });
    }
  } else if (before.type === 'sell' && Math.abs(quantityDelta) > EPS_SHARES) {
    await shiftHolding({ ...position, deltaQuantity: -quantityDelta, fallbackPrice: sellBasis && sellBasis > 0 ? sellBasis : num(after.price) });
  }
}
