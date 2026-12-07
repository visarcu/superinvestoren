// Standarddepots großer Anbieter zum Altersvorsorgedepot (Start 1.1.2027).
// Jede Angabe stammt von der Seite oder Pressemitteilung des Anbieters selbst,
// nicht von Vergleichsportalen, und wurde am Stand-Datum dort nachgelesen.
// Reihenfolge alphabetisch, keine Wertung, keine Provision.
//
// Pflege: Vor jeder Änderung die Quelle des Anbieters öffnen, Zahl und Frist
// dort prüfen, dann AV_ANBIETER_STAND hochsetzen. Keine Zahl übernehmen, die
// der Anbieter nicht selbst nennt (Beispiel: Portale nannten für Scalable
// „ab 2028 0,15 %“, auf keiner Scalable-Seite stand das).

export type AvAnbieter = {
  id: string
  name: string
  /** Name der Standardvariante beim Anbieter */
  produkt: string
  /** Start und Besonderheiten beim Zugang */
  start?: string
  /** Laufende Fondskosten im Standarddepot */
  fondskosten: string
  /** Eigene Gebühren des Anbieters */
  gebuehren: string
  /** Aktion zum Start; null = keine */
  aktion: string | null
  /** Was nach der Aktion gilt oder offen bleibt */
  danach: string | null
  /**
   * Vorgabe für den Rechner: laufende Kosten in Prozent pro Jahr nach der Aktion
   * und volle Jahre ohne Kosten davor. null, wenn der Anbieter keine Zahl nennt.
   */
  rechner: { kosten: number; aktionJahre: number; annahme: string } | null
  quellen: { titel: string; url: string; datum: string | null }[]
}

/** Tag, an dem alle Quellen zuletzt nachgelesen wurden */
export const AV_ANBIETER_STAND = '2026-12-07'

const ANBIETER: AvAnbieter[] = [
  {
    id: 'comdirect',
    name: 'comdirect',
    produkt: 'Altersvorsorgedepot Standard',
    start: 'Geplanter Start Januar 2027',
    fondskosten: '0,25 % bis 0,40 % pro Jahr, je nach Aufteilung auf die zwei ETFs',
    gebuehren: 'Depotführung und Sparplan 0 €',
    aktion: 'Effektiv 0,1 % pro Jahr mit Einwilligung in E-Mail-Werbung, bis auf Weiteres',
    danach: 'Ohne Einwilligung oder nach Widerruf gelten 0,25 % bis 0,40 %. comdirect kann die Aktion mit vier Monaten Frist beenden.',
    rechner: { kosten: 0.1, aktionJahre: 0, annahme: 'mit Werbeeinwilligung' },
    quellen: [
      { titel: 'Produktseite', url: 'https://www.comdirect.de/altersvorsorge/altersvorsorgedepot.html', datum: null },
      { titel: 'Pressemitteilung', url: 'https://www.commerzbank.de/konzern/newsroom/pressemitteilungen/altersvorsorgedepot-2.html', datum: '2026-12-02' },
    ],
  },
  {
    id: 'consorsbank',
    name: 'Consorsbank',
    produkt: 'Standarddepot',
    start: 'Start Anfang 2027',
    fondskosten: '0,12 % (Aktien-ETF) und 0,10 % (Zins-ETF) pro Jahr',
    gebuehren: 'Depotführung und Sparplan 0 €',
    aktion: 'Fondskosten werden für 2027 bis 2030 erstattet und neu angelegt',
    danach: 'Was ab 2031 gilt, sagt die Consorsbank nicht. Angesetzt sind die Fondskosten des Aktien-ETF.',
    rechner: { kosten: 0.12, aktionJahre: 4, annahme: '' },
    quellen: [
      {
        titel: 'Pressemitteilung',
        url: 'https://www.bnpparibas.de/de/das-consorsbank-altersvorsorgedepot-vermoegen-aufbauen-mit-einem-vertrauensvollen-erfahrenen-und-starken-partner-und-das-kostenlos-1/',
        datum: '2026-11-10',
      },
      { titel: 'Produktseite', url: 'https://www.consorsbank.de/web/Sparen-Anlegen/Anlegen/Altersvorsorgedepot', datum: null },
    ],
  },
  {
    id: 'dkb',
    name: 'DKB',
    produkt: 'Altersvorsorgedepot',
    start: 'Ab 1. Januar 2027, auch ohne DKB-Girokonto',
    fondskosten: '0,19 % pro Jahr für die zwei ETFs',
    gebuehren: 'Depotführung, Sparplan und Umschichtung 0 €',
    aktion: null,
    danach: null,
    rechner: { kosten: 0.19, aktionJahre: 0, annahme: '' },
    quellen: [
      { titel: 'Pressemitteilung', url: 'https://www.dkb.de/presse/pressemitteilungen/pm-261126', datum: '2026-11-26' },
      { titel: 'Produktseite', url: 'https://www.dkb.de/privatkunden/investieren/altersvorsorgedepot', datum: null },
    ],
  },
  {
    id: 'flatex',
    name: 'flatex',
    produkt: 'Standarddepot Core',
    start: 'Ab 1. Januar 2027',
    fondskosten: 'Höchstens 0,07 % pro Jahr',
    gebuehren: 'Depot und Order 0 €, zuzüglich Spreads',
    aktion: 'Fondskosten werden vom 1.1.2027 bis 31.12.2031 erstattet, aufs Verrechnungskonto',
    danach: 'Ab 2032 höchstens 0,07 %. Das Zeitfenster ist fest: Wer später eröffnet, bekommt weniger als fünf Jahre.',
    rechner: { kosten: 0.07, aktionJahre: 5, annahme: '' },
    quellen: [
      { titel: 'Produktseite', url: 'https://www.flatex.de/altersvorsorgedepot/', datum: null },
      { titel: 'Bedingungen der Erstattung', url: 'https://www.flatex.de/bedingungen-erstattung-ter-core/', datum: null },
    ],
  },
  {
    id: 'ing',
    name: 'ING',
    produkt: 'Altersvorsorge-Depot Relax',
    start: 'Start Januar 2027',
    fondskosten: '0,20 % pro Jahr für die zwei ING Global ETFs, zuzüglich Transaktionskosten in den Fonds',
    gebuehren: 'Depot, Sparplan, Umschichtung und Anbieterwechsel 0 €',
    aktion: null,
    danach: null,
    rechner: { kosten: 0.2, aktionJahre: 0, annahme: '' },
    quellen: [
      {
        titel: 'Pressemitteilung',
        url: 'https://www.ing.de/ueber-uns/presse/pressemitteilungen/ing-altersvorsorge-depot-bietet-orientierung-und-flexibilitat-zu-attraktiven-preisen/',
        datum: '2026-10-26',
      },
      { titel: 'Produktseite', url: 'https://www.ing.de/sparen-anlegen/altersvorsorge-depot/', datum: null },
    ],
  },
  {
    id: 'n26',
    name: 'N26',
    produkt: 'Standarddepot',
    start: 'Ab Januar 2027, vorbehaltlich Zertifizierung',
    fondskosten: 'Rund 0,09 % pro Jahr ab 2029',
    gebuehren: 'Servicegebühr 0 % bei Eröffnung bis 30.6.2027, bei späterer Eröffnung 0,10 % pro Jahr',
    aktion: 'Keine Fondskosten bis Ende 2028',
    danach: 'Ab 2029 rund 0,09 % Fondskosten. Wer ab Juli 2027 eröffnet, zahlt zusätzlich 0,10 % Servicegebühr.',
    rechner: { kosten: 0.09, aktionJahre: 2, annahme: 'bei Eröffnung bis 30.6.2027' },
    quellen: [
      { titel: 'Produktseite', url: 'https://n26.com/de-de/altersvorsorgedepot', datum: null },
      {
        titel: 'Pressemitteilung',
        url: 'https://n26.com/de-de/presse/pressemitteilung/n26-bringt-vollstaendig-digitales-altersvorsorgedepot-in-partnerschaft-mit-franklin-templeton-auf-den-markt',
        datum: '2026-11-12',
      },
    ],
  },
  {
    id: 'scalable',
    name: 'Scalable Capital',
    produkt: 'Standarddepot',
    start: 'Eröffnung ab 1. Januar 2027, Vorregistrierung offen',
    fondskosten: '0 % pro Jahr für ausgewählte ETFs über den „Rentenbonus“, zuzüglich Spreads',
    gebuehren: 'Depot, Sparplan, Käufe und Verkäufe 0 €',
    aktion: 'Fondskosten werden erstattet: laut Mitteilung vom 9.10.2026 bis mindestens Ende 2027, laut Mitteilung vom 11.11.2026 dauerhaft',
    danach: 'Bedingung ist ein laufender Sparplan zum Quartalsende. Scalable behält sich vor, den Bonus zu ändern oder einzustellen, und nennt keinen Satz für diesen Fall.',
    rechner: { kosten: 0, aktionJahre: 0, annahme: 'solange der Rentenbonus gilt' },
    quellen: [
      { titel: 'Kosten laut Hilfeseite', url: 'https://help.scalable.capital/altersvorsorgedepot-bad26aed/welche-kosten-fallen-f%C3%BCr-das-altersvorsorgedepot-an-80b882a3', datum: null },
      { titel: 'Pressemitteilung', url: 'https://de.scalable.capital/newsroom/riester-wechsel-kampagne', datum: '2026-11-11' },
      { titel: 'Bedingungen Rentenbonus', url: 'https://de.scalable.capital/sonderkonditionen', datum: null },
    ],
  },
  {
    id: 'trade-republic',
    name: 'Trade Republic',
    produkt: 'Standarddepot',
    start: 'Geplant zum 1. Januar 2027',
    fondskosten: 'Laut Trade Republic „komplett kostenfrei“, auch das Standarddepot. Bei Dutzenden ETFs von BlackRock, DWS und Vanguard entfallen die Produktkosten. Ein Satz für die Effektivkosten ist nicht genannt.',
    gebuehren: 'Depot und Sparplan 0 €',
    aktion: 'Ohne Enddatum. Die Produktseite wirbt mit „Kostenlos investieren bis zur Rente“, die Pressemitteilung nennt die ETFs ohne Produktkosten „langfristig“.',
    danach: 'Ob das im Vertrag zugesagt ist und was gilt, falls die Kostenfreiheit endet, steht auf der Produktseite nicht. Welche ETFs im Standarddepot liegen, auch nicht.',
    rechner: { kosten: 0, aktionJahre: 0, annahme: 'solange die Kostenfreiheit gilt' },
    quellen: [
      { titel: 'Produktseite', url: 'https://traderepublic.com/de-de/altersvorsorgedepot', datum: null },
      { titel: 'Pressemitteilung', url: 'https://assets.traderepublic.com/assets/files/PressRelease_AVD_DE_DE.pdf', datum: null },
    ],
  },
  {
    id: 'deka',
    name: 'Deka (Sparkassen)',
    produkt: 'Deka-Vorsorge',
    start: 'Abschluss ab 4. Januar 2027, über die Sparkassen',
    fondskosten: '0,1 % pro Jahr Effektivkosten, zuzüglich Transaktionskosten in den Fonds',
    gebuehren: 'Depot und Zulagenverwaltung 0 €',
    aktion: null,
    danach: null,
    rechner: { kosten: 0.1, aktionJahre: 0, annahme: '' },
    quellen: [
      { titel: 'Produktseite', url: 'https://www.deka.de/privatkunden/aktuelles-themen/informationen/altersvorsorge-reform', datum: null },
      {
        titel: 'Pressemitteilung',
        url: 'https://www.deka.de/deka-gruppe/media-and-research/presseportal/pressearchiv/2026/deka-startet-mit-attraktivem-produktangebot-fuer-altersvorsorge',
        datum: '2026-09-09',
      },
    ],
  },
  {
    id: 'deutsche-bank',
    name: 'Deutsche Bank',
    produkt: 'DWS Standarddepot',
    start: 'Zum Marktstart am 1. Januar 2027, nur digital',
    fondskosten: '0,28 % pro Jahr (ETF-Kosten plus Vertragsgebühr), zuzüglich Transaktionskosten in den Fonds',
    gebuehren: 'Ein Entgelt für alles, keine getrennte Depotgebühr genannt',
    aktion: '0,10 % pro Jahr in den ersten zwei Jahren nach Abschluss',
    danach: 'Danach 0,28 % pro Jahr. Die Deutsche Bank schreibt „soll“, die Konditionen sind angekündigt.',
    rechner: { kosten: 0.28, aktionJahre: 0, annahme: 'ohne die zwei Startjahre zu 0,10 %' },
    quellen: [
      {
        titel: 'Medieninformation',
        url: 'https://www.db.com/news/detail/20260928-deutsche-bank-startet-mit-breitem-vorsorgeangebot-zum-altersvorsorgedepot?language_id=3',
        datum: '2026-09-28',
      },
      { titel: 'Produktseite', url: 'https://www.deutsche-bank.de/pk/versichern-und-vorsorgen/versicherungen-optimieren/altersvorsorge-reform.html', datum: '2026-09-16' },
    ],
  },
  {
    id: 'smartbroker',
    name: 'Smartbroker+',
    produkt: 'Standarddepot',
    start: 'Verfügbar ab 1. Januar 2027',
    fondskosten: 'Laut Anbieter überwiegend unter 0,15 % pro Jahr, je nach ETF-Variante',
    gebuehren: 'Depot, Sparplan und Order 0 €, zuzüglich Spreads',
    aktion: 'Fondskosten werden in den ersten drei Vertragsjahren erstattet, bis 25.000 € Anlagevolumen',
    danach: 'Danach nur, wenn du im Vorjahr mindestens 15 Trades im Hauptdepot gemacht hast. Sparpläne zählen nicht.',
    rechner: { kosten: 0.15, aktionJahre: 3, annahme: 'danach ohne Erstattung, obere Angabe des Anbieters' },
    quellen: [
      { titel: 'Produktseite mit Bedingungen', url: 'https://www.smartbrokerplus.de/de-de/altersvorsorgedepot/', datum: null },
      {
        titel: 'Pressemitteilung',
        url: 'https://www.eqs-news.com/de/news/media/smartbroker-startet-gebuehrenfreies-altersvorsorgedepot/dde507b7-ecd1-458d-b278-2a09dd5fbd5b_de',
        datum: '2026-09-08',
      },
    ],
  },
  {
    id: 'union-investment',
    name: 'Union Investment (Volksbanken)',
    produkt: 'UniVorsorge Basis',
    start: 'Ab 1. Januar 2027, nur über Volks- und Raiffeisenbanken',
    fondskosten: 'Rund 0,65 % pro Jahr Effektivkosten, davon 0,55 % Verwaltungsvergütung',
    gebuehren: 'Kein Ausgabeaufschlag',
    aktion: null,
    danach: 'Endgültige Preise will Union Investment erst zum Produktstart veröffentlichen.',
    rechner: { kosten: 0.65, aktionJahre: 0, annahme: 'vorläufige Angabe' },
    quellen: [
      {
        titel: 'Fragen und Antworten',
        url: 'https://www.union-investment.de/familien-und-altersvorsorge/fuers-alter-vorsorgen/antworten/was-ist-fuer-das-altersvorsorgedepot-geplant',
        datum: null,
      },
      { titel: 'Produktseite', url: 'https://www.union-investment.de/familien-und-altersvorsorge/fuers-alter-vorsorgen/altersvorsorgedepot', datum: null },
    ],
  },
]

export const AV_ANBIETER: AvAnbieter[] = [...ANBIETER].sort((a, b) => a.name.localeCompare(b.name, 'de'))
