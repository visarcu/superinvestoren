// Baut das Vorschaubild der Depot-Seite (public/previews/depot-preview.jpg, 1200×630),
// das WhatsApp, LinkedIn, X und Co. beim Teilen von finclue.de/depot zeigen.
//
// Es ist eine Aufnahme der echten Skyline im Hero der Seite, kein gemaltes Bild: Seite
// laden, den Hero auf das Bildformat bringen, Knöpfe ausblenden, Schrift vergrößern,
// Ausschnitt speichern. Die Gewichte auf den Schildern stammen aus dem Musterdepot;
// nach einer neuen 13F-Meldung von Buffett also neu erzeugen:
//
//   node scripts/buildDepotPreview.mjs                              (nimmt die Live-Seite)
//   BASE=http://localhost:3000/depot node scripts/buildDepotPreview.mjs
//
// Greift in den Aufbau des Hero aus components/depot/DepotLanding und
// components/landing/skyline/DepotSkyline. Ändert sich der, hier nachziehen.

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const BASE = process.env.BASE || 'https://finclue.de/depot'
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'previews', 'depot-preview.jpg')
const W = 1200
const H = 630

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] })
// Doppelte Auflösung für saubere Kanten, gespeichert wird in CSS-Pixeln (scale: 'css').
// Der Hero ist mindestens 100vh minus 6,5rem (104 px) hoch, daher die Fensterhöhe.
const context = await browser.newContext({ viewport: { width: W, height: H + 104 }, deviceScaleFactor: 2 })
const page = await context.newPage()
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('main section canvas[role="img"]', { timeout: 90000 })
await page.getByRole('button', { name: 'Ablehnen' }).click({ timeout: 4000 }).catch(() => {})
await page.evaluate(() => document.fonts.ready)

await page.evaluate(({ H }) => {
  const hero = document.querySelector('main section')
  hero.style.minHeight = `${H}px`
  hero.style.height = `${H}px`

  // Textblock: Zeile "Finclue Depot", Überschrift, ein kurzer Satz. Knöpfe und Broker-Zeile raus.
  const copy = hero.children[0]
  const [eyebrow, h1, text, buttons, brokers] = copy.children
  buttons.style.display = 'none'
  brokers.style.display = 'none'
  Object.assign(copy.style, { paddingTop: '74px', paddingLeft: '64px', maxWidth: 'none' })
  Object.assign(eyebrow.style, { fontSize: '22px', gap: '12px' })
  eyebrow.querySelector('svg').setAttribute('width', '18')
  eyebrow.querySelector('svg').setAttribute('height', '18')
  Object.assign(h1.style, { fontSize: '82px', marginTop: '34px', maxWidth: '640px' })
  text.textContent = 'Echte Rendite, ETF-Durchblick, Monte Carlo und Stresstests.'
  Object.assign(text.style, { fontSize: '25px', lineHeight: '1.4', maxWidth: '470px', marginTop: '30px' })

  // Legende unten: links die Adresse statt der Meldung mit Datum
  const legend = [...hero.children].find(el => el.className.includes('z-[4]')).firstElementChild
  Object.assign(legend.style, { maxWidth: 'none', paddingLeft: '64px', paddingRight: '56px', paddingBottom: '38px' })
  const [left, right] = legend.children
  left.firstElementChild.textContent = 'finclue.de/depot'
  Object.assign(left.firstElementChild.style, { fontSize: '19px', textTransform: 'none', letterSpacing: '0', color: '#111210' })
  left.querySelector('p').style.display = 'none'
  right.style.fontSize = '17px'

  // Stadt größer ziehen. Kein CSS-Zoom: die Szene rechnet ihre Schilder aus der eigenen
  // Größe, also die Fläche selbst vergrößern und so verschieben, dass die Stadt rechts steht.
  const scene = hero.querySelector('canvas').parentElement
  Object.assign(scene.style, { right: 'auto', bottom: 'auto', left: '-205px', top: '-22px', width: '1524px', height: '800px' })
}, { H })

// Der Umriss-Turm wächst in einer Schleife. Aufnehmen, wenn sein Schild auf mittlerer Höhe steht.
await page.waitForTimeout(2500)
const signTop = () =>
  page.evaluate(() => {
    const hero = document.querySelector('main section').getBoundingClientRect()
    return Math.round(document.querySelector('main section canvas[role="img"] + div a').getBoundingClientRect().top - hero.top)
  })
for (let i = 0; i < 150; i++) {
  const y = await signTop()
  if (y >= 255 && y <= 275) break
  await page.waitForTimeout(80)
}
const top = await page.evaluate(() => document.querySelector('main section').getBoundingClientRect().top + window.scrollY)
await page.screenshot({ path: OUT, type: 'jpeg', quality: 90, scale: 'css', fullPage: true, clip: { x: 0, y: top, width: W, height: H } })
console.log(`Vorschaubild gespeichert: ${OUT} (Schild bei ${await signTop()} px)`)
await browser.close()
