// Plausibilitäts-Check des Aktien-Simulators. Ausführen: npm run test:simulator
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  SIM_SERIE,
  SIM_STANDARD,
  anteilSchlechterAlsMarkt,
  gewinnerAnzahl,
  kanalSerie,
  leseEinstellungen,
  marktKennzahlen,
  mulberry32,
  simuliereEndwerte,
  teilSeed,
  wuerfleDepot,
  wuerfleSerie,
} from './aktienSimulator'

const ZIEL = { 1: 92, 10: 83, 50: 72, 100: 59 } as const
const TOLERANZ = 5

function schlechterAlsMarkt(endwerte: Float64Array, n: number, seed: number): number {
  const markt = endwerte.reduce((s, w) => s + w, 0) / endwerte.length
  return anteilSchlechterAlsMarkt(wuerfleSerie(endwerte, n, SIM_SERIE, mulberry32(teilSeed(seed, kanalSerie(1)))), markt) * 100
}

test('gleicher Seed, gleiche Aktien', () => {
  const a = simuliereEndwerte({ jahre: 30, sigma: 0.45, seed: 123 })
  const b = simuliereEndwerte({ jahre: 30, sigma: 0.45, seed: 123 })
  const c = simuliereEndwerte({ jahre: 30, sigma: 0.45, seed: 124 })
  assert.deepEqual(a, b)
  assert.notDeepEqual(a, c)
})

test('Simulation mit festem Seed, 45 % Schwankung, 30 Jahre', () => {
  const endwerte = simuliereEndwerte({ jahre: 30, sigma: 0.45, seed: SIM_STANDARD.seed })
  const k = marktKennzahlen(endwerte, 30)
  assert.equal(endwerte.length, 1000)
  assert.ok(k.anteilMinus >= 0.55 && k.anteilMinus <= 0.65, `Anteil im Minus ${k.anteilMinus}`)
  assert.ok(k.median < 1, `Median ${k.median}`)
  assert.ok(k.markt > 7, `Durchschnitt ${k.markt}`)
  assert.ok(k.gewinner > 20 && k.gewinner < 80, `Gewinner ${k.gewinner}`)

  for (const [n, ziel] of Object.entries(ZIEL)) {
    const anteil = schlechterAlsMarkt(endwerte, Number(n), SIM_STANDARD.seed)
    assert.ok(Math.abs(anteil - ziel) <= TOLERANZ, `${n} Aktien: ${anteil.toFixed(1)} % schlechter als der Markt, erwartet ${ziel} %`)
  }
})

test('Depot: n verschiedene Aktien, Endwert ist der Durchschnitt', () => {
  const endwerte = simuliereEndwerte({ jahre: 30, sigma: 0.45, seed: 9 })
  const depot = wuerfleDepot(endwerte, 250, mulberry32(1))
  assert.equal(new Set(depot.aktien).size, 250)
  const erwartet = depot.aktien.reduce((s, i) => s + endwerte[i], 0) / 250
  assert.ok(Math.abs(depot.endwert - erwartet) < 1e-12)
  // Mit demselben Zufall enthält das größere Depot das kleinere
  assert.deepEqual(wuerfleDepot(endwerte, 10, mulberry32(1)).aktien, depot.aktien.slice(0, 10))
})

test('Video-Daten: Kategorien, 43 Gewinner und Anteile schlechter als der Markt', () => {
  const datei = JSON.parse(readFileSync(new URL('../../public/data/skew/zahlen_ergebnis.json', import.meta.url), 'utf8')) as {
    aktien: { zahl: number; endwert_eur: number; rang: number; kategorie: string; verlauf: number[] }[]
  }
  const aktien = [...datei.aktien].sort((a, b) => a.zahl - b.zahl)
  assert.equal(aktien.length, 1000)
  assert.ok(aktien.every(a => a.verlauf.length === 31 && a.verlauf[0] === 1))
  assert.deepEqual(aktien.map(a => a.rang).sort((a, b) => a - b), aktien.map((_, i) => i + 1))

  const endwerte = Float64Array.from(aktien.map(a => a.verlauf[30]))
  assert.equal(gewinnerAnzahl(endwerte, 30), aktien.filter(a => a.kategorie === 'gold').length)
  assert.equal(aktien.filter(a => a.kategorie === 'rot').length, aktien.filter(a => a.endwert_eur < 1).length)

  for (const [n, ziel] of Object.entries(ZIEL)) {
    const anteil = schlechterAlsMarkt(endwerte, Number(n), 42)
    assert.ok(Math.abs(anteil - ziel) <= TOLERANZ, `${n} Aktien: ${anteil.toFixed(1)} %, erwartet ${ziel} %`)
  }
})

test('URL-Einstellungen werden begrenzt', () => {
  assert.deepEqual(leseEinstellungen(new URLSearchParams('')), SIM_STANDARD)
  assert.deepEqual(leseEinstellungen(new URLSearchParams('n=999&vol=5&jahre=12.6&seed=77')), { n: 250, vol: 20, jahre: 13, seed: 77 })
  assert.deepEqual(leseEinstellungen(new URLSearchParams('n=abc&seed=-3')), SIM_STANDARD)
})
