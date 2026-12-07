// Prüft den Rechenkern des Altersvorsorgedepot-Rechners gegen von Hand
// nachgerechnete Werte aus dem Gesetz. Ausführen: npm run test:av-depot
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  AV_STANDARD,
  berechne,
  bereinige,
  einkommensteuer2026,
  foerderung,
  grundzulage,
  kinderzulage,
  kostenGrenze,
  kostenWirkung,
  leseEingaben,
  schaetzeZvE,
  schreibeEingaben,
  type AvEingaben,
} from './avDepot'

const nahe = (ist: number, soll: number, toleranz = 0.01) =>
  assert.ok(Math.abs(ist - soll) <= toleranz, `erwartet ${soll}, bekommen ${ist}`)

test('Grundzulage nach § 84 EStG: 50 % bis 360 €, 25 % bis 1.800 €', () => {
  assert.equal(grundzulage(100), 0, 'unter dem Mindesteigenbeitrag von 120 € gibt es nichts')
  assert.equal(grundzulage(120), 60)
  assert.equal(grundzulage(360), 180)
  assert.equal(grundzulage(1200), 390)
  assert.equal(grundzulage(1800), 540)
  assert.equal(grundzulage(2400), 540, 'über 1.800 € steigt die Zulage nicht mehr')
})

test('Kinderzulage nach § 85 EStG: je Kind 100 % des Beitrags, höchstens 300 €', () => {
  assert.equal(kinderzulage(1200, 2), 600)
  assert.equal(kinderzulage(240, 1), 240)
  assert.equal(kinderzulage(300, 3), 900)
  assert.equal(kinderzulage(100, 1), 0)
  assert.equal(kinderzulage(1200, 0), 0)
})

test('Einkommensteuertarif 2026: Eckwerte und nahtlose Zonengrenzen', () => {
  assert.equal(einkommensteuer2026(12_348), 0)
  assert.equal(einkommensteuer2026(17_799), 1034)
  assert.equal(einkommensteuer2026(17_800), 1035)
  assert.equal(einkommensteuer2026(69_878), 18_213)
  assert.equal(einkommensteuer2026(69_879), 18_213)
  assert.equal(einkommensteuer2026(80_000), 22_464)
  // 42 % und 45 % schließen aneinander an
  nahe(einkommensteuer2026(277_826) - einkommensteuer2026(277_825), 0, 1)
})

test('Günstigerprüfung: Erstattung nur, wenn der Abzug mehr spart als die Zulage', () => {
  // Spitzensteuersatz: (1.800 + 540) × 42 % = 983 €, davon 540 € schon als Zulage
  const hoch = foerderung({ eigenbeitrag: 1800, kinder: 0, zvE: 80_000, mitBonus: false })
  assert.equal(hoch.zulagen, 540)
  assert.equal(hoch.steuerersparnis, 983)
  assert.equal(hoch.erstattung, 443)

  // Kleines Einkommen: Abzug spart 391 €, weniger als die Zulage
  const niedrig = foerderung({ eigenbeitrag: 1800, kinder: 0, zvE: 15_000, mitBonus: false })
  assert.equal(niedrig.steuerersparnis, 391)
  assert.equal(niedrig.erstattung, 0)

  // Der Einsteigerbonus zählt nicht in die Günstigerprüfung
  const jung = foerderung({ eigenbeitrag: 1800, kinder: 0, zvE: 80_000, mitBonus: true })
  assert.equal(jung.bonus, 200)
  assert.equal(jung.zulagen, 740)
  assert.equal(jung.erstattung, 443)

  // Kinderzulage erhöht den Abzug und wird gegengerechnet
  const familie = foerderung({ eigenbeitrag: 1800, kinder: 2, zvE: 80_000, mitBonus: false })
  assert.equal(familie.zulagen, 1140)
  assert.equal(familie.steuerersparnis, Math.floor(0.42 * 80_000 - 11_135.63) - Math.floor(0.42 * (80_000 - 2940) - 11_135.63))
  assert.equal(familie.erstattung, familie.steuerersparnis - 1140)
})

test('Ohne Rendite und Kosten: Depot = Beiträge plus Zulagen, Sparplan = Beiträge', () => {
  const e: AvEingaben = { ...AV_STANDARD, alter: 30, rentenalter: 67, beitrag: 100, rendite: 0, kosten: 0, kostenEtf: 0, erstattungAnlegen: false }
  const r = berechne(e)
  assert.equal(r.jahre, 37)
  assert.equal(r.summeEigenbeitrag, 44_400)
  assert.equal(r.summeZulagen, 37 * 390)
  nahe(r.av.brutto, 44_400 + 37 * 390)
  nahe(r.etf.brutto, 44_400)
  nahe(r.etf.steuer, 0)
  nahe(r.av.netto, (44_400 + 37 * 390) * 0.8)
  assert.equal(r.auszahlJahre, 18)
  assert.equal(r.verlauf.length, 37)
  nahe(r.verlauf[36].av, r.av.brutto)
})

test('Einsteigerbonus nur unter 25 und nur im ersten Jahr', () => {
  const jung = berechne({ ...AV_STANDARD, alter: 24 })
  const alt = berechne({ ...AV_STANDARD, alter: 25 })
  assert.equal(jung.erstesJahr.bonus, 200)
  assert.equal(alt.erstesJahr.bonus, 0)
  nahe(jung.summeZulagen, 43 * 390 + 200)
})

test('Kinderzulage läuft nur, solange Kindergeld fließt', () => {
  const r = berechne({ ...AV_STANDARD, kinder: 2, kinderJahre: 10 })
  nahe(r.summeZulagen, 37 * 390 + 10 * 600)
})

test('Steuererstattung landet im Nebendepot, wenn sie angelegt wird', () => {
  const basis: AvEingaben = { ...AV_STANDARD, brutto: 90_000, beitrag: 150, rendite: 0, kosten: 0, kostenEtf: 0 }
  const mit = berechne({ ...basis, erstattungAnlegen: true })
  const ohne = berechne({ ...basis, erstattungAnlegen: false })
  assert.ok(mit.erstesJahr.erstattung > 0)
  nahe(mit.neben.brutto, mit.summeErstattung)
  nahe(mit.neben.steuer, 0)
  assert.equal(ohne.neben.brutto, 0)
  nahe(mit.vorteil - ohne.vorteil, mit.summeErstattung)
})

test('Freies Depot: 70 % des Gewinns steuerpflichtig, Pauschbetrag je Auszahljahr', () => {
  const basis: AvEingaben = { ...AV_STANDARD, beitrag: 150, rendite: 7, kostenEtf: 0 }
  const ohne = berechne({ ...basis, pauschbetrag: false })
  const gewinn = ohne.etf.brutto - ohne.etf.eingezahlt
  nahe(ohne.etf.steuer, gewinn * 0.7 * 0.26375, 0.01)
  const mit = berechne({ ...basis, pauschbetrag: true })
  nahe(ohne.etf.steuer - mit.etf.steuer, 18 * 1000 * 0.26375, 0.01)
})

test('Mehr Kosten bringen weniger, die Kostengrenze trifft den Nullpunkt', () => {
  const guenstig = berechne({ ...AV_STANDARD, kosten: 0.1 })
  const teuer = berechne({ ...AV_STANDARD, kosten: 1.5 })
  assert.ok(guenstig.vorteil > teuer.vorteil)

  const grenze = kostenGrenze(AV_STANDARD)
  assert.ok(grenze > 1 && grenze < 1.5, `Kostengrenze im Standardfall bei rund 1,2 %, bekommen ${grenze}`)
  // Knapp darunter lohnt es sich noch, knapp darüber nicht mehr
  assert.ok(berechne({ ...AV_STANDARD, kosten: 1.15 }).vorteil > 0)
  assert.ok(berechne({ ...AV_STANDARD, kosten: 1.3 }).vorteil < 0)
  // Hohe Steuer im Ruhestand und kaum Förderung: kein Vorteil, selbst ohne Kosten
  assert.equal(kostenGrenze({ ...AV_STANDARD, steuerRente: 42, brutto: 20_000, alter: 60 }), 0)
  // Kleiner Beitrag mit Kindern: die Förderung trägt auch sehr hohe Kosten
  assert.equal(kostenGrenze({ ...AV_STANDARD, beitrag: 10, kinder: 3, kinderJahre: 25, alter: 45 }), Infinity)
  const wirkung = kostenWirkung({ ...AV_STANDARD, kosten: 0.5, aktionJahre: 3 })
  assert.ok(wirkung.aktionWert > 0)
  assert.ok(wirkung.kostenLast > 0)
  assert.equal(kostenWirkung({ ...AV_STANDARD, kosten: 0, aktionJahre: 0 }).kostenLast, 0)
})

test('Aktion: Kosten fallen erst nach den Aktionsjahren an', () => {
  const immer = berechne({ ...AV_STANDARD, kosten: 0.5, aktionJahre: 0 })
  const aktion = berechne({ ...AV_STANDARD, kosten: 0.5, aktionJahre: 5 })
  const frei = berechne({ ...AV_STANDARD, kosten: 0, aktionJahre: 0 })
  assert.ok(aktion.av.brutto > immer.av.brutto)
  assert.ok(aktion.av.brutto < frei.av.brutto)
  // Fünf Jahre Aktion sind über 37 Jahre deutlich weniger wert, als die Kosten danach ausmachen
  assert.ok(aktion.av.brutto - immer.av.brutto < frei.av.brutto - aktion.av.brutto)
})

test('Schätzung des zu versteuernden Einkommens', () => {
  assert.equal(schaetzeZvE(50_000), 50_000 - 1266 - 10_000)
  assert.equal(schaetzeZvE(100_000), Math.round(100_000 - 1266 - 13_950 - (100_000 - 69_750) * 0.093))
  assert.equal(schaetzeZvE(0), 0)
  // Eigener Wert aus dem Steuerbescheid geht vor
  assert.equal(berechne({ ...AV_STANDARD, zvE: 60_000 }).zvE, 60_000)
})

test('Eingaben: Grenzen und Link hin und zurück', () => {
  const wild = bereinige({ alter: 5, rentenalter: 99, beitrag: 1000, kosten: 0.15000000000000002, rendite: Number.NaN })
  assert.equal(wild.alter, 18)
  assert.equal(wild.rentenalter, 70)
  assert.equal(wild.beitrag, 150)
  assert.equal(wild.kosten, 0.15)
  assert.equal(wild.rendite, AV_STANDARD.rendite)

  const e: AvEingaben = { ...AV_STANDARD, alter: 41, kinder: 2, kosten: 0.35, aktionJahre: 3, erstattungAnlegen: false, zvE: 52_500 }
  const werte = schreibeEingaben(e)
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(werte)) if (v !== null) params.set(k, String(v))
  assert.deepEqual(leseEingaben(params), e)
  assert.deepEqual(leseEingaben(new URLSearchParams()), AV_STANDARD)
  assert.ok(Object.values(schreibeEingaben(AV_STANDARD)).every(v => v === null))
})
