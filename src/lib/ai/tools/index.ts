// src/lib/ai/tools/index.ts
// Alle Werkzeuge der Finclue AI. Die Reihenfolge ist fest: Sie gehört zum
// zwischengespeicherten Anfang jeder Anfrage.

import type { AiTool } from './base'
import { kurs, kursbewegung, kursverlauf, marktHeute, wertpapierSuchen } from './market'
import { dividenden, finanzzahlen, kennzahlVerlauf, quartalszahlen, schaetzungen, unternehmensprofil, vergleich } from './fundamentals'
import { insiderPolitiker, superinvestor, superinvestorenAktie, superinvestorenQuartal, superinvestorenVergleich, superinvestorVerlauf } from './investors'
import { etf, nachrichten, rechne, termine } from './misc'
import { aktienFinder } from './finder'
import { depotBuchungen, depotDividenden, depotEtfKosten, depotInvestiert, depotPositionen, depotRealisiert, depotUebersicht } from './depot'
import { depotDurchsicht, depotRendite, depotRisiko, depotSuperinvestoren, depotTermine, depotThema } from './depotAnalysis'

export const AI_TOOLS: AiTool[] = [
  wertpapierSuchen, kurs, kursverlauf, kursbewegung, marktHeute,
  kennzahlVerlauf, finanzzahlen, schaetzungen, quartalszahlen, dividenden, vergleich, unternehmensprofil, aktienFinder,
  superinvestorenAktie, superinvestor, superinvestorVerlauf, superinvestorenVergleich, superinvestorenQuartal, insiderPolitiker,
  nachrichten, etf, termine, rechne,
  depotUebersicht, depotPositionen, depotInvestiert, depotRendite, depotRisiko, depotDurchsicht, depotThema,
  depotDividenden, depotBuchungen, depotRealisiert, depotTermine, depotSuperinvestoren, depotEtfKosten,
]

/** Werkzeuge, die eigene Daten des Nutzers lesen. Solche Antworten werden nie geteilt. */
export const isPersonalTool = (name: string): boolean => name.startsWith('depot_')

export const TOOL_BY_NAME = new Map(AI_TOOLS.map(t => [t.name, t]))
