#!/usr/bin/env node
/**
 * Verifies WCAG AA contrast for the Hero's text against the actual
 * composited background: the `bg-gradient-to-r from-nuit/95 via-nuit/80
 * to-nuit/50` overlay, composited over the real pixels of public/hero.jpg,
 * sampled at the approximate on-screen position of the hero's text.
 *
 * lib/contrast.ts's contrastRatio() only accepts opaque hex — this script
 * does the compositing (translucent overlay over the photo, translucent
 * text over that) before calling the same maths, per the project's
 * "composite before measuring" rule (see components/home/Hero.tsx).
 *
 * Layout numbers here mirror components/home/Hero.tsx: -mx-6 full-bleed
 * section, px-8 padding below the md breakpoint / px-14 at and above it,
 * a max-w-2xl (672px) text column, and a max-w-md (448px) cap on the body
 * paragraph. Text-width estimates use approximate average character
 * advance for the relevant font stack/size — real glyph metrics vary by
 * platform, so treat these as engineering estimates with headroom, not a
 * pixel-exact browser measurement.
 *
 * Run: node scripts/hero-contrast.mjs
 * Re-run whenever hero copy, layout, or public/hero.jpg changes.
 */

import sharp from 'sharp'
import { fileURLToPath } from 'node:url'

const HERO_PATH = fileURLToPath(new URL('../public/hero.jpg', import.meta.url))
const HERO_DISPLAY_HEIGHT = 420 // h-[420px] in Hero.tsx

const NUIT = hexToRgb('#14251B')
const PARCHEMIN = hexToRgb('#F5F1E6')
const LAITON_CLAIR = hexToRgb('#D9B676')

// Gradient stops as authored in Hero.tsx: from-nuit/95 via-nuit/80 to-nuit/50
const STOPS = [
  { at: 0, alpha: 0.95 },
  { at: 0.5, alpha: 0.8 },
  { at: 1, alpha: 0.5 },
]

// MD breakpoint (Tailwind default, matches the project's usage elsewhere).
const MD_BREAKPOINT = 768

// Widths to check: mobile through wide desktop. The container -mx-6
// removes the parent <main>'s 24px side padding, and the parent itself is
// capped at max-w-6xl (1152px) + that padding, so hero width saturates at
// ~1200px on very wide viewports.
const VIEWPORTS = [320, 375, 414, 600, 700, 768, 850, 1024, 1152, 1280, 1440, 1920]

// --- Approximate text metrics ------------------------------------------

// eyebrow-caps: 0.625rem (10px), uppercase, system-ui/sans, 0.34em tracking.
const EYEBROW_TEXT = "Compagnie d'Arc · Fontenay-sous-Bois"
const EYEBROW_FONT_PX = 10
const EYEBROW_AVG_CHAR_EM = 0.62 // uppercase sans average advance
const EYEBROW_TRACKING_EM = 0.34
const EYEBROW_TAIL_PX = 12 + 64 // gap-3 (12px) + w-16 separator (64px)

// h1: text-4xl (36px) serif, two lines by wrapping ("Tirer, c'est d'abord"
// / "appartenir."). The longer rendered line is measured.
const H1_LONGEST_LINE = "Tirer, c'est d'abord"
const H1_FONT_PX = 36
const H1_AVG_CHAR_EM = 0.5 // mixed-case serif average advance

// Body copy is hard-capped by max-w-md (448px) regardless of glyph
// metrics, so its right edge is simply padding + 448.
const BODY_MAX_WIDTH_PX = 448

function estimateTextWidth(text, fontPx, avgCharEm, trackingEm = 0) {
  const chars = text.length
  const glyphWidth = chars * fontPx * avgCharEm
  const trackingWidth = trackingEm > 0 ? (chars - 1) * fontPx * trackingEm : 0
  return glyphWidth + trackingWidth
}

function gradAlphaAtFraction(frac) {
  for (let i = 0; i < STOPS.length - 1; i++) {
    const a = STOPS[i]
    const b = STOPS[i + 1]
    if (frac >= a.at && frac <= b.at) {
      const t = (frac - a.at) / (b.at - a.at)
      return a.alpha + t * (b.alpha - a.alpha)
    }
  }
  return STOPS[STOPS.length - 1].alpha
}

function hexToRgb(hex) {
  const h = hex.replace('#', '')
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

function compositeRGB(fg, alpha, bg) {
  return [
    alpha * fg[0] + (1 - alpha) * bg[0],
    alpha * fg[1] + (1 - alpha) * bg[1],
    alpha * fg[2] + (1 - alpha) * bg[2],
  ]
}

function channelToLinear(v) {
  const c = v / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function relativeLuminance([r, g, b]) {
  return 0.2126 * channelToLinear(r) + 0.7152 * channelToLinear(g) + 0.0722 * channelToLinear(b)
}

function contrastRatioRGB(a, b) {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  const lighter = Math.max(la, lb)
  const darker = Math.min(la, lb)
  return (lighter + 0.05) / (darker + 0.05)
}

async function sampleHeroBackground(heroWidth) {
  const meta = await sharp(HERO_PATH).metadata()
  const targetW = heroWidth
  const targetH = HERO_DISPLAY_HEIGHT
  // object-cover: scale to fully cover the target box, crop the overflow.
  const scale = Math.max(targetW / meta.width, targetH / meta.height)
  const dispW = Math.round(meta.width * scale)
  const dispH = Math.round(meta.height * scale)
  const cropY = Math.max(0, Math.round((dispH - targetH) / 2))
  const cropX = Math.max(0, Math.round((dispW - targetW) / 2))
  const { data, info } = await sharp(HERO_PATH)
    .resize(dispW, dispH)
    .extract({
      left: cropX,
      top: cropY,
      width: Math.min(targetW, dispW - cropX),
      height: Math.min(targetH, dispH - cropY),
    })
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { data, info }
}

function avgRegion(data, info, x0, x1, y0, y1) {
  let r = 0
  let g = 0
  let b = 0
  let n = 0
  const xEnd = Math.min(x1, info.width)
  const yEnd = Math.min(y1, info.height)
  for (let y = Math.max(0, y0); y < yEnd; y++) {
    for (let x = Math.max(0, x0); x < xEnd; x++) {
      const idx = (y * info.width + x) * info.channels
      r += data[idx]
      g += data[idx + 1]
      b += data[idx + 2]
      n++
    }
  }
  return n === 0 ? [0, 0, 0] : [r / n, g / n, b / n]
}

async function main() {
  const eyebrowWidth = estimateTextWidth(EYEBROW_TEXT, EYEBROW_FONT_PX, EYEBROW_AVG_CHAR_EM, EYEBROW_TRACKING_EM) + EYEBROW_TAIL_PX
  const h1Width = estimateTextWidth(H1_LONGEST_LINE, H1_FONT_PX, H1_AVG_CHAR_EM)

  const rows = []
  let worst = { ratio: Infinity }

  for (const heroWidth of VIEWPORTS) {
    const pad = heroWidth >= MD_BREAKPOINT ? 56 : 32 // px-14 vs px-8

    const candidates = [
      { label: 'eyebrow (laiton-clair, opaque)', color: LAITON_CLAIR, alpha: 1, rightEdge: pad + eyebrowWidth },
      { label: 'h1 longest line (parchemin, opaque)', color: PARCHEMIN, alpha: 1, rightEdge: pad + h1Width },
      { label: 'body copy (parchemin/75)', color: PARCHEMIN, alpha: 0.75, rightEdge: pad + BODY_MAX_WIDTH_PX },
    ]

    const { data, info } = await sampleHeroBackground(heroWidth)
    const yMid0 = Math.round(HERO_DISPLAY_HEIGHT * 0.3)
    const yMid1 = Math.round(HERO_DISPLAY_HEIGHT * 0.7)

    for (const c of candidates) {
      // Pixel indices must be integers — avgRegion indexes a flat byte
      // buffer, and a fractional offset silently reads undefined bytes
      // (NaN propagates through every downstream sum).
      const textRight = Math.round(Math.min(c.rightEdge, heroWidth - 8))
      const frac = textRight / heroWidth
      const overlayAlpha = gradAlphaAtFraction(frac)
      const bgPixel = avgRegion(data, info, Math.max(0, textRight - 40), textRight, yMid0, yMid1)
      const overlaidBg = compositeRGB(NUIT, overlayAlpha, bgPixel)
      const textColor = c.alpha < 1 ? compositeRGB(c.color, c.alpha, overlaidBg) : c.color
      const ratio = contrastRatioRGB(textColor, overlaidBg)

      rows.push({ heroWidth, label: c.label, frac, overlayAlpha, ratio })
      if (ratio < worst.ratio) worst = { ratio, heroWidth, label: c.label, frac, overlayAlpha }
    }
  }

  for (const r of rows) {
    console.log(
      `w=${String(r.heroWidth).padStart(4)}  frac=${r.frac.toFixed(2)}  α=${r.overlayAlpha.toFixed(2)}  ratio=${r.ratio.toFixed(2)}  ${r.ratio < 4.5 ? '❌ FAILS AA (small text)' : ''}  ${r.label}`,
    )
  }

  console.log('')
  console.log(
    `Worst case: ${worst.ratio.toFixed(2)}:1 at hero width ${worst.heroWidth}px (${worst.label}), overlay alpha ${worst.overlayAlpha.toFixed(2)}`,
  )
  console.log(worst.ratio >= 4.5 ? 'PASS — clears the 4.5:1 AA floor for small text.' : 'FAIL — below the 4.5:1 AA floor.')
}

main()
