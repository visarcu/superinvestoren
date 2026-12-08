// Rechenkern des Altersvorsorgedepot-Rechners (/tools/altersvorsorgedepot-rechner).
// Regeln aus dem Altersvorsorgereformgesetz (BGBl. 2026 I Nr. 156, gilt ab 1.1.2027):
// § 84 EStG Grundzulage, § 85 Kinderzulage, § 86 Mindesteigenbeitrag,
// § 10a Sonderausgabenabzug mit Günstigerprüfung, § 22 Nr. 5 Besteuerung der Auszahlung,
// § 1 AltZertG Auszahlung ab 65 und Auszahlungsplan bis mindestens 85.
// Verglichen wird mit einem freien ETF-Sparplan bei gleichem Eigenbeitrag.
// Alles rechnet im Browser, ohne Daten von außen.

// Gesetzliche Werte

export const AV_REGELN = {
  /** § 86 EStG: darunter gibt es keine Zulage */
  mindestEigenbeitrag: 120,
  /** § 84 Satz 1 Nr. 1 EStG: 50 % auf die ersten 360 € */
  stufe1Bis: 360,
  stufe1Satz: 0.5,
  /** § 84 Satz 1 Nr. 2 EStG: 25 % von 360,01 € bis 1.800 € */
  stufe2Bis: 1800,
  stufe2Satz: 0.25,
  /** § 84 Satz 2 EStG: einmalig, wer zu Beginn des Beitragsjahres noch nicht 25 ist */
  einsteigerBonus: 200,
  einsteigerBonusBisAlter: 25,
  /** § 85 Abs. 1 EStG: 100 % der Beiträge, höchstens 300 € je Kind */
  kinderzulageMax: 300,
  /** § 10a Abs. 1 EStG: Beiträge bis 1.800 € zuzüglich Zulage abziehbar */
  sonderausgabenMax: 1800,
  /** § 1 Abs. 1 Nr. 2 AltZertG: Auszahlung nicht vor 65 (außer bei früherer gesetzlicher Altersrente), nicht erstmals nach 70 */
  rentenalterMin: 65,
  rentenalterMax: 70,
  /** § 1 Abs. 1 Nr. 4 Buchst. b AltZertG: Auszahlungsplan endet frühestens mit 85 */
  auszahlplanBis: 85,
  /** § 2a Abs. 2 AltZertG: Effektivkosten des Standarddepots höchstens 1,0 % */
  kostendeckelStandard: 1.0,
} as const

/** Kapitalertragsteuer 25 % plus 5,5 % Solidaritätszuschlag, ohne Kirchensteuer */
export const ABGELTUNGSTEUER = 0.25 * 1.055
/** § 20 Abs. 1 InvStG: 30 % der Erträge aus Aktienfonds bleiben steuerfrei */
export const TEILFREISTELLUNG_AKTIENFONDS = 0.3
/** § 20 Abs. 9 EStG */
export const SPARERPAUSCHBETRAG = 1000

// Einkommensteuer

/**
 * Tarifliche Einkommensteuer nach § 32a Abs. 1 EStG in der Fassung ab
 * Veranlagungszeitraum 2026 (Grundtarif, ohne Solidaritätszuschlag und
 * Kirchensteuer). Ein Tarif für 2027 stand bei Redaktionsschluss nicht im Gesetz.
 */
export function einkommensteuer2026(zvE: number): number {
  const x = Math.floor(Math.max(0, zvE))
  if (x <= 12_348) return 0
  if (x <= 17_799) {
    const y = (x - 12_348) / 10_000
    return Math.floor((914.51 * y + 1400) * y)
  }
  if (x <= 69_878) {
    const z = (x - 17_799) / 10_000
    return Math.floor((173.1 * z + 2397) * z + 1034.87)
  }
  if (x <= 277_825) return Math.floor(0.42 * x - 11_135.63)
  return Math.floor(0.45 * x - 19_470.38)
}

/**
 * Faustformel für Angestellte: zu versteuerndes Einkommen aus dem Jahresbrutto.
 * Abgezogen werden der Arbeitnehmer-Pauschbetrag (1.230 €), der Sonderausgaben-
 * Pauschbetrag (36 €) und pauschal die absetzbaren Sozialabgaben: rund 20 % bis
 * zur Beitragsbemessungsgrenze der Krankenversicherung, darüber nur noch der
 * Rentenbeitrag von 9,3 % bis zur Grenze der Rentenversicherung (Werte 2026).
 * Das ist eine Schätzung, kein Steuerbescheid.
 */
export function schaetzeZvE(brutto: number): number {
  const b = Math.max(0, brutto)
  const BBG_KV = 69_750
  const BBG_RV = 101_400
  const sozial = Math.min(b, BBG_KV) * 0.2 + Math.max(0, Math.min(b, BBG_RV) - BBG_KV) * 0.093
  return Math.max(0, Math.round(b - 1230 - 36 - sozial))
}

/** Steuer auf den nächsten Euro, auf volle Prozent gerundet nur für die Anzeige gedacht */
export function grenzsteuersatz(zvE: number): number {
  const schritt = 100
  return (einkommensteuer2026(zvE + schritt) - einkommensteuer2026(zvE)) / schritt
}

// Zulagen

/** § 84 Satz 1 EStG, ohne den Einsteigerbonus */
export function grundzulage(eigenbeitragJahr: number): number {
  const r = AV_REGELN
  if (eigenbeitragJahr < r.mindestEigenbeitrag) return 0
  const stufe1 = Math.min(eigenbeitragJahr, r.stufe1Bis) * r.stufe1Satz
  const stufe2 = Math.max(0, Math.min(eigenbeitragJahr, r.stufe2Bis) - r.stufe1Bis) * r.stufe2Satz
  return stufe1 + stufe2
}

/** § 85 Abs. 1 EStG: je Kind 100 % des Eigenbeitrags, höchstens 300 € */
export function kinderzulage(eigenbeitragJahr: number, kinder: number): number {
  const r = AV_REGELN
  if (eigenbeitragJahr < r.mindestEigenbeitrag || kinder <= 0) return 0
  return kinder * Math.min(eigenbeitragJahr, r.kinderzulageMax)
}

export type Foerderjahr = {
  eigenbeitrag: number
  grundzulage: number
  kinderzulage: number
  /** Einsteigerbonus, nur im ersten Jahr und nur unter 25 */
  bonus: number
  /** Alles, was der Staat ins Depot zahlt */
  zulagen: number
  /** Steuer, die der Sonderausgabenabzug rechnerisch spart */
  steuerersparnis: number
  /** Was das Finanzamt über die Zulage hinaus erstattet (Günstigerprüfung) */
  erstattung: number
}

/**
 * Förderung eines Beitragsjahres. Günstigerprüfung nach § 10a Abs. 2 EStG:
 * Abgezogen werden Eigenbeitrag (bis 1.800 €) plus Zulage. Spart das mehr
 * Steuer als die Zulage ausmacht, gibt es die Differenz als Erstattung.
 * Der Einsteigerbonus bleibt dabei außen vor (§ 10a Abs. 1 EStG, bisher Satz 5, ab 2027 Satz 6).
 */
export function foerderung(opts: { eigenbeitrag: number; kinder: number; zvE: number; mitBonus: boolean }): Foerderjahr {
  const eigenbeitrag = Math.max(0, opts.eigenbeitrag)
  const gz = grundzulage(eigenbeitrag)
  const kz = kinderzulage(eigenbeitrag, opts.kinder)
  const bonus = opts.mitBonus && gz > 0 ? AV_REGELN.einsteigerBonus : 0
  const zulageFuerPruefung = gz + kz
  const abzug = Math.min(eigenbeitrag, AV_REGELN.sonderausgabenMax) + zulageFuerPruefung
  const steuerersparnis = einkommensteuer2026(opts.zvE) - einkommensteuer2026(opts.zvE - abzug)
  const erstattung = Math.max(0, steuerersparnis - zulageFuerPruefung)
  return { eigenbeitrag, grundzulage: gz, kinderzulage: kz, bonus, zulagen: gz + kz + bonus, steuerersparnis, erstattung }
}

// Eingaben

export type AvEingaben = {
  /** Alter heute, volle Jahre */
  alter: number
  /** Beginn der Auszahlung, 65 bis 70 */
  rentenalter: number
  /** Eigenbeitrag im Monat, 10 bis 150 € (der geförderte Bereich) */
  beitrag: number
  /** Kinder, für die du Kindergeld bekommst */
  kinder: number
  /** Wie viele Jahre das Kindergeld noch läuft (für alle Kinder gleich gerechnet) */
  kinderJahre: number
  /** Bruttoeinkommen im Jahr */
  brutto: number
  /** Zu versteuerndes Einkommen aus dem Steuerbescheid; 0 = aus dem Brutto schätzen */
  zvE: number
  /** Wertentwicklung vor Kosten in Prozent pro Jahr */
  rendite: number
  /** Laufende Kosten des Altersvorsorgedepots in Prozent pro Jahr (nach einer Aktion) */
  kosten: number
  /** Jahre am Anfang, in denen eine Aktion die Kosten auf 0 % senkt */
  aktionJahre: number
  /** Laufende Kosten des freien ETF-Sparplans in Prozent pro Jahr */
  kostenEtf: number
  /** Steuersatz auf die Auszahlung im Ruhestand in Prozent */
  steuerRente: number
  /** Steuererstattung jedes Jahr in einen freien ETF-Sparplan legen */
  erstattungAnlegen: boolean
  /** Sparerpauschbetrag beim Entnehmen aus dem freien Depot nutzen */
  pauschbetrag: boolean
}

export const AV_STANDARD: AvEingaben = {
  alter: 30,
  rentenalter: 67,
  beitrag: 100,
  kinder: 0,
  kinderJahre: 15,
  brutto: 45_000,
  zvE: 0,
  rendite: 6,
  kosten: 0.2,
  aktionJahre: 0,
  kostenEtf: 0.2,
  steuerRente: 20,
  erstattungAnlegen: true,
  pauschbetrag: true,
}

export const AV_GRENZEN = {
  alter: { min: 18, max: 64, schritt: 1 },
  rentenalter: { min: AV_REGELN.rentenalterMin, max: AV_REGELN.rentenalterMax, schritt: 1 },
  beitrag: { min: 10, max: 150, schritt: 5 },
  kinder: { min: 0, max: 5, schritt: 1 },
  kinderJahre: { min: 1, max: 25, schritt: 1 },
  brutto: { min: 0, max: 200_000, schritt: 1000 },
  zvE: { min: 0, max: 300_000, schritt: 500 },
  rendite: { min: 0, max: 10, schritt: 0.5 },
  kosten: { min: 0, max: 2, schritt: 0.01 },
  aktionJahre: { min: 0, max: 10, schritt: 1 },
  kostenEtf: { min: 0, max: 1, schritt: 0.01 },
  steuerRente: { min: 0, max: 42, schritt: 1 },
} as const

type ZahlFeld = keyof typeof AV_GRENZEN

function begrenze(wert: number, feld: ZahlFeld): number {
  const { min, max, schritt } = AV_GRENZEN[feld]
  if (!Number.isFinite(wert)) return AV_STANDARD[feld]
  const gerastert = Math.round(wert / schritt) * schritt
  // Rundungsreste wie 0.15000000000000002 vermeiden
  return Math.min(max, Math.max(min, Math.round(gerastert * 1000) / 1000))
}

/** Bringt Eingaben in die erlaubten Bereiche (auch für Werte aus der URL) */
export function bereinige(e: Partial<AvEingaben>): AvEingaben {
  const roh = { ...AV_STANDARD, ...e }
  const sauber = { ...roh }
  for (const feld of Object.keys(AV_GRENZEN) as ZahlFeld[]) sauber[feld] = begrenze(Number(roh[feld]), feld)
  sauber.erstattungAnlegen = Boolean(roh.erstattungAnlegen)
  sauber.pauschbetrag = Boolean(roh.pauschbetrag)
  return sauber
}

const URL_SCHLUESSEL: Record<keyof AvEingaben, string> = {
  alter: 'alter',
  rentenalter: 'rente',
  beitrag: 'beitrag',
  kinder: 'kinder',
  kinderJahre: 'kj',
  brutto: 'brutto',
  zvE: 'zve',
  rendite: 'rendite',
  kosten: 'kosten',
  aktionJahre: 'aktion',
  kostenEtf: 'etf',
  steuerRente: 'steuer',
  erstattungAnlegen: 'anlegen',
  pauschbetrag: 'pausch',
}

export function leseEingaben(params: URLSearchParams): AvEingaben {
  const teil: Partial<AvEingaben> = {}
  for (const feld of Object.keys(URL_SCHLUESSEL) as (keyof AvEingaben)[]) {
    const roh = params.get(URL_SCHLUESSEL[feld])
    if (roh === null || roh === '') continue
    if (feld === 'erstattungAnlegen' || feld === 'pauschbetrag') teil[feld] = roh !== '0'
    else teil[feld] = Number(roh.replace(',', '.'))
  }
  return bereinige(teil)
}

/** Nur Abweichungen vom Standard, damit geteilte Links kurz bleiben; null entfernt den Parameter */
export function schreibeEingaben(e: AvEingaben): Record<string, string | number | null> {
  const werte: Record<string, string | number | null> = {}
  for (const feld of Object.keys(URL_SCHLUESSEL) as (keyof AvEingaben)[]) {
    const wert = e[feld]
    if (wert === AV_STANDARD[feld]) werte[URL_SCHLUESSEL[feld]] = null
    else werte[URL_SCHLUESSEL[feld]] = typeof wert === 'boolean' ? (wert ? 1 : 0) : wert
  }
  return werte
}

// Rechnung

export type AvJahr = {
  /** 1 = erstes Beitragsjahr */
  jahr: number
  /** Alter am Ende des Jahres */
  alter: number
  /** Depotwerte am Jahresende vor Steuern */
  av: number
  neben: number
  etf: number
  eingezahlt: number
}

export type AvErgebnis = {
  jahre: number
  zvE: number
  /** Steuer auf den nächsten Euro beim angesetzten Einkommen */
  grenzsteuersatz: number
  erstesJahr: Foerderjahr
  summeEigenbeitrag: number
  summeZulagen: number
  summeErstattung: number
  /** Zulagen plus Erstattung je Euro Eigenbeitrag */
  foerderquote: number
  verlauf: AvJahr[]
  av: { brutto: number; steuer: number; netto: number }
  /** Freies Depot aus den angelegten Steuererstattungen */
  neben: { brutto: number; eingezahlt: number; steuer: number; netto: number }
  etf: { brutto: number; eingezahlt: number; steuer: number; netto: number }
  /** Altersvorsorgedepot (plus Nebendepot) minus freier Sparplan, nach Steuern */
  vorteil: number
  /** Netto-Auszahlung im Monat bis 85, ohne weitere Wertentwicklung gerechnet */
  auszahlungMonat: number
  auszahlJahre: number
}

/** Endwert von zwölf Monatsraten zu Monatsbeginn bei Jahresrendite r */
function jahresEndwertMonatsraten(rate: number, r: number): number {
  if (Math.abs(r) < 1e-12) return rate * 12
  const i = Math.pow(1 + r, 1 / 12) - 1
  return (rate * (1 + i) * (Math.pow(1 + i, 12) - 1)) / i
}

/** Steuer beim Entnehmen aus einem freien Aktienfonds-Depot */
function steuerFreiesDepot(endwert: number, eingezahlt: number, freibetrag: number): number {
  const gewinn = Math.max(0, endwert - eingezahlt)
  const steuerpflichtig = Math.max(0, gewinn * (1 - TEILFREISTELLUNG_AKTIENFONDS) - freibetrag)
  return steuerpflichtig * ABGELTUNGSTEUER
}

/** Rechnet ohne die Eingaben zu begrenzen, damit kostenGrenze über den Reglerbereich hinaus suchen kann */
function rechne(e: AvEingaben): AvErgebnis {
  const jahre = Math.max(1, e.rentenalter - e.alter)
  const zvE = e.zvE > 0 ? e.zvE : schaetzeZvE(e.brutto)
  const eigenbeitrag = e.beitrag * 12
  const rEtf = (e.rendite - e.kostenEtf) / 100
  const auszahlJahre = Math.max(1, AV_REGELN.auszahlplanBis - e.rentenalter)

  let av = 0
  let neben = 0
  let nebenEingezahlt = 0
  let etf = 0
  let summeZulagen = 0
  let summeErstattung = 0
  /** Zulage und Erstattung des Vorjahres, fließen zu Beginn des Folgejahres */
  let offeneZulage = 0
  let offeneErstattung = 0
  let erstesJahr: Foerderjahr | null = null
  const verlauf: AvJahr[] = []

  function vorjahrGutschreiben() {
    av += offeneZulage
    if (e.erstattungAnlegen) {
      neben += offeneErstattung
      nebenEingezahlt += offeneErstattung
    }
  }

  for (let jahr = 1; jahr <= jahre; jahr++) {
    const rAv = (e.rendite - (jahr <= e.aktionJahre ? 0 : e.kosten)) / 100

    vorjahrGutschreiben()
    av = av * (1 + rAv) + jahresEndwertMonatsraten(e.beitrag, rAv)
    neben = neben * (1 + rEtf)
    etf = etf * (1 + rEtf) + jahresEndwertMonatsraten(e.beitrag, rEtf)

    const f = foerderung({
      eigenbeitrag,
      kinder: jahr <= e.kinderJahre ? e.kinder : 0,
      zvE,
      mitBonus: jahr === 1 && e.alter < AV_REGELN.einsteigerBonusBisAlter,
    })
    if (jahr === 1) erstesJahr = f
    offeneZulage = f.zulagen
    offeneErstattung = f.erstattung
    summeZulagen += f.zulagen
    summeErstattung += f.erstattung

    verlauf.push({ jahr, alter: e.alter + jahr, av, neben, etf, eingezahlt: eigenbeitrag * jahr })
  }

  // Zulage und Erstattung des letzten Jahres kommen zum Rentenbeginn noch dazu
  vorjahrGutschreiben()
  const letztes = verlauf[verlauf.length - 1]
  letztes.av = av
  letztes.neben = neben

  const summeEigenbeitrag = eigenbeitrag * jahre
  const freibetrag = e.pauschbetrag ? SPARERPAUSCHBETRAG * auszahlJahre : 0

  const avSteuer = av * (e.steuerRente / 100)
  const nebenSteuer = steuerFreiesDepot(neben, nebenEingezahlt, freibetrag)
  const etfSteuer = steuerFreiesDepot(etf, summeEigenbeitrag, freibetrag)

  const avNetto = av - avSteuer
  const nebenNetto = neben - nebenSteuer
  const etfNetto = etf - etfSteuer

  return {
    jahre,
    zvE,
    grenzsteuersatz: grenzsteuersatz(zvE),
    erstesJahr: erstesJahr as Foerderjahr,
    summeEigenbeitrag,
    summeZulagen,
    summeErstattung,
    foerderquote: summeEigenbeitrag > 0 ? (summeZulagen + summeErstattung) / summeEigenbeitrag : 0,
    verlauf,
    av: { brutto: av, steuer: avSteuer, netto: avNetto },
    neben: { brutto: neben, eingezahlt: nebenEingezahlt, steuer: nebenSteuer, netto: nebenNetto },
    etf: { brutto: etf, eingezahlt: summeEigenbeitrag, steuer: etfSteuer, netto: etfNetto },
    vorteil: avNetto + nebenNetto - etfNetto,
    auszahlungMonat: avNetto / (auszahlJahre * 12),
    auszahlJahre,
  }
}

export function berechne(eingaben: AvEingaben): AvErgebnis {
  return rechne(bereinige(eingaben))
}

// Kosten-Fragen

/**
 * Laufende Kosten des Altersvorsorgedepots (ohne Aktion) in Prozent pro Jahr,
 * bei denen es nach Steuern genau so viel bringt wie der freie Sparplan.
 * Darüber frisst der Anbieter die Förderung auf. 0 heißt: selbst ohne Kosten
 * kein Vorteil. Infinity heißt: auch bei 5 % bleibt noch ein Vorteil.
 */
export function kostenGrenze(eingaben: AvEingaben): number {
  const basis = bereinige(eingaben)
  const vorteilBei = (kosten: number) => rechne({ ...basis, kosten, aktionJahre: 0 }).vorteil
  const OBEN = 5
  if (vorteilBei(0) <= 0) return 0
  if (vorteilBei(OBEN) > 0) return Infinity
  let lo = 0
  let hi = OBEN
  for (let i = 0; i < 40; i++) {
    const mitte = (lo + hi) / 2
    if (vorteilBei(mitte) > 0) lo = mitte
    else hi = mitte
  }
  return (lo + hi) / 2
}

/**
 * Was eine Aktion am Anfang wert ist und was die laufenden Kosten danach
 * bis zur Rente kosten. Beides als Unterschied im Depotwert vor Steuern.
 */
export function kostenWirkung(eingaben: AvEingaben): { aktionWert: number; kostenLast: number } {
  const e = bereinige(eingaben)
  const mit = rechne(e).av.brutto
  const ohneAktion = rechne({ ...e, aktionJahre: 0 }).av.brutto
  const ohneKosten = rechne({ ...e, kosten: 0, aktionJahre: 0 }).av.brutto
  return { aktionWert: mit - ohneAktion, kostenLast: ohneKosten - mit }
}
