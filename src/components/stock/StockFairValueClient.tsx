// src/components/stock/StockFairValueClient.tsx
// Ansicht "DCF-Rechner" im Bereich Bewertung: Was ist die Aktie wert, wenn
// meine Annahmen eintreffen? Ein Wert je Aktie (Gewinn, Free Cashflow,
// operativer Cashflow oder Owner Earnings) wächst einige Jahre, wird am Ende
// mit einem Vielfachen bewertet und mit der gewünschten Rendite auf heute
// abgezinst.
//
// Gerechnet wird in lib/fairValueModel, demselben Modell wie im Rechner unter
// "DCF" in der Seitenleiste. Vorbelegt sind der Wert je Aktie der letzten zwölf
// Monate und das Vielfache am Ende: der Median der letzten Jahre, beim KGV
// höchstens 40. Anders als der große Rechner startet dieser Tab auch beim Gewinn
// nicht zehn Prozent unter dem heutigen KGV: Ein Vielfaches, das am heutigen
// Kurs hängt, kürzt den Kurs aus der Rückrechnung heraus, und "Was im heutigen
// Kurs steckt" zeigt dann bei jeder Aktie fast dieselbe Zahl. Das Wachstum trägt
// der Nutzer selbst ein, denn daran hängt das Ergebnis. Bis dahin zeigt der
// Rechner, wie viel Wachstum im heutigen Kurs steckt. Nur ein Direktlink mit
// ?basis=… belegt auch das Wachstum vor, wenn es zwischen 0 und 25 % pro Jahr liegt.
'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { ChevronDownIcon } from '@heroicons/react/24/outline'
import { currencySymbol } from '@/lib/displayFormat'
import {
  FALLBACK_FCF_MULTIPLE, FALLBACK_OCF_MULTIPLE, buildProjection, impliedGrowth, loadValuationBasis,
  type CalculatorMode, type MultipleMedian, type ProjectionResult, type ValuationBasis,
} from '@/lib/fairValueModel'
import SeriesChart, { DeltaTag, type ChartConfig } from './SeriesChart'
import { currencyName, money, num, pct } from './format'
import './stock.css'

interface ModeDef {
  id: CalculatorMode
  label: string
  /** Name des Werts je Aktie */
  base: string
  /** Name des Vielfachen */
  multiple: string
  /** Kurzform des Vielfachen für Tabellenköpfe */
  short: string
  /** Zeitraum des Ausgangswerts */
  period: (basis: ValuationBasis) => string
}

const MODES: ModeDef[] = [
  { id: 'earnings', label: 'Gewinn', base: 'Gewinn je Aktie', multiple: 'KGV', short: 'KGV', period: () => 'letzte 12 Monate' },
  { id: 'cashflow', label: 'Free Cash Flow', base: 'Free Cash Flow je Aktie', multiple: 'Kurs/Free Cash Flow', short: 'Kurs/FCF', period: () => 'letzte 12 Monate' },
  { id: 'opcashflow', label: 'Operativer Cashflow', base: 'Operativer Cashflow je Aktie', multiple: 'Kurs/Cashflow (KCV)', short: 'KCV', period: () => 'letzte 12 Monate' },
  { id: 'ownerearnings', label: 'Owner Earnings', base: 'Owner Earnings je Aktie', multiple: 'Kurs/Owner Earnings', short: 'Kurs/OE', period: basis => (basis.ownerEarnings ? `Geschäftsjahr ${basis.ownerEarnings.period}` : 'letztes Geschäftsjahr') },
]

interface ModeFacts {
  base: number | null
  /** Wachstum der letzten Jahre in % pro Jahr */
  growth: number | null
  growthYears: number
  /** Vielfaches zum heutigen Kurs */
  current: number | null
  median: MultipleMedian | null
  /** Vorbelegung des Vielfachen, null wenn sich keine begründen lässt */
  startMultiple: number | null
  /** Woher die Vorbelegung stammt: Median der letzten Jahre, gekürzter Median oder Richtwert ohne Historie */
  startSource: 'median' | 'capped' | 'guide' | null
}

/** Höher startet das KGV am Ende nicht, auch wenn der Median der letzten Jahre darüber liegt */
const MAX_START_PE = 40

function factsOf(basis: ValuationBasis, mode: CalculatorMode): ModeFacts {
  const facts = rawFactsOf(basis, mode)
  // Bei einem Verlust sagt die "Wachstumsrate" der Vorjahre nichts (sie misst dann, wie sich Verluste verändern)
  return facts.base != null && facts.base > 0 ? facts : { ...facts, growth: null }
}

function rawFactsOf(basis: ValuationBasis, mode: CalculatorMode): ModeFacts {
  const positive = (value: number) => (Number.isFinite(value) && value > 0 ? value : null)
  if (mode === 'earnings') {
    const median = basis.peMultiple5YMedian
    return {
      base: basis.epsTTM || null,
      growth: basis.epsGrowth5Y || null,
      growthYears: 5,
      current: positive(basis.peTTM),
      median,
      // Median der letzten Jahre, höchstens MAX_START_PE. Ohne Historie bleibt das Feld leer:
      // Ein Start beim heutigen KGV (mit oder ohne Abschlag) hängt am Kurs, und die
      // Rückrechnung "Was im heutigen Kurs steckt" ergibt dann bei jeder Aktie dasselbe.
      startMultiple: median ? Math.min(MAX_START_PE, median.value) : null,
      startSource: median ? (median.value > MAX_START_PE ? 'capped' : 'median') : null,
    }
  }
  if (mode === 'cashflow') {
    return {
      base: basis.fcfPerShare || null,
      growth: basis.fcfGrowth5Y || null,
      growthYears: 5,
      current: positive(basis.fcfYield) ? 100 / basis.fcfYield : null,
      median: basis.fcfMultiple5YMedian,
      startMultiple: basis.fcfMultiple5YMedian?.value ?? FALLBACK_FCF_MULTIPLE,
      startSource: basis.fcfMultiple5YMedian ? 'median' : 'guide',
    }
  }
  if (mode === 'opcashflow') {
    return {
      base: basis.ocfPerShare || null,
      growth: basis.ocfGrowth5Y || null,
      growthYears: 5,
      current: positive(basis.ocfYield) ? 100 / basis.ocfYield : null,
      median: basis.ocfMultiple5YMedian,
      startMultiple: basis.ocfMultiple5YMedian?.value ?? FALLBACK_OCF_MULTIPLE,
      startSource: basis.ocfMultiple5YMedian ? 'median' : 'guide',
    }
  }
  const oe = basis.ownerEarnings
  return {
    base: oe ? oe.perShare : null,
    growth: oe?.growth ?? null,
    growthYears: oe?.growthYears ?? 0,
    current: oe && positive(oe.yieldPct) ? 100 / oe.yieldPct : null,
    median: oe?.multipleMedian ?? null,
    startMultiple: oe?.multipleMedian?.value ?? FALLBACK_FCF_MULTIPLE,
    startSource: oe?.multipleMedian ? 'median' : 'guide',
  }
}

/** Mehr als das lässt sich nicht zehn Jahre fortschreiben, weniger als null ist keine Wachstumsannahme */
const growthUsable = (growth: number | null): growth is number => growth != null && growth >= 0 && growth <= 25

interface ModeInputs { base: string; growth: string; multiple: string }
type Inputs = Record<CalculatorMode, ModeInputs>

const de = (value: number, digits: number) => value.toFixed(digits).replace('.', ',')
const parse = (text: string): number => (text.trim() === '' ? NaN : Number(text.replace(/\s/g, '').replace(',', '.')))

function prefill(basis: ValuationBasis, linkedMode: CalculatorMode | undefined): Inputs {
  const of = (mode: CalculatorMode): ModeInputs => {
    const facts = factsOf(basis, mode)
    return {
      base: facts.base != null ? de(facts.base, 2) : '',
      // Nur beim Direktlink auf diese Grundlage, sonst entscheidet der Nutzer
      growth: mode === linkedMode && growthUsable(facts.growth) ? de(facts.growth, 1) : '',
      multiple: facts.base != null && facts.startMultiple != null ? de(facts.startMultiple, 1) : '',
    }
  }
  return { earnings: of('earnings'), cashflow: of('cashflow'), opcashflow: of('opcashflow'), ownerearnings: of('ownerearnings') }
}

/** Erste Grundlage mit positivem Wert je Aktie; bei Verlust und negativem Cashflow bleibt es beim Gewinn */
function firstUsableMode(basis: ValuationBasis): CalculatorMode {
  for (const mode of MODES) {
    const base = factsOf(basis, mode.id).base
    if (base != null && base > 0) return mode.id
  }
  return 'earnings'
}

function NumberField({ id, label, value, unit, invalid, placeholder, onChange, children }: {
  id: string
  label: string
  value: string
  unit?: string
  invalid?: boolean
  placeholder?: string
  onChange: (value: string) => void
  children?: React.ReactNode
}) {
  return (
    <div className="st-field">
      <label htmlFor={id}>{label}</label>
      <span className="st-input" data-invalid={invalid ? 'true' : undefined}>
        <input
          id={id}
          className="st-num"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          aria-invalid={invalid || undefined}
          onChange={event => onChange(event.target.value)}
        />
        {unit && <span>{unit}</span>}
      </span>
      {children && <div className="st-fhint">{children}</div>}
    </div>
  )
}

function Stepper({ label, text, onMinus, onPlus, canMinus, canPlus, children }: {
  label: string
  text: string
  onMinus: () => void
  onPlus: () => void
  canMinus: boolean
  canPlus: boolean
  children?: React.ReactNode
}) {
  return (
    <div className="st-field">
      <span className="st-flabel">{label}</span>
      <span className="st-stepper" role="group" aria-label={label}>
        <button type="button" onClick={onMinus} disabled={!canMinus} aria-label={`${label} verringern`}>−</button>
        <output className="st-num" aria-live="polite">{text}</output>
        <button type="button" onClick={onPlus} disabled={!canPlus} aria-label={`${label} erhöhen`}>+</button>
      </span>
      {children && <div className="st-fhint">{children}</div>}
    </div>
  )
}

export default function StockFairValueClient({ ticker, initialMode }: { ticker: string; initialMode?: CalculatorMode }) {
  const [basis, setBasis] = useState<ValuationBasis | null>(null)
  const [loading, setLoading] = useState(true)
  const [mode, setMode] = useState<CalculatorMode>(initialMode ?? 'earnings')
  const [inputs, setInputs] = useState<Inputs | null>(null)
  const [desiredReturn, setDesiredReturn] = useState('10')
  const [years, setYears] = useState(10)
  const [marginOfSafety, setMarginOfSafety] = useState(0)
  const [showMore, setShowMore] = useState(false)
  const [decay, setDecay] = useState('0')
  const [floor, setFloor] = useState('3')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setBasis(null)
    setInputs(null)
    loadValuationBasis(ticker)
      .then(data => {
        if (cancelled) return
        // Ohne Kurs gibt es nichts zu vergleichen
        if (!(data.price > 0)) { setBasis(null); return }
        setBasis(data)
        setInputs(prefill(data, initialMode))
        const wanted = initialMode && factsOf(data, initialMode).base != null ? initialMode : firstUsableMode(data)
        setMode(wanted)
      })
      .catch(() => { if (!cancelled) setBasis(null) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [ticker, initialMode])

  const def = MODES.find(item => item.id === mode) ?? MODES[0]
  const current = inputs?.[mode] ?? null
  const setField = (field: keyof ModeInputs, value: string) =>
    setInputs(previous => (previous ? { ...previous, [mode]: { ...previous[mode], [field]: value } } : previous))

  const parsed = useMemo(() => ({
    base: current ? parse(current.base) : NaN,
    growth: current ? parse(current.growth) : NaN,
    multiple: current ? parse(current.multiple) : NaN,
    desired: parse(desiredReturn),
    decay: parse(decay),
    floor: parse(floor),
  }), [current, desiredReturn, decay, floor])

  // Was die Rechnung verhindert, als ein Satz für das Ergebnisfeld. Das Wachstum wird getrennt
  // geprüft: Auch ohne Wachstum lässt sich zeigen, wie viel davon im heutigen Kurs steckt.
  const problem: string | null = !basis || !current ? null
    : mode === 'ownerearnings' && !basis.ownerEarnings ? (basis.ownerEarningsNote ?? 'Für diese Aktie lassen sich Owner Earnings nicht schätzen.')
    : !Number.isFinite(parsed.base) ? `Trag den Wert für "${def.base}" ein.`
    : parsed.base <= 0 ? `Mit einem negativen Wert für "${def.base}" lässt sich so kein Wert rechnen. Wähle eine andere Grundlage oder trag den Wert ein, den du in einem normalen Jahr erwartest.`
    : !Number.isFinite(parsed.multiple) || parsed.multiple <= 0 ? `Trag ein, mit welchem Vielfachen (${def.multiple}) die Aktie am Ende bewertet sein soll.`
    : !Number.isFinite(parsed.desired) || parsed.desired <= -100 || parsed.desired > 100 ? 'Trag die Rendite pro Jahr ein, die du erreichen willst.'
    : null
  const growthMissing = !current || current.growth.trim() === ''
  const growthProblem: string | null = growthMissing ? null
    : !Number.isFinite(parsed.growth) || parsed.growth <= -100 || parsed.growth > 200 ? 'Das Wachstum muss eine Zahl zwischen −100 und 200 % pro Jahr sein.'
    : null

  const settings = useMemo(() => {
    if (!basis || problem) return null
    return {
      base: parsed.base,
      desiredReturn: parsed.desired / 100,
      currentPrice: basis.price,
      years,
      decay: Number.isFinite(parsed.decay) ? Math.max(0, Math.min(100, parsed.decay)) / 100 : 0,
      terminalGrowth: Number.isFinite(parsed.floor) ? parsed.floor / 100 : 0.03,
      marginOfSafety,
    }
  }, [basis, problem, parsed, years, marginOfSafety])

  const project = useMemo(
    () => (settings ? (growthPercent: number, multiple: number): ProjectionResult => buildProjection({ ...settings, growth: growthPercent / 100, multiple }) : null),
    [settings],
  )
  const result = useMemo(
    () => (project && !growthMissing && !growthProblem ? project(parsed.growth, parsed.multiple) : null),
    [project, growthMissing, growthProblem, parsed.growth, parsed.multiple],
  )
  // So viel Wachstum pro Jahr steckt im heutigen Kurs (in Prozent)
  const implied = useMemo(() => {
    const growth = settings ? impliedGrowth({ ...settings, multiple: parsed.multiple }) : null
    return growth == null ? null : growth * 100
  }, [settings, parsed.multiple])

  const symbol = currencySymbol(basis?.currency ?? 'USD')
  const price = (value: number | null | undefined) => money(value, symbol, value != null && Math.abs(value) >= 1000 ? 0 : 2)

  const head = (
    <div className="st-sechead">
      <h2>DCF-Rechner</h2>
      <span className="text-xs text-theme-muted">
        {basis
          ? `Rechnet mit deinen Annahmen, Beträge in ${currencyName(basis.currency ?? 'USD')}${basis.convertedFrom ? `, Werte je Aktie umgerechnet aus ${basis.convertedFrom}` : ''}`
          : ''}
      </span>
      {basis && (
        <div className="st-ctrls">
          <div className="st-seg st-seg--scroll" role="group" aria-label="Grundlage der Rechnung">
            {MODES.map(item => (
              <button key={item.id} type="button" aria-pressed={mode === item.id} onClick={() => setMode(item.id)}>{item.label}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  )

  if (loading || !basis || !inputs || !current) {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <section className="st-card flex h-64 items-center justify-center px-4 text-center text-[13px] text-theme-muted">
          {loading ? 'Zahlen laden' : `Für ${ticker} liegen gerade kein Kurs und keine Zahlen vor, mit denen sich rechnen lässt.`}
        </section>
      </div>
    )
  }

  const facts = factsOf(basis, mode)
  const wanted = pct(parsed.desired, parsed.desired % 1 ? 1 : 0)
  const hintButton = (label: string, value: number, field: keyof ModeInputs, digits = 1) => (
    <button type="button" onClick={() => setField(field, de(value, digits))}>{label}</button>
  )

  // Woher das Vielfache am Ende stammt. Die Rückrechnung hängt an dieser einen Annahme,
  // deshalb nennt der Satz unter der Zahl den Median und den heutigen Wert dazu.
  const multipleOrigin = ((): string => {
    if (!Number.isFinite(parsed.multiple)) return ''
    const shown = (value: number) => de(value, 1)
    const today = facts.current != null ? `heute ${num(facts.current, 1)}` : null
    const median = facts.median ? `Median der letzten ${facts.median.years} Jahre ${num(facts.median.value, 1)}` : null
    const aside = (...parts: Array<string | null>) => {
      const list = parts.filter(Boolean)
      return list.length ? ` (${list.join(', ')})` : ''
    }
    if (facts.startMultiple != null && shown(parsed.multiple) === shown(facts.startMultiple)) {
      if (facts.startSource === 'median' && facts.median) return `, dem Median der letzten ${facts.median.years} Jahre${aside(today)}`
      if (facts.startSource === 'capped') return `${aside(median, today)}. Der Rechner startet höchstens bei ${MAX_START_PE}`
      if (facts.startSource === 'guide') return `, einem Richtwert${aside(today)}. Für einen Median fehlt die Historie`
    }
    if (facts.current != null && shown(parsed.multiple) === shown(facts.current)) return `, dem heutigen Wert${aside(median)}`
    return aside(median, today)
  })()

  // Wie sich der Wert ändert, wenn Wachstum oder Vielfaches anders ausfallen
  const growthSteps = [-4, -2, 0, 2, 4].map(delta => parsed.growth + delta).filter(g => g > -100)
  const multipleSteps = [0.8, 0.9, 1, 1.1, 1.2].map(factor => parsed.multiple * factor)

  const chart: ChartConfig | null = result ? {
    labels: [result.projections[0].year.slice(2)],
    series: [{ name: def.base, tone: 'a', values: [result.projections[0].value] }],
    kind: 'bars',
    unit: 'share',
    symbol,
    estimates: result.projections.slice(1).map(point => ({ label: point.year.slice(2), value: point.value })),
    minEvery: years > 12 ? 5 : 2,
    aria: `${def.base} nach deinen Annahmen, ${result.projections[0].year} bis ${result.projections[years].year}`,
    ariaFor: index => `${result.projections[index].year}: ${money(result.projections[index].value, symbol)}`,
    tipFor: index => ({
      title: index === 0 ? `Heute, ${def.period(basis)}` : `${result.projections[index].year}, nach deinen Annahmen`,
      value: money(result.projections[index].value, symbol),
      note: `Kurs bei ${def.multiple} ${num(parsed.multiple, 1)}: ${price(result.projections[index].price)}`,
    }),
  } : null

  return (
    <div className="stock-ui st-cq flex flex-col gap-3">
      {head}

      <div className="st-val">
        {/* ── Annahmen ── */}
        <section className="st-card st-val-in p-4" aria-label="Annahmen">
          <h3 className="mb-1 text-[13px] font-semibold text-theme-primary">Annahmen</h3>
          {mode === 'ownerearnings' && !basis.ownerEarnings ? (
            <p className="py-2 text-[13px] leading-relaxed text-theme-secondary">{basis.ownerEarningsNote}</p>
          ) : (
            <div className="st-fields">
              <NumberField
                id="fv-base" label={def.base} unit={symbol} value={current.base}
                invalid={!Number.isFinite(parsed.base) || parsed.base <= 0}
                onChange={value => setField('base', value)}
              >
                <span>{facts.base != null ? `${def.period(basis)}: ${money(facts.base, symbol)}` : 'Für diese Aktie liegt kein Wert vor.'}</span>
                {facts.base != null && current.base !== de(facts.base, 2) && hintButton('zurücksetzen', facts.base, 'base', 2)}
              </NumberField>

              <NumberField
                id="fv-growth" label="Wachstum pro Jahr" unit="%" value={current.growth} placeholder="eintragen"
                invalid={!!growthProblem}
                onChange={value => setField('growth', value)}
              >
                {facts.growth != null && (
                  growthUsable(facts.growth)
                    ? hintButton(`Schnitt ${facts.growthYears} Jahre ${pct(facts.growth, 1, true)}`, facts.growth, 'growth')
                    : <span>Schnitt {facts.growthYears} Jahre {pct(facts.growth, 1, true)}: taugt nicht als Annahme für {years} Jahre</span>
                )}
                {mode === 'earnings' && basis.analystEpsGrowth && (
                  growthUsable(basis.analystEpsGrowth.rate)
                    ? hintButton(`Analysten ${pct(basis.analystEpsGrowth.rate, 1, true)} bis ${basis.analystEpsGrowth.toYear}`, basis.analystEpsGrowth.rate, 'growth')
                    : <span>Analysten {pct(basis.analystEpsGrowth.rate, 1, true)} bis {basis.analystEpsGrowth.toYear}</span>
                )}
              </NumberField>

              <NumberField
                id="fv-multiple" label={`${def.multiple} am Ende`} value={current.multiple}
                invalid={!Number.isFinite(parsed.multiple) || parsed.multiple <= 0}
                onChange={value => setField('multiple', value)}
              >
                {facts.median && hintButton(`Median ${facts.median.years} Jahre ${num(facts.median.value, 1)}`, facts.median.value, 'multiple')}
                {facts.current != null && hintButton(`heute ${num(facts.current, 1)}`, facts.current, 'multiple')}
                {!facts.median && <span>{facts.current == null ? 'Für diese Aktie liegt keine Historie vor.' : 'Für einen Median fehlt die Historie.'}</span>}
              </NumberField>

              <NumberField
                id="fv-return" label="Gewünschte Rendite pro Jahr" unit="%" value={desiredReturn}
                invalid={!Number.isFinite(parsed.desired)}
                onChange={setDesiredReturn}
              >
                <span>Der Rechner sucht den Kurs, zu dem du diese Rendite erreichst.</span>
              </NumberField>

              <Stepper
                label="Jahre" text={String(years)}
                onMinus={() => setYears(value => Math.max(1, value - 1))} onPlus={() => setYears(value => Math.min(30, value + 1))}
                canMinus={years > 1} canPlus={years < 30}
              />

              <Stepper
                label="Sicherheitsmarge" text={pct(marginOfSafety, 0)}
                onMinus={() => setMarginOfSafety(value => Math.max(0, value - 5))} onPlus={() => setMarginOfSafety(value => Math.min(50, value + 5))}
                canMinus={marginOfSafety > 0} canPlus={marginOfSafety < 50}
              >
                <span>Abschlag auf das Ergebnis, falls die Annahmen zu optimistisch sind.</span>
              </Stepper>

              <div className="st-field">
                <button
                  type="button" aria-expanded={showMore} onClick={() => setShowMore(value => !value)}
                  className="col-span-2 flex items-center gap-1 justify-self-start text-xs font-medium text-theme-muted transition-colors hover:text-theme-primary"
                >
                  Wachstum abflachen lassen
                  <ChevronDownIcon className={`h-3.5 w-3.5 transition-transform ${showMore ? 'rotate-180' : ''}`} />
                </button>
              </div>
              {showMore && (
                <>
                  <NumberField id="fv-decay" label="Wachstum sinkt je Jahr um" unit="%" value={decay} onChange={setDecay}>
                    <span>0 heißt: Das Wachstum bleibt alle Jahre gleich. Bei 10 werden aus 12 % im Folgejahr 10,8 %.</span>
                  </NumberField>
                  <NumberField id="fv-floor" label="aber nicht unter" unit="%" value={floor} onChange={setFloor}>
                    <span>Die Untergrenze gilt nur, wenn dein Wachstum darüber startet.</span>
                  </NumberField>
                </>
              )}
            </div>
          )}
        </section>

        {/* ── Ergebnis ── */}
        <section className="st-card st-val-out p-4" aria-label="Ergebnis" aria-live="polite">
          {problem || growthProblem ? (
            <>
              <h3 className="mb-2 text-[13px] font-semibold text-theme-primary">Fairer Wert nach deinen Annahmen</h3>
              <p className="py-4 text-[13px] leading-relaxed text-theme-secondary">{problem ?? growthProblem}</p>
            </>
          ) : result && chart ? (
            <>
              <h3 className="mb-2 text-[13px] font-semibold text-theme-primary">Fairer Wert nach deinen Annahmen</h3>
              <div className="st-verdict">
                <b className="st-num">{price(result.entryPrice)}</b>
                <DeltaTag delta={{ value: result.upside, text: pct(result.upside, 1, true) }} good />
                <span className="text-xs text-theme-muted">zum Kurs von {price(basis.price)}</span>
              </div>
              <p className="mt-1.5 max-w-[64ch] text-[13px] leading-relaxed text-theme-secondary">
                {result.upside >= 0
                  ? <>Zum heutigen Kurs wären es <b className="st-num font-medium text-theme-primary">{pct(result.cagr, 1, true)}</b> pro Jahr, mehr als die gewünschten {wanted}.</>
                  : <>Zum heutigen Kurs wären es <b className="st-num font-medium text-theme-primary">{pct(result.cagr, 1, true)}</b> pro Jahr. Für {wanted}{marginOfSafety > 0 ? ' samt Sicherheitsmarge' : ''} müsste der Kurs bei {price(result.entryPrice)} liegen.</>}
                {implied != null && <> Der heutige Kurs geht bei <b className="st-num font-medium text-theme-primary">{pct(implied, 1, true)}</b> Wachstum pro Jahr auf.</>}
                {' '}Dividenden sind nicht eingerechnet.
              </p>

              <dl className="st-steps st-steps--sum mt-3">
                <div><dt>{def.base} heute</dt><dd className="st-num">{money(parsed.base, symbol)}</dd></div>
                <div><dt>in {years} {years === 1 ? 'Jahr' : 'Jahren'} bei {pct(parsed.growth, 1, true)} pro Jahr{settings && settings.decay > 0 && parsed.growth / 100 > settings.terminalGrowth ? ', abflachend' : ''}</dt><dd className="st-num">{money(result.futureValue, symbol)}</dd></div>
                <div><dt>Kurs dann, bei {def.multiple} {num(parsed.multiple, 1)}</dt><dd className="st-num">{price(result.futurePrice)}</dd></div>
                <div><dt>heute wert, bei {wanted} Rendite pro Jahr</dt><dd className="st-num">{price(result.entryPriceRaw)}</dd></div>
                {marginOfSafety > 0 && (
                  <div><dt>nach {pct(marginOfSafety, 0)} Sicherheitsmarge</dt><dd className="st-num">{price(result.entryPrice)}</dd></div>
                )}
              </dl>

              <div className="mt-3 text-[11.5px] text-theme-muted">{def.base} nach deinen Annahmen</div>
              <SeriesChart config={chart} />
            </>
          ) : (
            <>
              <h3 className="mb-2 text-[13px] font-semibold text-theme-primary">Was im heutigen Kurs steckt</h3>
              <div className="st-verdict">
                <b className="st-num">{implied != null ? pct(implied, 1, true) : '–'}</b>
                <span className="text-xs text-theme-muted">Wachstum pro Jahr, beim Kurs von {price(basis.price)}</span>
              </div>
              <p className="mt-1.5 max-w-[64ch] text-[13px] leading-relaxed text-theme-secondary">
                {implied != null
                  ? <>So stark muss der Wert &bdquo;{def.base}&ldquo; {years} {years === 1 ? 'Jahr' : 'Jahre'} lang wachsen, damit du zum heutigen Kurs auf {wanted} Rendite pro Jahr kommst. Gerechnet mit {marginOfSafety > 0 ? `${pct(marginOfSafety, 0)} Sicherheitsmarge und ` : ''}{def.multiple} {num(parsed.multiple, 1)} am Ende{multipleOrigin}.</>
                  : <>Mit diesen Annahmen geht die Rechnung bei keinem Wachstum zwischen −95 und 200 % pro Jahr auf.</>}
              </p>
              {(facts.growth != null || (mode === 'earnings' && basis.analystEpsGrowth)) && (
                <dl className="st-steps mt-3">
                  {facts.growth != null && (
                    <div><dt>Zum Vergleich: Schnitt der letzten {facts.growthYears} Jahre</dt><dd className="st-num">{pct(facts.growth, 1, true)}</dd></div>
                  )}
                  {mode === 'earnings' && basis.analystEpsGrowth && (
                    <div><dt>Analysten erwarten bis Geschäftsjahr {basis.analystEpsGrowth.toYear}</dt><dd className="st-num">{pct(basis.analystEpsGrowth.rate, 1, true)}</dd></div>
                  )}
                </dl>
              )}
              <p className="mt-3 text-[13px] leading-relaxed text-theme-muted">
                Trag dein Wachstum pro Jahr ein, dann steht hier der faire Wert.
              </p>
            </>
          )}
        </section>

        {/* ── Was, wenn es anders kommt ── */}
        {result && project && (
          <section className="st-card st-val-more" aria-label="Fairer Wert bei anderen Annahmen">
            <div className="px-4 pb-2 pt-4">
              <h3 className="text-[13px] font-semibold text-theme-primary">Wenn es anders kommt</h3>
              <p className="mt-0.5 text-xs text-theme-muted">
                Fairer Wert je nach Wachstum und {def.multiple}. Grün heißt: über dem heutigen Kurs von {price(basis.price)}.
              </p>
            </div>
            <div className="st-tablewrap">
              <table className="st-nums st-num st-sens">
                <thead>
                  <tr>
                    <th>Wachstum pro Jahr</th>
                    {multipleSteps.map((multiple, index) => <th key={index}>{def.short} {num(multiple, 1)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {growthSteps.map(growth => (
                    <tr key={growth}>
                      <td>{pct(growth, 1, true)}</td>
                      {multipleSteps.map((multiple, index) => {
                        const value = project(growth, multiple).entryPrice
                        const here = growth === parsed.growth && index === 2
                        return (
                          <td key={index} className={`${here ? 'st-here' : ''} ${value >= basis.price ? 'st-up' : ''}`}>{price(value)}</td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      <p className="text-xs leading-relaxed text-theme-muted">
        Das Ergebnis hängt allein von deinen Annahmen ab und ist keine Anlageberatung. Schon zwei Prozentpunkte mehr oder weniger Wachstum verschieben den Wert deutlich.
      </p>
    </div>
  )
}
