// src/components/chart-builder/exportPng.ts
// Bild des Charts mit Titel und Legende. Das SVG nutzt CSS-Variablen und
// Klassen; für das Bild werden die berechneten Farben und Schriften fest
// eingetragen, sonst stünde alles schwarz auf schwarz.

const STYLE_PROPS = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-opacity', 'opacity', 'font-family', 'font-size', 'font-weight', 'letter-spacing', 'word-spacing']

export interface LegendEntry {
  label: string
  color: string
  dash: string
  bar: boolean
  opacity: number
}

function inlineStyles(source: Element, target: Element) {
  const computed = getComputedStyle(source)
  const style = STYLE_PROPS.map(prop => `${prop}:${computed.getPropertyValue(prop)}`).join(';')
  target.setAttribute('style', style)
  const s = source.children
  const t = target.children
  for (let i = 0; i < s.length; i++) inlineStyles(s[i], t[i])
}

function resolveColor(host: Element, value: string): string {
  const probe = document.createElement('span')
  probe.style.color = value
  host.appendChild(probe)
  const color = getComputedStyle(probe).color
  probe.remove()
  return color
}

export async function exportChartPng(svg: SVGSVGElement, title: string, subtitle: string, legend: LegendEntry[], filename: string) {
  const host = svg.closest('.stock-ui') ?? document.body
  const hostStyle = getComputedStyle(host)
  const card = svg.closest('.st-card') ?? host
  const background = getComputedStyle(card).backgroundColor || '#111113'
  const primary = hostStyle.getPropertyValue('--color-text-primary').trim() || '#f5f5f5'
  const muted = hostStyle.getPropertyValue('--color-text-muted').trim() || '#8a8a8a'
  const fontFamily = getComputedStyle(document.body).fontFamily

  const clone = svg.cloneNode(true) as SVGSVGElement
  inlineStyles(svg, clone)
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  const width = svg.viewBox.baseVal.width || svg.clientWidth
  const height = svg.viewBox.baseVal.height || svg.clientHeight
  const markup = new XMLSerializer().serializeToString(clone)
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }))

  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = reject
      img.src = url
    })

    const scale = 2
    const pad = 20
    const headH = 58
    // Legende in Zeilen umbrechen
    const measure = document.createElement('canvas').getContext('2d')!
    measure.font = `500 12px ${fontFamily}`
    const rows: LegendEntry[][] = [[]]
    let lineW = 0
    for (const entry of legend) {
      const w = 24 + measure.measureText(entry.label).width + 16
      if (lineW + w > width - pad && rows[rows.length - 1].length) { rows.push([]); lineW = 0 }
      rows[rows.length - 1].push(entry)
      lineW += w
    }
    const legendH = legend.length ? rows.length * 20 + 8 : 0
    const footH = 26
    const canvas = document.createElement('canvas')
    canvas.width = (width + pad * 2) * scale
    canvas.height = (headH + legendH + height + footH) * scale
    const ctx = canvas.getContext('2d')!
    ctx.scale(scale, scale)
    ctx.fillStyle = background
    ctx.fillRect(0, 0, width + pad * 2, headH + legendH + height + footH)

    ctx.fillStyle = primary
    ctx.font = `600 17px ${fontFamily}`
    ctx.fillText(title, pad, 30)
    ctx.fillStyle = muted
    ctx.font = `400 12px ${fontFamily}`
    ctx.fillText(subtitle, pad, 48)

    rows.forEach((row, r) => {
      let x = pad
      const y = headH + r * 20 + 10
      for (const entry of row) {
        const color = resolveColor(host, entry.color)
        ctx.save()
        if (entry.bar) {
          ctx.globalAlpha = entry.opacity
          ctx.fillStyle = color
          ctx.fillRect(x + 2, y - 4, 9, 8)
        } else {
          ctx.strokeStyle = color
          ctx.lineWidth = 2
          ctx.setLineDash(entry.dash ? entry.dash.split(' ').map(Number) : [])
          ctx.beginPath()
          ctx.moveTo(x, y)
          ctx.lineTo(x + 14, y)
          ctx.stroke()
        }
        ctx.restore()
        ctx.fillStyle = primary
        ctx.font = `500 12px ${fontFamily}`
        ctx.fillText(entry.label, x + 20, y + 4)
        x += 24 + ctx.measureText(entry.label).width + 16
      }
    })

    ctx.drawImage(image, pad, headH + legendH, width, height)
    ctx.fillStyle = muted
    ctx.font = `400 11px ${fontFamily}`
    ctx.fillText('finclue.de', pad, headH + legendH + height + 18)

    const link = document.createElement('a')
    link.download = filename
    link.href = canvas.toDataURL('image/png')
    link.click()
  } finally {
    URL.revokeObjectURL(url)
  }
}
