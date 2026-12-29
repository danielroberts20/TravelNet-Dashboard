import { Screen, SectionTabs, StatusLine } from '../../ui'

const TONE = { ok: 'green', warn: 'orange', bad: 'red', unknown: 'gray' }

export const locationTabs = (reviewCount) => [
  { to: '/location/now', label: 'Now' },
  { to: '/location/places', label: 'Places' },
  { to: '/location/trips', label: 'Trips' },
  { to: '/location/patterns', label: 'Patterns' },
  { to: '/location/quality', label: 'Data quality' },
  { to: '/location/review', label: 'Review', badge: reviewCount },
]

/** The heading Now and Places share: the one line about the data (from the server), then the section tabs. */
export function LocationScreen({ data, error, children }) {
  const line = data?.line
  return (
    <Screen title="Location">
      <div className="tn-page">
        {error ? <StatusLine tone="red">Could not load the summary: {error}</StatusLine>
          : line ? <StatusLine tone={TONE[line.status] || 'gray'} to={line.link || undefined}>{line.text}</StatusLine>
            : <StatusLine tone="gray">Loading…</StatusLine>}
        <SectionTabs label="Location" tabs={locationTabs(data?.review_count)} />
        {children}
      </div>
    </Screen>
  )
}
