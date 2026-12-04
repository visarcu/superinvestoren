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

/**
 * Fehler mit einer Meldung, die so in der Oberfläche stehen darf (Eingabe
 * oder Bestand passt nicht). Datenbankfehler bleiben davon getrennt.
 */
export class BookingError extends Error {}

/** Meldung fürs Formular: eigene Regeln wörtlich, alles andere allgemein */
export function bookingMessage(e: unknown, fallback: string): string {
  return e instanceof BookingError ? e.message : fallback;
}

/**
 * Nur echte Fehler protokollieren. Eine abgelehnte Eingabe (BookingError) ist
 * keiner; im Entwicklermodus legte sie sonst eine rote Leiste über das Formular.
 */
export function logBookingError(e: unknown): void {
  if (!(e instanceof BookingError)) console.error(e);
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
  if (!(quantity > 0)) throw new BookingError('Die Stückzahl muss größer als 0 sein');
  if (!(priceEur > 0)) throw new BookingError('Der Kaufkurs muss größer als 0 sein');
  if (!(fees >= 0)) throw new BookingError('Die Gebühr darf nicht negativ sein');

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

export interface SellInput {
  portfolioId: string;
  symbol: string;
  name: string;
  quantity: number;
  /** Verkaufskurs je Stück in Euro, ohne Gebühr */
  priceEur: number;
  /** Buchungsdatum als JJJJ-MM-TT */
  date: string;
  /** Gebühr des Verkaufs in Euro */
  fees?: number;
}

const fmtShares = (value: number) => value.toLocaleString('de-DE', { maximumFractionDigits: 6 });

/**
 * Verkauf buchen wie im Web (sellPosition): zuerst die Buchung, danach der
 * Bestand (Teilverkauf: weniger Stück, Durchschnittskurs bleibt; Vollverkauf:
 * Position weg) und, wenn das Depot Geld führt, der Erlös ins Bargeld. Die
 * Gebühr steht wie beim Import in der Spalte fee und mindert Erlös und
 * realisierten Gewinn (lib/portfolio/metrics auf dem Server).
 */
export async function bookSell(input: SellInput): Promise<{ closed: boolean }> {
  const { portfolioId, symbol, name, quantity, priceEur, date, fees = 0 } = input;
  if (!(quantity > 0)) throw new BookingError('Die Stückzahl muss größer als 0 sein.');
  if (!Number.isFinite(priceEur) || priceEur < 0) throw new BookingError('Bitte einen gültigen Verkaufskurs angeben.');
  if (!(fees >= 0)) throw new BookingError('Die Gebühr darf nicht negativ sein.');

  const { data: rows, error } = await supabase
    .from('portfolio_holdings')
    .select('id, quantity')
    .eq('portfolio_id', portfolioId)
    .eq('symbol', symbol)
    .order('quantity', { ascending: false })
    .limit(1);
  if (error) throw error;
  const holding = rows?.[0];
  if (!holding) throw new BookingError('Diese Position liegt nicht im gewählten Depot.');
  const held = num(holding.quantity);
  if (quantity > held + EPS_SHARES) {
    throw new BookingError(`Im Bestand sind nur ${fmtShares(held)} Stück.`);
  }
  if (fees > quantity * priceEur) throw new BookingError('Die Gebühr ist höher als der Verkaufserlös.');

  const tracksCash = await depotTracksCash(portfolioId);
  const total = quantity * priceEur;

  const { data: tx, error: txError } = await supabase
    .from('portfolio_transactions')
    .insert({
      portfolio_id: portfolioId,
      type: 'sell',
      symbol,
      name,
      quantity,
      price: priceEur,
      total_value: total,
      fee: fees,
      date,
    })
    .select('id')
    .single();
  if (txError) throw txError;

  const closed = quantity >= held - EPS_SHARES;
  try {
    if (closed) {
      const { error: deleteError } = await supabase.from('portfolio_holdings').delete().eq('id', holding.id);
      if (deleteError) throw deleteError;
    } else {
      const { error: updateError } = await supabase
        .from('portfolio_holdings')
        .update({ quantity: held - quantity })
        .eq('id', holding.id);
      if (updateError) throw updateError;
    }
    if (tracksCash) await shiftCash(portfolioId, total - fees);
  } catch (applyError) {
    await supabase.from('portfolio_transactions').delete().eq('id', tx.id);
    throw applyError;
  }
  return { closed };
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

type CashFields = AmountFields & Pick<StoredTransactionRow, 'type' | 'fee' | 'notes'>;

/**
 * Kontobewegung einer Buchung aus Sicht des Bargelds, dieselbe Regel wie beim
 * Import. Auch die Monatssummen unter Transaktionen rechnen damit.
 */
export function cashEffect(tx: CashFields): number {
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

async function heldQuantity(portfolioId: string, symbol: string): Promise<number | null> {
  const { data, error } = await supabase
    .from('portfolio_holdings')
    .select('quantity')
    .eq('portfolio_id', portfolioId)
    .eq('symbol', symbol)
    .order('quantity', { ascending: false })
    .limit(1);
  if (error) throw error;
  return data?.[0] ? num(data[0].quantity) : null;
}

const SELL_ONLY_ON_WEB =
  'Den Einstand vor diesem Verkauf kann nur die Website berechnen, etwa bei Splits oder Depotüberträgen. Bitte ändere oder lösche ihn im Depot auf finclue.de.';

/**
 * Durchschnittlicher Einstand vor einem Verkauf (Durchschnittskostenmethode wie
 * walkCostBasis im Web), nur für Verläufe aus Käufen, Verkäufen und Dividenden.
 * Splits, Überträge und Spin-offs rechnet nur die Website; dann null.
 */
async function simpleSellBasis(row: StoredTransactionRow): Promise<number | null> {
  const { data, error } = await supabase
    .from('portfolio_transactions')
    .select('id, type, quantity, price, total_value, fee, notes, date, created_at')
    .eq('portfolio_id', row.portfolio_id)
    .eq('symbol', row.symbol)
    .order('date', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw error;

  let quantity = 0;
  let cost = 0;
  for (const tx of (data ?? []) as Array<StoredTransactionRow & { created_at: string | null }>) {
    if (tx.type === 'dividend') continue;
    if (tx.type !== 'buy' && tx.type !== 'sell') return null;
    if (tx.notes && /split|spin|kostenbasis/i.test(tx.notes)) return null;
    const q = num(tx.quantity);
    if (tx.type === 'buy') {
      quantity += q;
      cost += buyCost(tx);
      continue;
    }
    if (tx.id === row.id) return quantity > EPS_SHARES && cost > 0 ? cost / quantity : null;
    // Mehr verkauft als gekauft: Der Verlauf ist unvollständig
    if (quantity <= EPS_SHARES) return null;
    const sold = Math.min(q, quantity);
    cost -= (cost / quantity) * sold;
    quantity -= sold;
  }
  return null;
}

/**
 * Kurs, zu dem die Stücke eines Verkaufs zurück ins Depot kommen. Liegt die
 * Position noch im Depot, bleibt ihr Durchschnittskurs (shiftHolding ohne
 * deltaCost). Ist sie weg, entsteht sie neu zum Einstand vor dem Verkauf.
 * Läuft vor jeder Änderung, damit bei unbekanntem Einstand nichts halb passiert.
 */
async function sellRestorePrice(row: StoredTransactionRow, sellBasis?: number): Promise<number> {
  if (sellBasis && sellBasis > 0) return sellBasis;
  if (await heldQuantity(row.portfolio_id, row.symbol) !== null) return num(row.price);
  const basis = await simpleSellBasis(row);
  if (basis === null) throw new BookingError(SELL_ONLY_ON_WEB);
  return basis;
}

/**
 * Buchung löschen und ihre Wirkung zurücknehmen. sellBasis ist der
 * Durchschnittskurs der Position zum Zeitpunkt des Verkaufs: Zu ihm kommen die
 * Stücke eines gelöschten Verkaufs zurück, nicht zum Verkaufskurs. Ohne Angabe
 * rechnet sellRestorePrice ihn aus.
 * Depotüberträge bleiben Bestandssache des Nutzers, wie im Web.
 */
export async function deleteTransaction(txId: string, sellBasis?: number): Promise<void> {
  const row = await loadStoredTransaction(txId);
  const restorePrice = row.type === 'sell' ? await sellRestorePrice(row, sellBasis) : 0;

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
    await shiftHolding({ ...position, deltaQuantity: num(row.quantity), fallbackPrice: restorePrice });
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
      throw new BookingError('Bitte ein gültiges Datum angeben');
    }
  }
  if (updates.quantity !== undefined && !(updates.quantity > 0)) throw new BookingError('Die Stückzahl muss größer als 0 sein');
  if (updates.price !== undefined && (!Number.isFinite(updates.price) || updates.price < 0)) throw new BookingError('Bitte einen gültigen Kurs angeben');
  if (updates.fee !== undefined && !(updates.fee >= 0)) throw new BookingError('Die Gebühr darf nicht negativ sein');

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

  // Verkauf mit anderer Stückzahl: vorher prüfen, ob der Bestand reicht und zu
  // welchem Kurs zurückgegebene Stücke wieder ins Depot kommen
  let sellRestore = 0;
  if (before.type === 'sell') {
    const soldMore = num(after.quantity) - num(before.quantity);
    if (soldMore > EPS_SHARES) {
      const held = await heldQuantity(before.portfolio_id, before.symbol);
      if (held === null) {
        throw new BookingError('Die Position ist schon ganz verkauft, mehr Stück lassen sich nicht verkaufen.');
      }
      if (soldMore > held + EPS_SHARES) {
        throw new BookingError(`Im Bestand sind nur noch ${fmtShares(held)} Stück, so viele lassen sich nicht zusätzlich verkaufen.`);
      }
    } else if (soldMore < -EPS_SHARES) {
      sellRestore = await sellRestorePrice(before, sellBasis);
    }
  }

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
    await shiftHolding({ ...position, deltaQuantity: -quantityDelta, fallbackPrice: sellRestore > 0 ? sellRestore : num(after.price) });
  }
}
