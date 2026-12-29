import { Screen, SectionTabs, StatusLine } from '../../ui'

const TABS = [{ to: '/journal/days', label: 'Days' }, { to: '/journal/entries', label: 'Entries' }]

export default function JournalScreen({ error, children }) {
  return (
    <Screen title="Journal">
      <div className="tn-page">
        <SectionTabs label="Journal" tabs={TABS} />
        {error && <StatusLine tone="red">Could not load: {error}</StatusLine>}
        {children}
      </div>
    </Screen>
  )
}
