// Leitplanken für die Onboarding-Tour. Ausführen: npm run test:tour
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TOUR_START_PATH, TOUR_STEPS, savedTourStep, tourStepTarget } from './tourConfig'
import { isPortfolioPath } from './siteHosts'

const portfolioIndex = TOUR_STEPS.findIndex(step => step.id === 'portfolio')

test('Tour-Seiten sind reine Pfade im Terminal', () => {
  // Verglichen wird mit usePathname(): Mit "?" im Pfad gilt ein Schritt nie
  // als erreicht.
  for (const step of TOUR_STEPS) {
    if (step.route === undefined) continue
    assert.match(step.route, /^\/analyse\/[a-z0-9/-]+$/, `${step.id}: ${step.route}`)
  }
})

test('kein Tour-Schritt führt ins Depot', () => {
  // /analyse/portfolio leitet die Middleware nach depot.finclue.de um. Dort
  // gibt es keine Tour, der Schritt ließ sich nie abschließen und jede
  // Terminal-Seite sprang danach wieder ins Depot (Vorfall vom 26.11.2026).
  for (const step of TOUR_STEPS) {
    if (step.route) assert.equal(isPortfolioPath(step.route), false, `${step.id}: ${step.route}`)
  }
  assert.notEqual(portfolioIndex, -1)
  assert.equal(TOUR_STEPS[portfolioIndex].route, undefined)
})

test('Schritt ohne eigene Seite wechselt die Seite nicht', () => {
  assert.equal(tourStepTarget(portfolioIndex, '/analyse/dcf'), null)
  assert.equal(tourStepTarget(portfolioIndex, '/profile'), null)
})

test('Seitenwechsel nur zur Seite des Schritts', () => {
  assert.equal(tourStepTarget(0, TOUR_START_PATH), '/analyse/stocks/aapl')
  assert.equal(tourStepTarget(0, '/analyse/stocks/aapl'), null)
  assert.equal(tourStepTarget(TOUR_STEPS.length, TOUR_START_PATH), null)
  assert.equal(tourStepTarget(-1, TOUR_START_PATH), null)
})

test('gespeicherter Schritt bleibt in den Grenzen der Tour', () => {
  assert.equal(savedTourStep(null), 0)
  assert.equal(savedTourStep(''), 0)
  assert.equal(savedTourStep('abc'), 0)
  assert.equal(savedTourStep('-1'), 0)
  assert.equal(savedTourStep(String(TOUR_STEPS.length)), 0)
  assert.equal(savedTourStep('7'), 7)
  assert.equal(savedTourStep(String(TOUR_STEPS.length - 1)), TOUR_STEPS.length - 1)
})
