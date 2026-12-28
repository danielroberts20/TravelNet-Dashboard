// Small line icons drawn for the web. The iOS app uses the matching SF Symbols.
const PATHS = {
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  check: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12.5l2.8 2.8L16.5 9.5',
  pin: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  book: 'M12 6c-2-1.5-4.5-2-8-2v14c3.500 0 6 .5 8 2 2-1.500 4.500-2 8-2V4c-3.500 0-6 .5-8 2zM12 6v14',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  wallet: 'M3 7a2 2 0 0 1 2-2h12v4M3 7v10a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2zM16 14h.01',
  walk: 'M13 3.500a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3zM9 21l3-6-2-2 1-5 3 3 3 1M11 8l-4 2v3M14 15l1.500 6',
  moon: 'M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z',
  route: 'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 17h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7',
  alert: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  chevron: 'M9 5l7 7-7 7',
  heart: 'M12 20s-8-4.7-8-10.5A4.5 4.5 0 0 1 12 6.7a4.5 4.5 0 0 1 8 2.8C20 15.300 12 20 12 20z',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.500 10.900c.3.3.5.7.5 1.100h6c0-.4.2-.8.5-1.100A6 6 0 0 0 12 3z',
  chat: 'M4 5h16v11H10l-5 4v-4H4z',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM9 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.7.3-1 .8-1 1.700M12 17h.01',
  shield: 'M12 3l8 3v5c0 5-3.500 8.500-8 10-4.500-1.500-8-5-8-10V6z',
  calendar: 'M5 5h14v15H5zM5 10h14M9 3v4M15 3v4',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  save: 'M12 4v11M7.500 10.500L12 15l4.500-4.500M5 20h14',
  database: 'M12 3c4 0 7 1.100 7 2.500S16 8 12 8 5 6.900 5 5.500 8 3 12 3zM5 5.500v13C5 19.900 8 21 12 21s7-1.100 7-2.500v-13M5 12c0 1.400 3 2.500 7 2.500s7-1.100 7-2.500',
  wrench: 'M14.500 6.500a4 4 0 0 0 5 5L11 20a2.100 2.100 0 0 1-3-3l8.500-8.500M14.500 6.500a4 4 0 0 1 4-3l-2 3 1.500 1.500 3-2a4 4 0 0 1-1.500 3.500',
}

export default function Icon({ name, size = 22, className }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={name === 'more' ? 3 : 1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}
