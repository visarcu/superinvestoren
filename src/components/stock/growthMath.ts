// src/components/stock/growthMath.ts
// Wachstumsraten für den Tab Wachstum. Reine Funktionen ohne React. Gerechnet
// wird auf denselben Jahresreihen wie in den Kennzahlen-Feldern des Überblicks
// (metricData), damit beide Stellen dieselben Zahlen zeigen.

type Series = Array<number | null>

/**
 * Veränderung zum Vorjahr in Prozent, je Feld. Nur definiert, wenn das Vorjahr
 * positiv war: Nach einem Verlust gibt es keine Wachstumsrate (aus −4 werden −3
 * wäre sonst "+25 %"). Fällt ein Gewinn in einen Verlust, steht dort mehr als −100 %.
 */
export function yoyRates(labels: string[], values: Series): Series {
  return values.map((value, index) => {
    if (index === 0) return null
    const previous = values[index - 1]
    // Zwischen den Feldern muss genau ein Geschäftsjahr liegen, sonst ist es keine Jahresrate
    if (Number(labels[index]) - Number(labels[index - 1]) !== 1) return null
    if (value == null || previous == null || previous <= 0) return null
    const rate = ((value - previous) / previous) * 100
    return Number.isFinite(rate) ? rate : null
  })
}

/**
 * Durchschnittliches Wachstum pro Jahr zwischen zwei Werten, in Prozent. Nur
 * definiert, wenn beide Werte positiv sind: Von einem Verlust zu einem Gewinn
 * (oder umgekehrt) gibt es keine Wachstumsrate.
 */
export function cagr(start: number | null | undefined, end: number | null | undefined, years: number): number | null {
  if (start == null || end == null || years <= 0 || start <= 0 || end <= 0) return null
  const rate = (Math.pow(end / start, 1 / years) - 1) * 100
  return Number.isFinite(rate) ? rate : null
}

/** Durchschnittliches Wachstum pro Jahr über die letzten `years` Geschäftsjahre der Reihe */
export function cagrBack(labels: string[], values: Series, years: number): number | null {
  const last = labels.length - 1
  if (last < 1) return null
  const lastYear = Number(labels[last])
  if (!Number.isFinite(lastYear)) return null
  const from = labels.lastIndexOf(String(lastYear - years))
  if (from < 0) return null
  return cagr(values[from], values[last], years)
}

export interface ExpectedGrowth {
  /** Prozent pro Jahr */
  rate: number
  /** Geschäftsjahr der Schätzung, bis zu dem gerechnet wird */
  toYear: number
  years: number
}

/**
 * Erwartetes Wachstum pro Jahr: vom letzten berichteten Geschäftsjahr bis zur
 * Schätzung des übernächsten (wie die beiden Umriss-Balken im Überblick).
 */
export function expectedGrowth(
  lastYear: number,
  lastValue: number | null | undefined,
  estimates: Array<{ year: number; value: number | null }>,
): ExpectedGrowth | null {
  if (!Number.isFinite(lastYear)) return null
  const future = estimates
    .filter(e => e.year > lastYear && e.value != null && e.value > 0)
    .sort((a, b) => a.year - b.year)
    .slice(0, 2)
  if (future.length === 0) return null
  const target = future[future.length - 1]
  const years = target.year - lastYear
  const rate = cagr(lastValue, target.value, years)
  return rate == null ? null : { rate, toYear: target.year, years }
}

/** Reihe auf 100 im ersten Feld; null, wenn der Startwert fehlt oder nicht positiv ist */
export function indexed(values: Series): Series | null {
  const base = values[0]
  if (base == null || base <= 0) return null
  return values.map(value => (value == null ? null : (value / base) * 100))
}

/**
 * Grenzen für die Balken der Jahresraten. Ein Ausreißer (Gewinn nach einem
 * Fast-Nulljahr: +900 %) würde alle übrigen Jahre zu Strichen drücken; er wird
 * deshalb abgeschnitten gezeichnet. Die Grenze liegt beim Vierfachen der
 * mittleren Rate, mindestens bei 60 und höchstens bei 300 %. Sie greift erst,
 * wenn ein Wert deutlich darüber liegt, sonst bleibt die Achse frei.
 */
export function clipRange(values: Series): { min: number; max: number } | undefined {
  const sizes = values.filter((v): v is number => v != null).map(Math.abs).sort((a, b) => a - b)
  if (sizes.length === 0) return undefined
  const middle = Math.floor(sizes.length / 2)
  const median = sizes.length % 2 === 0 ? (sizes[middle - 1] + sizes[middle]) / 2 : sizes[middle]
  const cap = Math.ceil(Math.min(300, Math.max(60, median * 4)) / 10) * 10
  return sizes[sizes.length - 1] > cap * 1.5 ? { min: -cap, max: cap } : undefined
}
