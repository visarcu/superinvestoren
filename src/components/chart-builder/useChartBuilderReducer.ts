// src/components/chart-builder/useChartBuilderReducer.ts
'use client'

import { useReducer } from 'react'
import { ActiveMetric, ChartBuilderAction, ChartBuilderState } from './types'
import { getMetricDefinition } from './metricRegistry'
import { metricOrder } from './dataProcessing'
import { COLOR_SLOTS } from './colors'

export const initialState: ChartBuilderState = {
  stocks: [],
  stockNames: {},
  stockColors: {},
  activeMetrics: [],
  granularity: 'annual',
  timeRange: '5Y',
  viewMode: 'normal',
  financials: {},
  prices: {},
  pending: [],
  errors: {},
}

let serial = 0
const seriesId = (ticker: string, metricKey: string) => `${ticker}_${metricKey}_${++serial}`

/** Erster freier Farbplatz; die Farbe bleibt an der Aktie, auch wenn andere entfernt werden */
function freeSlot(colors: Record<string, number>): number {
  const used = new Set(Object.values(colors))
  for (let slot = 0; slot < COLOR_SLOTS; slot++) if (!used.has(slot)) return slot
  return Object.keys(colors).length % COLOR_SLOTS
}

function withStock(state: ChartBuilderState, ticker: string, name: string): ChartBuilderState {
  if (state.stocks.includes(ticker)) return state
  const metrics: ActiveMetric[] = metricOrder(state.activeMetrics).map(metricKey => ({
    id: seriesId(ticker, metricKey),
    metricKey,
    stockTicker: ticker,
    visible: true,
  }))
  return {
    ...state,
    stocks: [...state.stocks, ticker],
    stockNames: { ...state.stockNames, [ticker]: name },
    stockColors: { ...state.stockColors, [ticker]: freeSlot(state.stockColors) },
    activeMetrics: [...state.activeMetrics, ...metrics],
  }
}

function withMetric(state: ChartBuilderState, metricKey: string): ChartBuilderState {
  if (!getMetricDefinition(metricKey)) return state
  const added = state.stocks
    .filter(ticker => !state.activeMetrics.some(m => m.metricKey === metricKey && m.stockTicker === ticker))
    .map(ticker => ({ id: seriesId(ticker, metricKey), metricKey, stockTicker: ticker, visible: true }))
  return added.length ? { ...state, activeMetrics: [...state.activeMetrics, ...added] } : state
}

function chartBuilderReducer(state: ChartBuilderState, action: ChartBuilderAction): ChartBuilderState {
  switch (action.type) {
    case 'ADD_STOCK':
      return withStock(state, action.ticker, action.name)

    case 'REMOVE_STOCK': {
      const strip = <T,>(record: Record<string, T>) => {
        const next = { ...record }
        delete next[action.ticker]
        return next
      }
      return {
        ...state,
        stocks: state.stocks.filter(s => s !== action.ticker),
        stockNames: strip(state.stockNames),
        stockColors: strip(state.stockColors),
        activeMetrics: state.activeMetrics.filter(m => m.stockTicker !== action.ticker),
        errors: strip(state.errors),
      }
    }

    case 'ADD_METRIC':
      return withMetric(state, action.metricKey)

    case 'REMOVE_METRIC':
      return { ...state, activeMetrics: state.activeMetrics.filter(m => m.metricKey !== action.metricKey) }

    case 'REMOVE_SERIES':
      return { ...state, activeMetrics: state.activeMetrics.filter(m => m.id !== action.id) }

    case 'TOGGLE_SERIES':
      return {
        ...state,
        activeMetrics: state.activeMetrics.map(m => (m.id === action.id ? { ...m, visible: !m.visible } : m)),
      }

    case 'SET_GRANULARITY':
      return { ...state, granularity: action.granularity }

    case 'SET_TIME_RANGE':
      return { ...state, timeRange: action.timeRange }

    case 'SET_VIEW_MODE':
      return { ...state, viewMode: action.viewMode }

    case 'LOAD_PRESET': {
      let next: ChartBuilderState = { ...state, activeMetrics: [] }
      for (const key of action.preset.metrics) next = withMetric(next, key)
      return { ...next, granularity: action.preset.granularity ?? state.granularity }
    }

    case 'LOAD_STATE': {
      let next: ChartBuilderState = {
        ...initialState,
        financials: state.financials,
        prices: state.prices,
        granularity: action.granularity ?? state.granularity,
        timeRange: action.timeRange ?? state.timeRange,
        viewMode: action.viewMode ?? state.viewMode,
      }
      for (const { ticker, name } of action.stocks) next = withStock(next, ticker, name)
      for (const key of action.metrics) next = withMetric(next, key)
      return next
    }

    case 'FETCH_START':
      return state.pending.includes(action.key) ? state : { ...state, pending: [...state.pending, action.key] }

    case 'FETCH_END':
      return { ...state, pending: state.pending.filter(k => k !== action.key) }

    case 'CACHE_FINANCIALS':
      return { ...state, financials: { ...state.financials, [action.key]: action.data } }

    case 'CACHE_PRICES':
      return { ...state, prices: { ...state.prices, [action.ticker]: action.data } }

    case 'SET_ERROR': {
      const errors = { ...state.errors }
      if (action.message) errors[action.ticker] = action.message
      else delete errors[action.ticker]
      return { ...state, errors }
    }

    default:
      return state
  }
}

export function useChartBuilderReducer() {
  return useReducer(chartBuilderReducer, initialState)
}
