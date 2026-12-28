// The new design's rule: text is at least 4.5 to 1 against what it sits on, in light and dark, and never under 12px.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('../../src/ui/tokens.css', import.meta.url), 'utf8')
const HUES = ['blue', 'teal', 'green', 'orange', 'red', 'indigo', 'pink']

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const token = (name, dark) => {
  const pair = css.match(new RegExp(`--tn-${name}:\\s*light-dark\\((#\\w{6}), (#\\w{6})\\)`))
  if (pair) return rgb(pair[dark ? 2 : 1])
  return rgb(css.match(new RegExp(`--tn-${name}:\\s*(#\\w{6})`))[1])
}
const lum = (c) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const mix = (top, under, share) => top.map((v, i) => v * share + under[i] * (1 - share))
const readable = (label, fg, bg) => assert.ok(ratio(fg, bg) >= 4.5, `${label}: ${ratio(fg, bg).toFixed(2)} to 1`)

for (const dark of [false, true]) {
  const mode = dark ? 'dark' : 'light'
  test(`text is readable in ${mode}`, () => {
    for (const bg of ['bg', 'surface', 'surface-2']) {
      for (const fg of ['text', 'text-2']) readable(`${fg} on ${bg}`, token(fg, dark), token(bg, dark))
    }
    for (const hue of HUES) {
      for (const bg of ['bg', 'surface']) readable(`${hue} text on ${bg}`, token(`${hue}-text`, dark), token(bg, dark))
      // Pills and tinted buttons sit on a 15% wash of their own colour.
      const wash = mix(token(hue, dark), token('surface', dark), 0.15)
      readable(`${hue} text on its pill`, token(`${hue}-text`, dark), wash)
    }
    for (const fill of ['action', 'danger']) readable(`white on ${fill}`, [255, 255, 255], token(fill, dark))
  })
}

test('no text token is under 12px', () => {
  const sizes = [...css.matchAll(/--tn-[a-z0-9-]+:\s*([\d.]+)rem/g)].map((m) => Number(m[1]) * 16)
  assert.equal(sizes.length, 8)
  assert.ok(Math.min(...sizes) >= 12)
})
