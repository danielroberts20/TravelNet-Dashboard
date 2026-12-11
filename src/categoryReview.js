// Pure helpers for the Category review page (kept free of React so node:test can run them).

/** Sub-categories that belong to a category, as the API's {category: [sub, ...]} map lists them. */
export function subOptions(categories, category) {
  return (categories && categories[category]) || []
}

/** A category and sub-category go together only if the API's map says so. */
export function isValidChoice(categories, category, sub) {
  return subOptions(categories, category).includes(sub)
}

/** True when the picker holds something other than what the transaction already has. */
export function isChange(item, category, sub) {
  return category !== item.category || sub !== item.sub_category
}

/** "86%" for the share of reviewed rows the model got right, or "n/a" before the first review. */
export function agreementLabel(stats) {
  if (!stats || !stats.reviewed || stats.agreement == null) return 'n/a'
  return Math.round(stats.agreement * 100) + '%'
}

/** "-3.40 USD", plus "(about £2.60)" when the sterling value is known and the currency is not GBP. */
export function formatAmount(item) {
  const amt = Number(item.amount)
  const main = `${amt < 0 ? '-' : '+'}${Math.abs(amt).toFixed(2)} ${item.currency}`
  if (item.currency !== 'GBP' && item.amount_gbp != null) {
    const gbp = Number(item.amount_gbp)
    return `${main} (about ${gbp < 0 ? '-' : '+'}£${Math.abs(gbp).toFixed(2)})`
  }
  return main
}

/** Badge colour for the model's own confidence: sure, unsure, or a guess. */
export function confidenceTone(confidence) {
  if (confidence == null) return 'dim'
  if (confidence >= 0.9) return 'green'
  if (confidence >= 0.7) return 'yellow'
  return 'red'
}

/** What the row shows once the owner has answered. */
export function answerLabel(saved) {
  if (!saved) return ''
  return saved.verdict === 'confirmed'
    ? 'Confirmed'
    : `Changed to ${saved.category} / ${saved.sub_category}`
}
