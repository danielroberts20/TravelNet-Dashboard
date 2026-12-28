// How the pages use the server's status cards (/api/v1/.../cards). The server decides what each card says.

/** Server cards as the props a hub's ReadinessStrip takes. */
export function stripCards(data) {
  return (data?.cards || []).map((c) => ({
    key: c.key, label: c.label, status: c.status, value: c.headline, sub: c.detail, to: c.link || undefined,
  }))
}

/** The three domain cards before the first answer arrives. */
export const PENDING_DOMAINS = [['finance', 'Finance'], ['location', 'Location'], ['health', 'Health']]
  .map(([key, title]) => ({ key, title, link: `/${key}`, status: 'unknown', lines: [] }))
