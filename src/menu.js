// The nine destinations, used by the sidebar (desktop) and the bottom bar and More sheet (phone).
export const DESTINATIONS = [
  { to: '/',         label: 'Today',    icon: 'sun',    tone: 'orange', end: true },
  { to: '/review',   label: 'Review',   icon: 'check',  tone: 'blue' },
  { to: '/location', label: 'Location', icon: 'pin',    tone: 'teal' },
  { to: '/finance',  label: 'Finance',  icon: 'wallet', tone: 'green' },
  { to: '/health',   label: 'Health',   icon: 'heart',  tone: 'pink' },
  { to: '/journal',  label: 'Journal',  icon: 'book',   tone: 'indigo' },
  { to: '/insights', label: 'Insights', icon: 'bulb',   tone: 'orange' },
  { to: '/trevor',   label: 'Trevor',   icon: 'chat',   tone: 'indigo' },
  { to: '/system',   label: 'System',   icon: 'gear',   tone: 'gray' },
]

const ON_BAR = ['/', '/review', '/location', '/journal']
export const BAR = DESTINATIONS.filter((d) => ON_BAR.includes(d.to))
export const MORE = DESTINATIONS.filter((d) => !ON_BAR.includes(d.to))

// Is this address a destination's own page or one of the pages under it?
export const under = (pathname, to) => (to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`))
