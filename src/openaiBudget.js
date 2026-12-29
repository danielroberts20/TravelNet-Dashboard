// The one part of the OpenAI credit card the browser does itself (the rest is written by the server).

/** The typed amount as a number of dollars ("$12.50" is fine), or null if it is not one. */
export function parseAmount(text) {
  const t = String(text ?? '').trim().replace(/^\$/, '')
  if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(t)) return null
  const n = Number(t)
  return n <= 10000 ? n : null
}
