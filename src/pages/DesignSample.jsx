// The new look on one page, at /design, with invented data. It calls no API.
import { useState } from 'react'
import {
  Screen, Card, Tile, Pill, Stat, Row, Button, Segmented, Chips, Field, Switch, Bar, Columns,
  Insight, StatusLine, Skeleton, Empty, TabBar,
} from '../ui'

const TABS = [
  { label: 'Today', icon: 'sun' },
  { label: 'Review', icon: 'check' },
  { label: 'Location', icon: 'pin' },
  { label: 'Journal', icon: 'book' },
  { label: 'More', icon: 'more' },
]
const WEEK = [['M', 31], ['T', 54], ['W', 22], ['T', 40], ['F', 68], ['S', 75], ['S', 42]].map(([label, value]) => ({ label, value }))
const HUES = ['blue', 'teal', 'green', 'orange', 'red', 'indigo', 'pink', 'gray']
const SIZES = [
  ['Large title', 'large-title', 30, 700], ['Title', 'title', 26, 600], ['Title 2', 'title-2', 22, 700],
  ['Title 3', 'title-3', 20, 600], ['Body', 'body', 17, 400], ['Subheadline', 'subhead', 15, 400],
  ['Footnote', 'footnote', 13, 400], ['Caption', 'caption', 12, 600],
]

export default function DesignSample() {
  const param = new URLSearchParams(window.location.search).get('theme')
  const [theme, setTheme] = useState({ light: 'Light', dark: 'Dark' }[param] || 'Auto')
  const [filter, setFilter] = useState('All')
  const [range, setRange] = useState('Week')
  const [shown, setShown] = useState(true)
  const [tab, setTab] = useState('Today')
  const noop = () => {}

  return (
    <Screen theme={theme === 'Auto' ? undefined : theme.toLowerCase()} title="Today" subtitle="Tuesday 14 July · Sampleton · sample data">
      <div className="tn-grid">
        <div className="tn-stack">
          <Card tone="orange" title="Needs you" aside={<Pill tone="orange">2 items</Pill>}>
            <div className="tn-rows">
              <Row icon="check" tone="orange" title="5 questions to answer" sub="Oldest from Sunday" onClick={noop} />
              <Row icon="alert" tone="red" title="Watch data is late" sub="Last reading 9 hours ago" onClick={noop} />
            </div>
          </Card>
          <div className="tn-stats">
            <Stat icon="wallet" tone="green" label="Spent today" value="A$42" note="A$8 under usual" />
            <Stat icon="walk" tone="pink" label="Steps" value="8,240" note="About usual" />
            <Stat icon="moon" tone="indigo" label="Sleep" value="7h 12m" note="Last night" />
            <Stat icon="route" tone="teal" label="Distance" value="6.4 km" note="3 places" />
          </div>
          <StatusLine>Everything else is up to date, 4 minutes ago</StatusLine>
        </div>

        <div className="tn-stack">
          <Insight
            sentence="You spend more on days when you walk a long way."
            sure={{ tone: 'orange', label: 'Early sign' }}
            picture={(
              <div className="tn-stack">
                <Bar label="Long walk days" value="A$58" share={0.9} tone="green" />
                <Bar label="Other days" value="A$39" share={0.6} tone="gray" />
              </div>
            )}
            howSure="Based on 38 invented days. A simple average predicts almost as well, so treat this as a hint."
          />
          <Card title="Spending this week" aside={<span className="tn-foot">A$332</span>}>
            <Segmented label="Range" options={['Week', 'Month', 'Trip']} value={range} onChange={setRange} />
            <Columns items={WEEK} tone="blue" label="Spending by day, highest on Saturday" />
          </Card>
        </div>

        <div className="tn-stack">
          <h2 className="tn-title-2">Review</h2>
          <Chips label="Filter" options={['All', 'Money', 'Places', 'Health', 'Journal']} value={filter} onChange={setFilter} />
          <Card>
            <div className="tn-rows">
              <Row icon="wallet" tone="green" title="Was this groceries?" sub="Corner Market · Monday" value="A$23.40" />
            </div>
            <div className="tn-actions">
              <Button>Yes</Button>
              <Button kind="tinted">Change</Button>
              <Button kind="plain">Skip</Button>
            </div>
          </Card>
          <Card title="Recent" aside={<Button kind="plain">See all</Button>}>
            <div className="tn-rows">
              <Row icon="wallet" tone="green" title="Harbour Coffee" sub="Eating out · 08:14" value="A$5.50" onClick={noop} />
              <Row icon="pin" tone="teal" title="Botanic Garden" sub="1h 40m" onClick={noop} />
              <Row icon="book" tone="indigo" title="A long day by the water" sub="Journal · Monday" onClick={noop} />
            </div>
          </Card>
        </div>

        <div className="tn-stack">
          <h2 className="tn-title-2">Forms and states</h2>
          <Card title="Edit place">
            <Field label="Name" defaultValue="Botanic Garden" />
            <Switch label="Show on the map" checked={shown} onChange={setShown} />
            <div className="tn-actions">
              <Button>Save</Button>
              <Button kind="danger">Delete</Button>
              <Button kind="tinted" disabled>Merge</Button>
            </div>
          </Card>
          <Card title="Status">
            <div className="tn-actions">
              <Pill tone="green">Healthy</Pill>
              <Pill tone="orange">Needs a look</Pill>
              <Pill tone="red">Failed</Pill>
              <Pill tone="blue">Running</Pill>
              <Pill>Off</Pill>
            </div>
          </Card>
          <Card tone="trevor" title="Trevor’s brief">
            <p>Purple marks what Trevor wrote, and buttons that ask Trevor.</p>
            <div className="tn-actions">
              <Button tone="trevor">Filled</Button>
              <Button kind="tinted" tone="trevor">Ask Trevor</Button>
              <Pill tone="trevor">Trevor</Pill>
              <Pill tone="indigo">Indigo</Pill>
            </div>
          </Card>
          <Card title="Loading">
            <div className="tn-stack"><Skeleton /><Skeleton width="80%" /><Skeleton width="55%" /></div>
          </Card>
          <Card>
            <Empty title="Nothing to review">New questions show up here.</Empty>
          </Card>
          <Card tone="red" title="Couldn’t load spending">
            <p className="tn-foot">The server didn’t answer. Your data is safe.</p>
            <div className="tn-actions"><Button>Try again</Button></div>
          </Card>
        </div>
      </div>

      <h2 className="tn-title-2 tn-section">Colours and text</h2>
      <div className="tn-grid">
        <Card title="Appearance">
          <Segmented label="Appearance" options={['Auto', 'Light', 'Dark']} value={theme} onChange={setTheme} />
        </Card>
        <Card title="Colours">
          <div className="tn-rows">
            {HUES.map((h) => (
              <div key={h} className="tn-row">
                <Tile icon="check" tone={h} />
                <span className="tn-row-main" style={{ textTransform: 'capitalize' }}>{h}</span>
                <Pill tone={h}>Label</Pill>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Text sizes">
          {SIZES.map(([name, token, px, weight]) => (
            <p key={token} style={{ fontSize: `var(--tn-${token})`, fontWeight: weight }}>{name} <span className="tn-foot">{px}</span></p>
          ))}
          <p className="tn-subtitle">Secondary text is this grey.</p>
        </Card>
      </div>

      <TabBar items={TABS} value={tab} onChange={setTab} />
    </Screen>
  )
}
