// Echtzeit-Szene der Skyline: zeichnet ein Depot als Stadt (WebGL 2, ohne Bibliothek).
//
// Jede Position ist ein Turm aus Geschossplatten, ein Stockwerk steht für ein
// Prozent des Depots. Die Klasse kennt nur Bauplätze und Höhen; was dort steht
// (Investor, Quartal, Texte), liefert die React-Komponente über setCity().
//
// Ablauf je Bild: Höhen und Kamera fortschreiben → Schattenkarte → Himmel,
// Boden, Spiegelung, Türme, Lichtschein → Schilder an den Türmen ausrichten.

import { BLOCK, FOOT, MIN_WEIGHT, NB, NP, OFF, PITCH, PLAN, emptyCity, type City } from './plan'

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
const hex = (h: string) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255]
const DEG = Math.PI / 180

// — Rechnen mit 4×4-Matrizen (spaltenweise) —

type Mat = Float32Array
const M = {
  persp(o: Mat, fovy: number, asp: number, n: number, f: number) {
    const t = 1 / Math.tan(fovy / 2)
    const nf = 1 / (n - f)
    o.fill(0)
    o[0] = t / asp
    o[5] = t
    o[10] = (f + n) * nf
    o[11] = -1
    o[14] = 2 * f * n * nf
    return o
  },
  ortho(o: Mat, l: number, r: number, b: number, t: number, n: number, f: number) {
    o.fill(0)
    o[0] = 2 / (r - l)
    o[5] = 2 / (t - b)
    o[10] = -2 / (f - n)
    o[12] = -(r + l) / (r - l)
    o[13] = -(t + b) / (t - b)
    o[14] = -(f + n) / (f - n)
    o[15] = 1
    return o
  },
  lookAt(o: Mat, e: number[], c: number[], u: number[]) {
    let zx = e[0] - c[0]
    let zy = e[1] - c[1]
    let zz = e[2] - c[2]
    let l = 1 / Math.hypot(zx, zy, zz)
    zx *= l
    zy *= l
    zz *= l
    let xx = u[1] * zz - u[2] * zy
    let xy = u[2] * zx - u[0] * zz
    let xz = u[0] * zy - u[1] * zx
    l = 1 / Math.hypot(xx, xy, xz)
    xx *= l
    xy *= l
    xz *= l
    const yx = zy * xz - zz * xy
    const yy = zz * xx - zx * xz
    const yz = zx * xy - zy * xx
    o.set([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0, -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1])
    return o
  },
  mul(o: Mat, a: Mat, b: Mat) {
    const r = new Float32Array(16)
    for (let c = 0; c < 4; c++) {
      for (let w = 0; w < 4; w++) r[c * 4 + w] = a[w] * b[c * 4] + a[4 + w] * b[c * 4 + 1] + a[8 + w] * b[c * 4 + 2] + a[12 + w] * b[c * 4 + 3]
    }
    o.set(r)
    return o
  },
  inv(o: Mat, m: Mat) {
    const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3], a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7]
    const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11], a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15]
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10
    const b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30
    const b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32
    const d = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06)
    o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * d
    o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * d
    o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * d
    o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * d
    o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * d
    o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * d
    o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * d
    o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * d
    o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * d
    o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * d
    o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * d
    o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * d
    o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * d
    o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * d
    o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * d
    o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * d
    return o
  },
  apply(m: Mat, x: number, y: number, z: number, w: number) {
    return [
      m[0] * x + m[4] * y + m[8] * z + m[12] * w,
      m[1] * x + m[5] * y + m[9] * z + m[13] * w,
      m[2] * x + m[6] * y + m[10] * z + m[14] * w,
      m[3] * x + m[7] * y + m[11] * z + m[15] * w,
    ]
  },
}

// — Licht und Farbe für Abend und Tag (dazwischen wird überblendet) —

interface Palette {
  skyT: number[]
  skyH: number[]
  glow: number[]
  fog: number[]
  ground: number[]
  pad: number[]
  grid: number[]
  plotOff: number[]
  shadowCol: number[]
  shadowAmt: number
  slab: number[]
  edge: number[]
  edgeAmt: number
  core: number[]
  coreLit: number[]
  roof: number[]
  roofEmis: number
  sun: number[]
  ambSky: number[]
  ambGnd: number[]
  up: number[]
  dn: number[]
  reflect: number
  halo: number[]
  hover: number[]
  slabT: number
  car: number[]
  carEmis: number
  light: number[]
}

const PAL: { night: Palette; day: Palette } = {
  // Abend: dunkle Platten, dazwischen das Licht der Etagen, warmes Restlicht am Horizont
  night: {
    skyT: hex('#0D0E0C'), skyH: hex('#15130F'), glow: [0.34, 0.19, 0.075], fog: hex('#221C13'),
    ground: hex('#10110E'), pad: hex('#141612'), grid: hex('#2B2E27'), plotOff: hex('#3A3D36'), shadowCol: hex('#080907'), shadowAmt: 0.5,
    slab: hex('#25271F'), edge: hex('#6A6D62'), edgeAmt: 0.5, core: hex('#191A16'), coreLit: [1.0, 0.79, 0.54], roof: hex('#ECEDE8'), roofEmis: 0.94,
    sun: [0.75, 0.56, 0.4], ambSky: [0.6, 0.64, 0.76], ambGnd: [0.42, 0.4, 0.36],
    up: hex('#34D399'), dn: hex('#F87171'), reflect: 0.5, halo: [0.15, 0.098, 0.05], hover: hex('#ECEDE8'), slabT: 0.165,
    car: [0.95, 0.82, 0.62], carEmis: 0.85, light: [-0.5, 0.3, -0.81],
  },
  // Tag: weißes Papiermodell mit langen, weichen Schatten
  day: {
    skyT: hex('#EDEEE8'), skyH: hex('#F5F6F1'), glow: [0, 0, 0], fog: hex('#F1F2ED'),
    ground: hex('#E3E4DD'), pad: hex('#EAEBE5'), grid: hex('#C6C8BE'), plotOff: hex('#D2D4CA'), shadowCol: hex('#ADAFA4'), shadowAmt: 0.95,
    slab: hex('#FFFFFE'), edge: hex('#111210'), edgeAmt: 0.13, core: hex('#A6A89E'), coreLit: [0, 0, 0], roof: hex('#111210'), roofEmis: 0,
    sun: [0.44, 0.43, 0.4], ambSky: [0.68, 0.685, 0.7], ambGnd: [0.77, 0.765, 0.75],
    up: hex('#059669'), dn: hex('#DC2626'), reflect: 0.16, halo: [0, 0, 0], hover: hex('#111210'), slabT: 0.235,
    car: hex('#34362F'), carEmis: 0, light: [-0.66, 0.52, 0.36],
  },
}

function mixPal(t: number): Palette {
  const out: Record<string, number | number[]> = {}
  const day = PAL.day as unknown as Record<string, number | number[]>
  const night = PAL.night as unknown as Record<string, number | number[]>
  for (const k in day) {
    const a = day[k]
    const b = night[k]
    out[k] = Array.isArray(a) ? a.map((v, i) => lerp(v, (b as number[])[i], t)) : lerp(a, b as number, t)
  }
  const pal = out as unknown as Palette
  const l = Math.hypot(pal.light[0], pal.light[1], pal.light[2])
  pal.light = pal.light.map(v => v / l)
  return pal
}

// — Shader —

const GLSL_COMMON = `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float shadowAt(vec3 wp, vec3 n){
  vec4 lp = uLightVP * vec4(wp + n * 0.05, 1.0);
  vec3 c = lp.xyz * 0.5 + 0.5;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
  float s = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++)
    s += texture(uShadow, vec3(c.xy + vec2(float(x), float(y)) * uTexel * 1.6, c.z - 0.0008));
  return s / 9.0;
}`

const BOX_VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor;
layout(location=2) in vec3 iCenter; layout(location=3) in vec3 iSize; layout(location=4) in vec4 iP; layout(location=5) in vec2 iQ;
uniform mat4 uVP; uniform float uMirror;
out vec3 vLocal; out vec3 vSize; out vec3 vNor; out vec3 vWorld; out vec4 vP; out vec2 vQ;
void main(){
  vec3 w = iCenter + aPos * iSize;
  vWorld = w; vLocal = aPos; vSize = iSize; vNor = aNor; vP = iP; vQ = iQ;
  gl_Position = uVP * vec4(w.x, w.y * uMirror, w.z, 1.0);
}`

// iP = (Art, Bauplatz, Farbton oben, oberste Platte), iQ = (Puls, Vorzeichen)
// Art: 0 Geschossplatte, 1 Kern, 2 Auto, 3 Umriss (Geisterturm)
const BOX_FS = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vLocal; in vec3 vSize; in vec3 vNor; in vec3 vWorld; in vec4 vP; in vec2 vQ;
uniform vec3 uCam; uniform vec3 uL; uniform mat4 uLightVP; uniform sampler2DShadow uShadow;
uniform float uTexel; uniform float uNight; uniform float uTime; uniform float uMirror; uniform float uHover; uniform float uPitch;
uniform vec3 uSlab; uniform vec3 uEdge; uniform vec3 uCore; uniform vec3 uCoreLit; uniform vec3 uRoof; uniform vec3 uSun; uniform vec3 uAmbSky; uniform vec3 uAmbGnd;
uniform vec3 uFog; uniform vec3 uUp; uniform vec3 uDn; uniform vec3 uHoverCol; uniform vec3 uCar;
uniform float uEdgeAmt; uniform float uRoofEmis; uniform float uReflect; uniform float uFogD0; uniform float uFogDen; uniform float uCarEmis;
out vec4 o;
${GLSL_COMMON}
void main(){
  vec3 n = normalize(vNor);
  vec3 an = abs(n);
  float kind = vP.x;
  // Abstand zur nächsten Kante der Fläche, in Weltmaß: daraus werden die feinen Linien
  vec3 d = (0.5 - abs(vLocal)) * vSize;
  float ed = an.x > 0.5 ? min(d.y, d.z) : (an.y > 0.5 ? min(d.x, d.z) : min(d.x, d.y));
  float aa = fwidth(ed);
  float lw = max(0.011, aa * 0.75);
  float line = 1.0 - smoothstep(lw, lw + aa * 1.2 + 0.0001, ed);

  if (kind > 2.5) { o = vec4(uHoverCol, (line * 0.9 + 0.06) * vQ.x); return; }

  float sh = shadowAt(vWorld, n);
  float ndl = max(dot(n, uL), 0.0);
  vec3 amb = mix(uAmbGnd, uAmbSky, n.y * 0.5 + 0.5);
  vec3 base = uSlab; vec3 emis = vec3(0.0); float edgeAmt = uEdgeAmt;

  if (kind < 0.5) {
    // Geschossplatte. vP.w: 1 = oberste Platte, 2 = oberste Platte mit Logo-Dach
    if (vP.w > 1.5 && n.y > 0.5) { base = uRoof * (1.0 - uRoofEmis); emis += uRoof * uRoofEmis; edgeAmt = 0.0; }
    if (vP.w > 0.5 && abs(vP.z) > 0.01 && n.y < 0.5) {
      vec3 tc = vP.z > 0.0 ? uUp : uDn;
      base = mix(base, tc, 0.92); emis += tc * uNight * 0.6; edgeAmt *= 0.3;
    }
    base *= mix(0.8, 1.0, smoothstep(0.0, 1.8, vWorld.y));
    if (vQ.x > 0.001) { vec3 pc = vQ.y > 0.0 ? uUp : uDn; base = mix(base, pc, vQ.x * 0.5); emis += pc * vQ.x * uNight * 0.3; }
  } else if (kind < 1.5) {
    // Kern: zwischen den Platten scheint abends das Licht der Etagen durch
    float fl = floor(vWorld.y / uPitch);
    float r = hash(vec2(vP.y * 7.31 + 1.7, fl * 1.37));
    float on = step(0.3, r);
    float sw = step(0.99, hash(vec2(vP.y * 3.1 + fl * 13.7, floor(uTime * 0.3 + r * 20.0))));
    float lit = abs(on - sw);
    float tone = hash(vec2(fl * 2.3 + 0.7, vP.y * 1.9));
    float u = an.x > 0.5 ? vWorld.z : vWorld.x;
    float fw = fwidth(u / 0.21);
    float bay = smoothstep(0.36, 0.46, abs(fract(u / 0.21) - 0.5)) * clamp(1.0 - fw * 1.6, 0.0, 1.0);
    base = uCore * (1.0 - 0.12 * bay); edgeAmt = 0.0;
    emis += uCoreLit * mix(vec3(1.0), vec3(0.86, 0.95, 1.12), step(0.8, tone)) * lit * (0.5 + 0.5 * tone) * (1.0 - 0.55 * bay);
    if (vQ.x > 0.001) { vec3 pc = vQ.y > 0.0 ? uUp : uDn; emis = mix(emis, pc * 1.1, vQ.x * 0.7 * uNight); }
  } else {
    base = uCar; emis += uCar * uCarEmis; edgeAmt = 0.0;
  }

  vec3 col = base * (amb + uSun * ndl * sh) + emis;
  col = mix(col, uEdge, line * edgeAmt);
  if (abs(vP.y - uHover) < 0.5 && kind < 1.5) col = mix(col, uHoverCol, kind < 0.5 ? 0.17 : 0.0) + emis * 0.3;
  float dist = length(vWorld - uCam);
  float fog = 1.0 - exp(-max(dist - uFogD0, 0.0) * uFogDen);
  col = mix(col, uFog, fog);
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  float a = 1.0;
  if (uMirror < 0.0) a = exp(-vWorld.y * 0.8) * uReflect * (1.0 - fog);
  o = vec4(col, a);
}`

const DEPTH_VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=2) in vec3 iCenter; layout(location=3) in vec3 iSize;
uniform mat4 uLightVP;
void main(){ gl_Position = uLightVP * vec4(iCenter + aPos * iSize, 1.0); }`

const DEPTH_FS = `#version 300 es
precision highp float;
void main(){}`

const SKY_VS = `#version 300 es
out vec2 vNdc;
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vNdc = p * 2.0 - 1.0; gl_Position = vec4(vNdc, 0.0, 1.0); }`

const SKY_FS = `#version 300 es
precision highp float;
in vec2 vNdc; out vec4 o;
uniform mat4 uInvVP; uniform vec3 uCam; uniform vec3 uSkyT; uniform vec3 uSkyH; uniform vec3 uGlow; uniform vec2 uGlowDir;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  vec4 w = uInvVP * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize(w.xyz / w.w - uCam);
  float el = max(dir.y, 0.0);   // unter dem Horizont gilt die Farbe des Horizonts, damit keine Naht entsteht
  vec3 col = mix(uSkyH, uSkyT, smoothstep(0.0, 0.26, el));
  float az = dot(normalize(dir.xz + vec2(0.00001)), uGlowDir) * 0.5 + 0.5;
  float band = exp(-pow(el / 0.075, 1.35));
  col += uGlow * band * (0.25 + 0.75 * az * az * az);
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  o = vec4(col, 1.0);
}`

const GROUND_VS = `#version 300 es
uniform mat4 uVP; out vec3 vWorld;
void main(){
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  vWorld = vec3(c.x * 700.0, 0.0, c.y * 700.0);
  gl_Position = uVP * vec4(vWorld, 1.0);
}`

const GROUND_FS = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vWorld; out vec4 o;
uniform vec3 uCam; uniform mat4 uLightVP; uniform sampler2DShadow uShadow; uniform float uTexel;
uniform vec3 uGround; uniform vec3 uPad; uniform vec3 uGrid; uniform vec3 uPlotOff; uniform vec3 uShadowCol; uniform vec3 uFog; uniform vec3 uHoverCol;
uniform float uShadowAmt; uniform float uFogD0; uniform float uFogDen; uniform float uBlock; uniform float uOff; uniform float uFoot; uniform float uNB;
uniform float uCityR; uniform float uGridAmt; uniform float uYoursAmt; uniform vec2 uYours; uniform vec3 uHoverPlot; uniform vec3 uGlow; uniform vec2 uGlowDir; uniform vec3 uSkyH;
${GLSL_COMMON}
float box(vec2 p, vec2 b){ vec2 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
void main(){
  vec2 p = vWorld.xz;
  vec2 bp = p / uBlock + 0.5 * uNB;
  vec2 bl = (fract(bp) - 0.5) * uBlock;
  vec2 bi = floor(bp);
  float inCity = step(0.0, bi.x) * step(0.0, bi.y) * step(bi.x, uNB - 1.0) * step(bi.y, uNB - 1.0);
  float mask = inCity * (1.0 - smoothstep(uCityR, uCityR + 3.5, length(p))) * uGridAmt;
  float aa = max((fwidth(p.x) + fwidth(p.y)) * 0.7, 0.0001);
  float sPad = box(bl, vec2(uOff + uFoot * 0.5 + 0.16)) - 0.14;
  float sPlot = box(abs(bl) - uOff, vec2(uFoot * 0.5 + 0.045));
  float pad = 1.0 - smoothstep(-aa, aa, sPad);
  float lw = max(0.012, aa * 0.6);
  float ol = 1.0 - smoothstep(lw, lw + aa, abs(sPlot));
  vec3 col = mix(uGround, uPad, pad * mask);
  col = mix(col, uGrid, ol * mask * 0.85);
  float sY = box(p - uYours, vec2(uFoot * 0.5));
  col = mix(col, uPlotOff, (1.0 - smoothstep(-aa, aa, sY)) * uYoursAmt);
  if (uHoverPlot.z > 0.0) {
    float sH = box(p - uHoverPlot.xy, vec2(uFoot * 0.5 + 0.045));
    float lh = max(0.03, aa);
    col = mix(col, uHoverCol, (1.0 - smoothstep(lh, lh + aa, abs(sH))) * uHoverPlot.z);
  }
  float sh = shadowAt(vWorld, vec3(0.0, 1.0, 0.0));
  col = mix(col, uShadowCol, (1.0 - sh) * uShadowAmt);
  // Ferner Boden läuft in genau die Farbe, die der Himmel am Horizont hat
  vec3 view = vWorld - uCam;
  float dist = length(view);
  float fog = 1.0 - exp(-max(dist - uFogD0, 0.0) * uFogDen);
  float az = dot(normalize(view.xz), uGlowDir) * 0.5 + 0.5;
  vec3 far = mix(uFog, uSkyH + uGlow * (0.25 + 0.75 * az * az * az), smoothstep(0.35, 1.0, fog));
  col = mix(col, far, fog);
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  o = vec4(col, 1.0);
}`

const HALO_VS = `#version 300 es
layout(location=0) in vec3 iBase; layout(location=1) in vec3 iWHA;
uniform mat4 uVP; uniform vec3 uRight;
out vec2 vUv; out float vAmt;
void main(){
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vUv = c; vAmt = iWHA.z;
  vec3 w = iBase + uRight * ((c.x - 0.5) * iWHA.x) + vec3(0.0, c.y * iWHA.y, 0.0);
  gl_Position = uVP * vec4(w, 1.0);
}`

const HALO_FS = `#version 300 es
precision highp float;
in vec2 vUv; in float vAmt; out vec4 o; uniform vec3 uHalo;
void main(){
  float x = (vUv.x - 0.5) * 2.0;
  float a = exp(-x * x * 4.5) * smoothstep(0.0, 0.1, vUv.y) * (1.0 - smoothstep(0.5, 1.0, vUv.y));
  o = vec4(uHalo * a * vAmt, 1.0);
}`

interface Program {
  p: WebGLProgram
  u: Record<string, { loc: WebGLUniformLocation | null; type: number }>
}
type UniformValue = number | number[] | Float32Array

function program(gl: WebGL2RenderingContext, vs: string, fs: string, name: string): Program {
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && process.env.NODE_ENV !== 'production') {
      console.error(`Skyline-Shader ${name}:`, gl.getShaderInfoLog(s))
    }
    return s
  }
  const p = gl.createProgram()!
  const v = compile(gl.VERTEX_SHADER, vs)
  const f = compile(gl.FRAGMENT_SHADER, fs)
  gl.attachShader(p, v)
  gl.attachShader(p, f)
  gl.linkProgram(p)
  gl.deleteShader(v)
  gl.deleteShader(f)
  const u: Program['u'] = {}
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i)
    if (info) u[info.name] = { loc: gl.getUniformLocation(p, info.name), type: info.type }
  }
  return { p, u }
}

function setUniforms(gl: WebGL2RenderingContext, prog: Program, vals: Record<string, UniformValue>) {
  for (const k in vals) {
    const u = prog.u[k]
    if (!u) continue
    const v = vals[k]
    switch (u.type) {
      case gl.FLOAT:
        gl.uniform1f(u.loc, v as number)
        break
      case gl.FLOAT_VEC2:
        gl.uniform2fv(u.loc, v as number[])
        break
      case gl.FLOAT_VEC3:
        gl.uniform3fv(u.loc, v as number[])
        break
      case gl.FLOAT_MAT4:
        gl.uniformMatrix4fv(u.loc, false, v as Float32Array)
        break
      default:
        gl.uniform1i(u.loc, v as number)
    }
  }
}

// Einheitswürfel mit Normalen, Außenseiten gegen den Uhrzeigersinn
const CUBE = (() => {
  const faces = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
    [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
    [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ]
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]
  const out: number[] = []
  for (const [n, u, v] of faces) {
    for (const [a, b] of corners) {
      out.push((n[0] + a * u[0] + b * v[0]) / 2, (n[1] + a * u[1] + b * v[1]) / 2, (n[2] + a * u[2] + b * v[2]) / 2, n[0], n[1], n[2])
    }
  }
  return new Float32Array(out)
})()

/** Strahl gegen einen Quader auf dem Boden: Eintrittsweite oder -1 */
function hitBox(o: number[], d: number[], x: number, z: number, half: number, top: number): number {
  let t0 = 0
  let t1 = 1e9
  const lo = [x - half, 0, z - half]
  const hi = [x + half, top, z + half]
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < 1e-8) {
      if (o[k] < lo[k] || o[k] > hi[k]) return -1
      continue
    }
    let a = (lo[k] - o[k]) / d[k]
    let b = (hi[k] - o[k]) / d[k]
    if (a > b) [a, b] = [b, a]
    t0 = Math.max(t0, a)
    t1 = Math.min(t1, b)
    if (t0 > t1) return -1
  }
  return t0
}

const MAX_INST = 1024
const INST = 12 // Werte je Quader
const GHOST_FLOORS = 12

/** Was unter dem Zeiger liegt: ein Turm, ein leerer Bauplatz oder das freie vierte Feld */
export interface SkylineHit {
  plot: number
  ground?: boolean
  yours?: boolean
}

export interface SkylinePointer {
  nx: number
  ny: number
  clientX: number
  clientY: number
  mouse: boolean
}

/** Bausteine eines Turm-Schilds; Aussehen und Schrift bestimmt die Komponente */
export interface SkylineLabel {
  root: HTMLElement
  name: HTMLElement
  value: HTMLElement
  /** Linie vom Schild zum Dach */
  lead: HTMLElement
}

export interface SkylineOptions {
  /** Blickrichtung der Kamera um die Hochachse und Neigung (Bogenmaß), Bildwinkel in Grad */
  yaw?: number
  pitch?: number
  fov?: number
  /** Versatz der Stadtmitte im Bild auf breiten Bildschirmen (-1 bis 1) */
  shiftX?: number
  shiftY?: number
  /** Anzahl beschrifteter Türme */
  labels?: number
  cars?: boolean
  /** Sichtbarkeit des freien vierten Felds */
  yoursAmt?: number
  /** Auf dem freien Feld wächst ein Turm aus Umrissen */
  ghost?: boolean
  /** Ab dieser Breite steht die Szene neben dem Text statt darunter */
  wideQuery?: string
  /**
   * Kleiner Kasten statt Hero (Karte im Depot), gilt für die mittige Ansicht: Die Kamera rückt so
   * nah heran, wie Höhe und Breite der Stadt es erlauben, und setzt die Stadt mittig in die Höhe.
   * Über dem höchsten Turm bleiben labelRoom Pixel frei, damit sein Schild Platz hat.
   */
  fitBox?: { labelRoom: number }
  createLabel: () => SkylineLabel
  labelText: (city: City, plot: number) => [string, string]
  onHover?: (hit: SkylineHit | null, pointer: SkylinePointer | null, changed: boolean) => void
  onClick?: (hit: SkylineHit, pointer: SkylinePointer) => void
  onInteract?: () => void
}

/**
 * Regie von außen, etwa aus dem Scroll-Fortschritt einer Seite: Gesetzte Werte ersetzen die
 * übliche Ansicht, solange `view` an der Szene hängt. Das leichte Schwenken und der Zeiger
 * wirken weiter obendrauf. Während des Einstiegs (playIntro) bleibt die Regie außen vor.
 */
export interface SkylineView {
  /** Blickrichtung um die Hochachse und Neigung (Bogenmaß) */
  yaw?: number
  pitch?: number
  /** Faktor auf den Abstand, den die Kamera von selbst wählt (1 = unverändert, kleiner = näher) */
  dist?: number
  /** Versatz der Stadtmitte im Bild (-1 bis 1); shiftX wirkt nur auf breiten Bildschirmen */
  shiftX?: number
  shiftY?: number
  /** 1 = Abend, 0 = Tag, dazwischen wird überblendet */
  night?: number
  /** Sichtbarkeit der Schilder (0 oder 1) */
  labels?: number
}

export class Skyline {
  /** false, wenn der Browser kein WebGL 2 hat: dann zeichnet die Klasse nichts */
  readonly ok: boolean
  city: City = emptyCity()
  /** Flächen (in CSS-Pixeln), denen die Schilder ausweichen */
  obstacles: { x: number; y: number; w: number; h: number }[] = []
  /** Läuft nach jedem gezeichneten Bild */
  onFrame: (() => void) | null = null
  /** Oberkante des Umriss-Turms auf dem freien Feld */
  ghostTop = 0
  /** Regie von außen (siehe SkylineView); null = die Szene führt die Kamera selbst */
  view: SkylineView | null = null

  private o: Required<Omit<SkylineOptions, 'onHover' | 'onClick' | 'onInteract' | 'fitBox'>> & Pick<SkylineOptions, 'onHover' | 'onClick' | 'onInteract' | 'fitBox'>
  private gl!: WebGL2RenderingContext
  private abort = new AbortController()
  private observers: { disconnect(): void }[] = []
  private raf = 0
  private last = 0
  private now = 0
  private visible = true
  private wide = true
  private reduced: boolean
  private quality = 1
  private slow = 0
  private frames = 0
  private raises = 0

  private h = new Float32Array(NP)
  private from = new Float32Array(NP)
  private to = new Float32Array(NP)
  private t0 = new Float32Array(NP)
  private dur = new Float32Array(NP).fill(1)
  private pulse = new Float32Array(NP)
  private pulseSign = new Float32Array(NP)

  private night = 1
  private nightAmt = 1
  private pal = mixPal(1)
  private cam = { dist: 36, px: 0, py: 0 }
  private fitDist = 36
  /** Senkrechte Lage der Stadtmitte mit fitBox (geglättet, NaN = noch nicht gesetzt) */
  private fitShift = NaN
  private cityR = 6
  private gridAmt = 1
  private labelAmt = 1
  private tall = 0
  private intro: { t0: number; dur: number } | null = null

  private pointer: SkylinePointer | null = null
  private hit: SkylineHit | null = null
  private hitKey = ''
  private hover = -1
  private hoverPlot = [0, 0, 0]

  private VP = new Float32Array(16)
  private invVP = new Float32Array(16)
  private lightVP = new Float32Array(16)
  private eye = [0, 0, 0]
  private right = [1, 0, 0]
  private inst = new Float32Array(MAX_INST * INST)
  private halo = new Float32Array(256 * 6)
  private ghost = new Float32Array(GHOST_FLOORS * INST)
  private nInst = 0
  private nShadow = 0
  private nHalo = 0
  private nGhost = 0
  private w = 2
  private hgt = 2
  private cssW = 2
  private cssH = 2
  private sm = 2048

  private cars: { ax: number; line: number; pos: number; v: number }[] = []
  private labels = new Map<number, SkylineLabel & { w: number; h: number }>()

  private pBox!: Program
  private pDepth!: Program
  private pSky!: Program
  private pGround!: Program
  private pHalo!: Program
  private vaoBox!: WebGLVertexArrayObject
  private vaoGhost!: WebGLVertexArrayObject
  private vaoHalo!: WebGLVertexArrayObject
  private vaoNone!: WebGLVertexArrayObject
  private bufCube!: WebGLBuffer
  private bufInst!: WebGLBuffer
  private bufGhost!: WebGLBuffer
  private bufHalo!: WebGLBuffer
  private shadowTex!: WebGLTexture
  private shadowFbo!: WebGLFramebuffer

  constructor(
    private box: HTMLElement,
    private canvas: HTMLCanvasElement,
    private labelsEl: HTMLElement,
    opts: SkylineOptions,
  ) {
    this.o = { yaw: 0.66, pitch: 0.21, fov: 32, shiftX: 0.42, shiftY: -0.2, labels: 6, cars: true, yoursAmt: 1, ghost: false, wideQuery: '(min-width: 1024px)', ...opts }
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    this.wide = matchMedia(this.o.wideQuery).matches
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' })
    this.ok = !!gl
    if (!gl) return
    this.gl = gl
    // Auf dem Handy reicht die halbe Auflösung der Schattenkarte
    this.sm = this.wide ? 2048 : 1024
    this.initGL()
    if (this.o.cars) this.initCars()

    const ro = new ResizeObserver(() => this.resize())
    ro.observe(box)
    const io = new IntersectionObserver(es => (this.visible = es[0].isIntersecting), { threshold: 0.1 })
    io.observe(box)
    this.observers.push(ro, io)
    this.resize()

    const { signal } = this.abort
    box.addEventListener('pointermove', e => this.onPointer(e), { signal })
    box.addEventListener('pointerdown', e => this.onPointer(e), { signal })
    // Die Maus verlässt die Szene: Hinweis weg. Ein Fingertipp bleibt stehen, bis woanders getippt oder gescrollt wird.
    box.addEventListener('pointerleave', e => e.pointerType === 'mouse' && this.clearPointer(), { signal })
    box.addEventListener('pointercancel', () => this.clearPointer(), { signal })
    document.addEventListener('pointerdown', e => !box.contains(e.target as Node) && this.clearPointer(), { signal })
    box.addEventListener('click', () => this.hit && this.pointer && this.o.onClick?.(this.hit, this.pointer), { signal })
  }

  private initGL() {
    const gl = this.gl
    this.pBox = program(gl, BOX_VS, BOX_FS, 'box')
    this.pDepth = program(gl, DEPTH_VS, DEPTH_FS, 'depth')
    this.pSky = program(gl, SKY_VS, SKY_FS, 'sky')
    this.pGround = program(gl, GROUND_VS, GROUND_FS, 'ground')
    this.pHalo = program(gl, HALO_VS, HALO_FS, 'halo')

    this.bufCube = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufCube)
    gl.bufferData(gl.ARRAY_BUFFER, CUBE, gl.STATIC_DRAW)
    const boxVao = (data: Float32Array): [WebGLVertexArrayObject, WebGLBuffer] => {
      const vao = gl.createVertexArray()!
      gl.bindVertexArray(vao)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufCube)
      gl.enableVertexAttribArray(0)
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0)
      gl.enableVertexAttribArray(1)
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12)
      const buf = gl.createBuffer()!
      gl.bindBuffer(gl.ARRAY_BUFFER, buf)
      gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW)
      for (const [loc, size, off] of [[2, 3, 0], [3, 3, 12], [4, 4, 24], [5, 2, 40]]) {
        gl.enableVertexAttribArray(loc)
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, INST * 4, off)
        gl.vertexAttribDivisor(loc, 1)
      }
      return [vao, buf]
    }
    ;[this.vaoBox, this.bufInst] = boxVao(this.inst)
    ;[this.vaoGhost, this.bufGhost] = boxVao(this.ghost)

    this.vaoHalo = gl.createVertexArray()!
    gl.bindVertexArray(this.vaoHalo)
    this.bufHalo = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufHalo)
    gl.bufferData(gl.ARRAY_BUFFER, this.halo.byteLength, gl.DYNAMIC_DRAW)
    for (const [loc, off] of [[0, 0], [1, 12]]) {
      gl.enableVertexAttribArray(loc)
      gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 24, off)
      gl.vertexAttribDivisor(loc, 1)
    }
    this.vaoNone = gl.createVertexArray()!
    gl.bindVertexArray(null)

    // Schattenkarte
    this.shadowTex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, this.sm, this.sm, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL)
    this.shadowFbo = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0)
    gl.drawBuffers([gl.NONE])
    gl.readBuffer(gl.NONE)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  // Kleine Lichter, die durch die Straßen fahren (fester Zufall, damit jede Ansicht gleich beginnt)
  private initCars() {
    let seed = 11
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const lanes = [-5.55, -1.85, 1.85, 5.55]
    this.cars = Array.from({ length: 14 }, (_, k) => {
      const v = (0.8 + rnd() * 1.0) * (rnd() < 0.5 ? -1 : 1)
      return { ax: k % 2, line: lanes[Math.floor(rnd() * 4)] + Math.sign(v) * 0.17, pos: (rnd() * 2 - 1) * 11, v }
    })
  }

  private resize() {
    if (!this.ok) return
    const r = this.box.getBoundingClientRect()
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * this.quality
    this.cssW = Math.max(2, r.width)
    this.cssH = Math.max(2, r.height)
    this.w = Math.round(this.cssW * dpr)
    this.hgt = Math.round(this.cssH * dpr)
    if (this.canvas.width !== this.w || this.canvas.height !== this.hgt) {
      this.canvas.width = this.w
      this.canvas.height = this.hgt
    }
    const wide = matchMedia(this.o.wideQuery).matches
    if (wide !== this.wide) {
      this.wide = wide
      this.syncLabels()
    }
  }

  // — Steuerung von außen —

  start() {
    if (!this.ok || this.raf) return
    this.last = performance.now()
    const tick = (t: number) => {
      this.raf = requestAnimationFrame(tick)
      const raw = (t - this.last) / 1000
      this.last = t
      if (!this.visible || document.hidden) return
      this.now += Math.min(0.05, raw)
      this.update(Math.min(0.05, raw))
      this.render()
      this.watchSpeed(raw)
    }
    this.raf = requestAnimationFrame(tick)
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    this.raf = 0
    this.abort.abort()
    for (const o of this.observers) o.disconnect()
    for (const l of this.labels.values()) l.root.remove()
    this.labels.clear()
    if (!this.ok) return
    const gl = this.gl
    for (const p of [this.pBox, this.pDepth, this.pSky, this.pGround, this.pHalo]) gl.deleteProgram(p.p)
    for (const b of [this.bufCube, this.bufInst, this.bufGhost, this.bufHalo]) gl.deleteBuffer(b)
    for (const v of [this.vaoBox, this.vaoGhost, this.vaoHalo, this.vaoNone]) gl.deleteVertexArray(v)
    gl.deleteTexture(this.shadowTex)
    gl.deleteFramebuffer(this.shadowFbo)
  }

  /**
   * Schwache Geräte: Auflösung schrittweise senken, statt zu ruckeln. Läuft es danach
   * lange wieder flüssig (etwa weil der Browser das Fenster nur vorübergehend gedrosselt
   * hatte), geht es höchstens zweimal wieder eine Stufe nach oben.
   */
  private watchSpeed(raw: number) {
    if (raw > 0.25) return // Rückkehr aus dem Hintergrund zählt nicht
    this.frames++
    if (this.frames < 30) return
    this.slow = this.slow * 0.92 + (raw > 0.034 ? 0.08 : 0)
    let next = this.quality
    if (this.slow > 0.8 && this.quality > 0.5) next = Math.max(0.5, this.quality * 0.8)
    else if (this.slow < 0.05 && this.quality < 1 && this.frames > 240 && this.raises < 2) {
      next = Math.min(1, this.quality * 1.25)
      this.raises++
    }
    if (next === this.quality) return
    this.quality = next
    this.slow = 0.3
    this.frames = 0
    this.resize()
  }

  get introRunning() {
    return !!this.intro
  }

  /** Ist die Szene gerade im sichtbaren Bereich der Seite? */
  get inView() {
    return this.visible
  }

  /** Neue Stadt: Höhen wandern von ihrem jetzigen Stand zum Ziel, von der Mitte nach außen */
  setCity(city: City, { instant = false, fast = false, wave = true, pulse = true } = {}) {
    this.city = city
    for (let i = 0; i < NP; i++) {
      const target = city.weight[i] >= MIN_WEIGHT ? city.weight[i] : 0
      if (instant) {
        this.h[i] = this.from[i] = this.to[i] = target
        this.t0[i] = -10
        continue
      }
      this.from[i] = this.h[i]
      this.to[i] = target
      this.t0[i] = this.now + (wave ? 0.05 + PLAN.plots[i].r * 0.06 : 0)
      this.dur[i] = fast ? 0.36 : 1.0 + (i % 5) * 0.06
      if (!pulse) continue
      // Käufe leuchten kurz grün, Verkäufe rot
      const st = city.status[i]
      if (target > 0 && (st === 1 || st === 2)) {
        this.pulse[i] = 1
        this.pulseSign[i] = 1
      } else if (st === 3 && (target > 0 || this.h[i] > 0.05)) {
        this.pulse[i] = 1
        this.pulseSign[i] = -1
      }
    }
    if (pulse && !instant) {
      for (const i of city.sold) {
        this.pulse[i] = 1
        this.pulseSign[i] = -1
      }
    }
    this.syncLabels()
  }

  setNight(on: boolean, instant = false) {
    this.night = on ? 1 : 0
    if (instant) this.nightAmt = this.night
  }

  /** Einstieg: von oben sind die drei Felder des Logos zu sehen, dann kippt die Kamera und die Stadt wächst */
  playIntro() {
    if (!this.ok || this.reduced) return
    for (let i = 0; i < NP; i++) {
      this.h[i] = this.from[i] = i < 3 && this.to[i] > 0 ? 0.5 : 0
      this.t0[i] = this.now + 0.6 + PLAN.plots[i].r * 0.09
      this.dur[i] = 1.45
      this.pulse[i] = 0
    }
    this.intro = { t0: this.now, dur: 2.9 }
  }

  /** Alle Türme wachsen vom Boden aus (ohne Kamerafahrt) */
  grow() {
    if (this.reduced) return
    for (let i = 0; i < NP; i++) {
      this.h[i] = this.from[i] = 0
      this.t0[i] = this.now + 0.15 + PLAN.plots[i].r * 0.1
      this.dur[i] = 1.4
    }
  }

  /** Weltpunkt → Position in CSS-Pixeln innerhalb der Szene */
  project(x: number, y: number, z: number) {
    const c = M.apply(this.VP, x, y, z, 1)
    return { x: (c[0] / c[3] * 0.5 + 0.5) * this.cssW, y: (1 - (c[1] / c[3] * 0.5 + 0.5)) * this.cssH, front: c[3] > 0 }
  }

  // — Fortschreiben —

  private topY(i: number): number {
    const hh = this.h[i]
    if (hh < 0.02) return 0
    const ns = Math.ceil(hh - 1e-4)
    return (ns - 1) * PITCH + Math.max(0.012, this.pal.slabT * Math.min(1, hh - (ns - 1)))
  }

  private update(dt: number) {
    const now = this.now
    let hMax = 0
    let rMax = 2.2
    for (let i = 0; i < NP; i++) {
      const u = clamp((now - this.t0[i]) / this.dur[i], 0, 1)
      this.h[i] = lerp(this.from[i], this.to[i], ease(u))
      if (this.pulse[i] > 0 && now > this.t0[i]) this.pulse[i] = Math.max(0, this.pulse[i] - dt / 2.4)
      const tgt = Math.max(this.h[i], this.to[i])
      if (tgt > 0.3) {
        hMax = Math.max(hMax, tgt * PITCH)
        rMax = Math.max(rMax, PLAN.plots[i].r + FOOT * 0.75)
      }
    }
    this.nightAmt += (this.night - this.nightAmt) * (1 - Math.exp(-dt * 3.2))
    if (Math.abs(this.night - this.nightAmt) < 0.002) this.nightAmt = this.night
    const v = this.intro ? null : this.view
    if (v?.night !== undefined) this.nightAmt = clamp(v.night, 0, 1)
    this.pal = mixPal(this.nightAmt)

    // Kamera: Abstand so wählen, dass Höhe und Breite der Stadt ins Bild passen.
    // Bei sehr hohen Türmen rückt der Boden im Bild nach unten, damit die Stadt nicht zu klein wird.
    const asp = this.w / this.hgt
    const fov = this.o.fov * DEG
    this.tall += (smooth(8, 15, hMax) - this.tall) * (1 - Math.exp(-dt * 2))
    // Auf schmalen Laptops rückt die Stadt etwas weiter nach rechts, weg vom Text
    const sX = this.wide ? (v?.shiftX ?? this.o.shiftX) + 0.06 * smooth(1.75, 1.45, asp) : 0
    let sY = (v?.shiftY ?? (this.wide ? this.o.shiftY : -0.3)) - 0.2 * this.tall
    const above = (1 - sY) / 2 - (this.wide ? lerp(0.17, 0.13, this.tall) : 0.1)
    const availW = this.wide ? 1 - Math.abs(sX) * 1.15 : 0.94
    let viewH = Math.max((0.94 * hMax + 0.6) / above, (2.75 * rMax) / (availW * asp), 9)
    if (this.o.fitBox && !this.wide) {
      // Kleiner Kasten: Die Stadt soll ihn füllen. Gerechnet wird in Einheiten der Szene auf Höhe der
      // Stadtmitte: top = Dach des höchsten Turms über der Mitte, bottom = vorderer Rand der Stadt darunter.
      const k = 2 * Math.tan(fov / 2)
      const sinP = Math.sin(this.o.pitch)
      const cosP = Math.cos(this.o.pitch)
      const roof = hMax + 0.3
      const bottom = 0.25 * (rMax + 1.2)
      const head = clamp(this.o.fitBox.labelRoom / this.cssH, 0.08, 0.4)
      const room = 1 - head - 0.04
      // Das Dach liegt näher an der Kamera als die Stadtmitte und erscheint deshalb größer: bei einem
      // Ausschnitt der Höhe V reicht es roof·cos·V / (V − near) über die Mitte. Gesucht ist das V,
      // bei dem Dach und vorderer Rand genau in den Kasten passen (größere Lösung der Gleichung).
      const near = k * roof * sinP
      const b = room * near + bottom + roof * cosP
      const fitH = (b + Math.sqrt(Math.max(0, b * b - 4 * room * bottom * near))) / (2 * room)
      viewH = Math.max(fitH, (2.75 * rMax) / (availW * asp), 9)
      const top = (roof * cosP * viewH) / (viewH - near)
      // Bleibt in der Höhe Luft, steht die Stadt mittig. Sonst sitzt das Dach direkt unter dem
      // Streifen, der für das Schild frei bleibt.
      const mid = Math.max(head + top / viewH, (viewH + top - bottom) / (2 * viewH))
      const target = 1 - 2 * mid
      this.fitShift = Number.isNaN(this.fitShift) ? target : this.fitShift + (target - this.fitShift) * (1 - Math.exp(-dt * 2))
      sY = this.fitShift
    }
    const want = viewH / (2 * Math.tan(fov / 2))
    this.fitDist += (want - this.fitDist) * (1 - Math.exp(-dt * 2))
    this.cityR += (rMax - this.cityR) * (1 - Math.exp(-dt * 3))

    const c = this.cam
    let yaw = this.o.yaw
    let pitch = this.o.pitch
    let dist = this.fitDist
    if (!this.reduced) yaw += Math.sin(now * 0.11) * 0.07 // langsames Schwenken
    if (this.pointer && !this.reduced) {
      c.px += (this.pointer.nx * 0.09 - c.px) * (1 - Math.exp(-dt * 3))
      c.py += (this.pointer.ny * 0.035 - c.py) * (1 - Math.exp(-dt * 3))
    } else {
      c.px *= Math.exp(-dt * 1.5)
      c.py *= Math.exp(-dt * 1.5)
    }
    yaw += c.px
    pitch = clamp(pitch + c.py, 0.12, 1.2)
    this.gridAmt = 1
    this.labelAmt = 1
    if (this.intro) {
      const u = clamp((now - this.intro.t0) / this.intro.dur, 0, 1)
      const e = ease(clamp((u - 0.12) / 0.88, 0, 1))
      yaw = lerp(0, yaw, e)
      pitch = lerp(Math.PI / 2 - 0.0005, pitch, e)
      dist = lerp(31, dist, e)
      this.gridAmt = smooth(0.2, 0.7, u)
      this.labelAmt = u > 0.88 ? 1 : 0
      if (u >= 1) this.intro = null
    }
    if (v) {
      // Schwenken und Zeiger stecken schon in yaw und pitch: nur der Grundwert wird ersetzt
      if (v.yaw !== undefined) yaw += v.yaw - this.o.yaw
      if (v.pitch !== undefined) pitch = clamp(pitch + v.pitch - this.o.pitch, 0.12, 1.45)
      if (v.dist !== undefined) dist *= v.dist
      if (v.labels !== undefined) this.labelAmt = v.labels
    }
    c.dist = dist

    const cp = Math.cos(pitch), sp = Math.sin(pitch), sy = Math.sin(yaw), cy = Math.cos(yaw)
    const ex = dist * sy * cp, ey = dist * sp, ez = dist * cy * cp
    const fx = -sy * cp, fy = -sp, fz = -cy * cp
    const rx = cy, rz = -sy
    const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy
    const V = new Float32Array([rx, ux, -fx, 0, 0, uy, -fy, 0, rz, uz, -fz, 0, -(rx * ex + rz * ez), -(ux * ex + uy * ey + uz * ez), fx * ex + fy * ey + fz * ez, 1])
    const P = M.persp(new Float32Array(16), fov, asp, 1, 1600)
    P[8] -= sX // Stadtmitte aus der Bildmitte rücken
    P[9] -= sY
    M.mul(this.VP, P, V)
    M.inv(this.invVP, this.VP)
    this.eye = [ex, ey, ez]
    this.right = [rx, 0, rz]

    const L = this.pal.light
    const LV = M.lookAt(new Float32Array(16), [L[0] * 70, L[1] * 70, L[2] * 70], [0, 0, 0], [0, 1, 0])
    M.mul(this.lightVP, M.ortho(new Float32Array(16), -32, 32, -32, 32, 1, 150), LV)

    this.buildInstances(dt)
    this.pick()
  }

  private buildInstances(dt: number) {
    const a = this.inst
    const ha = this.halo
    const slabT = this.pal.slabT
    let n = 0
    let nh = 0
    const put = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, kind: number, id: number, tint: number, top: number, pulse: number, sign: number) => {
      if (n >= MAX_INST) return
      a.set([cx, cy, cz, sx, sy, sz, kind, id, tint, top, pulse, sign], n * INST)
      n++
    }
    for (let i = 0; i < NP; i++) {
      const hh = this.h[i]
      if (hh < 0.02) continue
      const p = PLAN.plots[i]
      const ns = Math.ceil(hh - 1e-4)
      const st = this.city.status[i]
      // Die oberste Platte zeigt, was im Quartal passiert ist: grün aufgestockt, rot reduziert
      const settled = this.to[i] > 0 && Math.abs(hh - this.to[i]) < 0.4
      const tint = settled ? (st === 1 || st === 2 ? 1 : st === 3 ? -1 : 0) : 0
      for (let k = 0; k < ns; k++) {
        const th = Math.max(0.012, slabT * Math.min(1, hh - k))
        const top = k === ns - 1
        put(p.x, k * PITCH + th / 2, p.z, FOOT, th, FOOT, 0, i, top ? tint : 0, top ? (i < 3 ? 2 : 1) : 0, this.pulse[i], this.pulseSign[i])
      }
      const ty = this.topY(i) - 0.02
      if (ty > 0.06) put(p.x, ty / 2, p.z, FOOT * 0.8, ty, FOOT * 0.8, 1, i, 0, 0, this.pulse[i], this.pulseSign[i])
      if (nh < 250 && hh > 0.8) {
        ha.set([p.x, 0, p.z, FOOT * 3.6, hh * PITCH + 1.8, clamp(hh / 7, 0.25, 1)], nh * 6)
        nh++
      }
    }
    this.nShadow = n // Autos werfen keinen Schatten

    const lim = this.cityR + 2
    for (const car of this.cars) {
      if (!this.reduced) car.pos += car.v * dt
      if (car.pos > lim + 1) car.pos = -lim - 1
      else if (car.pos < -lim - 1) car.pos = lim + 1
      if (Math.abs(car.line) > lim - 1.5) continue
      const s = smooth(lim + 1, lim - 1.5, Math.abs(car.pos)) * this.gridAmt
      if (s < 0.05) continue
      const x = car.ax ? car.pos : car.line
      const z = car.ax ? car.line : car.pos
      put(x, 0.045, z, (car.ax ? 0.26 : 0.1) * s, 0.06 * s, (car.ax ? 0.1 : 0.26) * s, 2, -5, 0, 0, 0, 0)
      if (nh < 250) {
        ha.set([x, -0.25, z, 1.1, 0.7, 0.5 * s], nh * 6)
        nh++
      }
    }
    this.nInst = n
    this.nHalo = nh

    // Freies Feld: ein Turm aus Umrissen wächst Stockwerk für Stockwerk und beginnt von vorn
    if (this.o.ghost) {
      const T = 0.34
      const span = GHOST_FLOORS * T + 2.6
      const tt = this.reduced ? GHOST_FLOORS * T + 0.5 : (this.now + 0.4) % span
      const fade = 1 - smooth(GHOST_FLOORS * T + 1.5, GHOST_FLOORS * T + 2.3, tt)
      let ng = 0
      let top = 0
      for (let k = 0; k < GHOST_FLOORS; k++) {
        const amt = clamp((tt - k * T) / 0.5, 0, 1)
        if (amt <= 0.01) break
        const y = k * PITCH + slabT / 2 + (1 - ease(amt)) * 0.45
        this.ghost.set([PLAN.yours.x, y, PLAN.yours.z, FOOT, slabT, FOOT, 3, -9, 0, 0, amt * fade, 0], ng * INST)
        top = y + slabT / 2
        ng++
      }
      this.nGhost = ng
      this.ghostTop += ((fade > 0.5 ? top : 0.4) - this.ghostTop) * (1 - Math.exp(-dt * 4))
    }
  }

  // — Zeichnen —

  private render() {
    const gl = this.gl
    const pal = this.pal
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufInst)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.inst.subarray(0, this.nInst * INST))
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufHalo)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.halo.subarray(0, this.nHalo * 6))

    // 1) Schatten aus Sicht der Sonne
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo)
    gl.viewport(0, 0, this.sm, this.sm)
    gl.enable(gl.DEPTH_TEST)
    gl.depthMask(true)
    gl.disable(gl.BLEND)
    gl.enable(gl.CULL_FACE)
    gl.cullFace(gl.BACK)
    gl.frontFace(gl.CCW)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.useProgram(this.pDepth.p)
    setUniforms(gl, this.pDepth, { uLightVP: this.lightVP })
    gl.bindVertexArray(this.vaoBox)
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, this.nShadow)

    // 2) Bild
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.w, this.hgt)
    gl.clearColor(pal.skyT[0], pal.skyT[1], pal.skyT[2], 1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex)
    const glowDir = [-Math.sin(this.o.yaw), -Math.cos(this.o.yaw)] // das Restlicht steht hinter der Stadt
    const shared = { uCam: this.eye, uLightVP: this.lightVP, uShadow: 0, uTexel: 1 / this.sm, uFog: pal.fog, uFogD0: this.cam.dist + 6, uFogDen: 0.03 }

    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
    gl.bindVertexArray(this.vaoNone)
    gl.useProgram(this.pSky.p)
    setUniforms(gl, this.pSky, { uInvVP: this.invVP, uCam: this.eye, uSkyT: pal.skyT, uSkyH: pal.skyH, uGlow: pal.glow, uGlowDir: glowDir })
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    gl.useProgram(this.pGround.p)
    setUniforms(gl, this.pGround, {
      ...shared,
      uVP: this.VP,
      uGround: pal.ground,
      uPad: pal.pad,
      uGrid: pal.grid,
      uPlotOff: pal.plotOff,
      uShadowCol: pal.shadowCol,
      uShadowAmt: pal.shadowAmt,
      uHoverCol: pal.hover,
      uBlock: BLOCK,
      uOff: OFF,
      uFoot: FOOT,
      uNB: NB,
      uCityR: this.cityR + 1.2,
      uGridAmt: this.gridAmt,
      uYoursAmt: this.o.yoursAmt,
      uYours: [PLAN.yours.x, PLAN.yours.z],
      uHoverPlot: this.hoverPlot,
      uGlow: pal.glow,
      uGlowDir: glowDir,
      uSkyH: pal.skyH,
    })
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

    gl.useProgram(this.pBox.p)
    gl.bindVertexArray(this.vaoBox)
    setUniforms(gl, this.pBox, {
      ...shared,
      uVP: this.VP,
      uL: pal.light,
      uNight: this.nightAmt,
      uTime: this.now,
      uHover: this.hover,
      uPitch: PITCH,
      uSlab: pal.slab,
      uEdge: pal.edge,
      uCore: pal.core,
      uCoreLit: pal.coreLit,
      uRoof: pal.roof,
      uSun: pal.sun,
      uAmbSky: pal.ambSky,
      uAmbGnd: pal.ambGnd,
      uUp: pal.up,
      uDn: pal.dn,
      uHoverCol: pal.hover,
      uCar: pal.car,
      uEdgeAmt: pal.edgeAmt,
      uRoofEmis: pal.roofEmis,
      uReflect: pal.reflect,
      uCarEmis: pal.carEmis,
    })
    gl.enable(gl.DEPTH_TEST)
    gl.enable(gl.CULL_FACE)
    // Spiegelung im Boden: dieselben Türme nach unten geklappt, mit der Höhe ausgeblendet
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.frontFace(gl.CW)
    setUniforms(gl, this.pBox, { uMirror: -1 })
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, this.nInst)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.disable(gl.BLEND)
    gl.frontFace(gl.CCW)
    setUniforms(gl, this.pBox, { uMirror: 1 })
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, this.nInst)
    if (this.nGhost) {
      gl.bindVertexArray(this.vaoGhost)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufGhost)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.ghost.subarray(0, this.nGhost * INST))
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
      gl.depthMask(false)
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, this.nGhost)
      gl.depthMask(true)
      gl.disable(gl.BLEND)
    }

    // Lichtschein um die Türme (nur abends sichtbar)
    if (pal.halo[0] > 0.002 && this.nHalo) {
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE)
      gl.depthMask(false)
      gl.disable(gl.CULL_FACE)
      gl.useProgram(this.pHalo.p)
      gl.bindVertexArray(this.vaoHalo)
      setUniforms(gl, this.pHalo, { uVP: this.VP, uRight: this.right, uHalo: pal.halo })
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.nHalo)
      gl.depthMask(true)
      gl.disable(gl.BLEND)
    }
    gl.bindVertexArray(null)

    this.onFrame?.()
    this.placeLabels()
  }

  // — Zeiger: welcher Turm oder welcher Bauplatz liegt darunter? —

  private onPointer(e: PointerEvent) {
    const r = this.box.getBoundingClientRect()
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1
    const ny = -(((e.clientY - r.top) / r.height) * 2 - 1)
    this.pointer = { nx, ny, clientX: e.clientX, clientY: e.clientY, mouse: e.pointerType === 'mouse' }
    this.o.onInteract?.()
  }

  private clearPointer() {
    if (!this.pointer) return
    this.pointer = null
    this.setHover(null)
  }

  private pick() {
    if (!this.pointer || this.intro) return
    const { nx, ny } = this.pointer
    const a = M.apply(this.invVP, nx, ny, -1, 1)
    const b = M.apply(this.invVP, nx, ny, 1, 1)
    const o = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]
    let d = [b[0] / b[3] - o[0], b[1] / b[3] - o[1], b[2] / b[3] - o[2]]
    const len = Math.hypot(d[0], d[1], d[2])
    d = d.map(v => v / len)
    const half = FOOT / 2
    let best = -1
    let bestT = 1e9
    for (let i = 0; i < NP; i++) {
      if (this.h[i] < 0.05) continue
      const t = hitBox(o, d, PLAN.plots[i].x, PLAN.plots[i].z, half, Math.max(0.12, this.topY(i)))
      if (t >= 0 && t < bestT) {
        bestT = t
        best = i
      }
    }
    // Der Umriss-Turm steht vor den anderen und ist selbst ein Ziel
    if (this.o.ghost) {
      const t = hitBox(o, d, PLAN.yours.x, PLAN.yours.z, half, Math.max(0.4, this.ghostTop))
      if (t >= 0 && t < bestT) return this.setHover({ plot: -1, yours: true })
    }
    if (best >= 0) return this.setHover({ plot: best })
    if (d[1] < -1e-5) {
      const t = -o[1] / d[1]
      const gx = o[0] + d[0] * t
      const gz = o[2] + d[2] * t
      const m = half + 0.12
      if (Math.abs(gx - PLAN.yours.x) < m && Math.abs(gz - PLAN.yours.z) < m) return this.setHover({ plot: -1, yours: true })
      for (let i = 0; i < NP; i++) {
        const p = PLAN.plots[i]
        if (this.city.symAt[i] >= 0 && Math.abs(gx - p.x) < m && Math.abs(gz - p.z) < m) return this.setHover({ plot: i, ground: true })
      }
    }
    this.setHover(null)
  }

  private setHover(hit: SkylineHit | null) {
    const key = hit ? (hit.yours ? 'y' : (hit.ground ? 'g' : 't') + hit.plot) : ''
    const changed = key !== this.hitKey
    this.hit = hit
    this.hitKey = key
    this.hover = hit && !hit.yours && !hit.ground ? hit.plot : -1
    const gp = hit?.yours ? PLAN.yours : hit?.ground ? PLAN.plots[hit.plot] : null
    this.hoverPlot = gp ? [gp.x, gp.z, 0.7] : [0, 0, 0]
    this.o.onHover?.(hit, this.pointer, changed)
  }

  // — Schilder an den größten Türmen —

  private syncLabels() {
    if (!this.ok) return
    const c = this.city
    const want: number[] = []
    for (let i = 0; i < NP; i++) if (c.weight[i] >= 1.5 && c.symAt[i] >= 0) want.push(i)
    want.sort((x, y) => c.weight[y] - c.weight[x])
    const keep = new Set(want.slice(0, this.wide ? this.o.labels : Math.min(4, this.o.labels)))
    for (const [i, l] of this.labels) {
      if (keep.has(i)) continue
      l.root.remove()
      this.labels.delete(i)
    }
    for (const i of keep) {
      let l = this.labels.get(i)
      if (!l) {
        l = { ...this.o.createLabel(), w: 0, h: 0 }
        l.root.style.opacity = '0'
        this.labelsEl.append(l.root)
        this.labels.set(i, l)
      }
      const [name, value] = this.o.labelText(c, i)
      if (l.name.textContent !== name) l.name.textContent = name
      if (l.value.textContent !== value) l.value.textContent = value
      l.w = 0 // Breite neu messen
    }
  }

  private placeLabels() {
    const placed = this.obstacles.slice()
    const items: { l: SkylineLabel & { w: number; h: number }; i: number; x: number; y: number; front: boolean }[] = []
    for (const [i, l] of this.labels) {
      const p = PLAN.plots[i]
      const s = this.project(p.x, this.topY(i) + 0.05, p.z)
      if (!l.w) {
        l.w = l.root.offsetWidth
        l.h = l.root.offsetHeight
      }
      items.push({ l, i, x: s.x, y: s.y, front: s.front })
    }
    // Von unten nach oben setzen; wer mit einem gesetzten Schild überlappt, rückt darüber
    items.sort((a, b) => b.y - a.y)
    for (const it of items) {
      const { l } = it
      let lead = 14
      const x = clamp(it.x - l.w / 2, 4, Math.max(4, this.cssW - l.w - 4))
      let y = it.y - lead - l.h
      for (let k = 0; k < 6; k++) {
        const hit = placed.find(r => x < r.x + r.w + 4 && x + l.w + 4 > r.x && y < r.y + r.h + 3 && y + l.h + 3 > r.y)
        if (!hit) break
        const ny = hit.y - l.h - 4
        lead += y - ny
        y = ny
      }
      const show = this.labelAmt > 0 && this.h[it.i] > 1.2 && it.front && it.x > 4 && it.x < this.cssW - 4 && y > 2
      if (show) placed.push({ x, y, w: l.w, h: l.h })
      l.root.style.transform = `translate(${x.toFixed(1)}px,${Math.max(2, y).toFixed(1)}px)`
      l.lead.style.height = `${lead}px`
      l.root.style.opacity = show ? '1' : '0'
    }
  }
}
