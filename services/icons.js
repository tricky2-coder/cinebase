// Inline SVG icons for the views: <%- icon('play') %>
const S = d => ({ d, box: '0 0 24 24', stroke: true });
const F = d => ({ d, box: '0 0 24 24' });

const ICONS = {
  home: S('<path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2h-4v-6h-6v6H5a2 2 0 0 1-2-2z"/>'),
  film: S('<rect x="2" y="6" width="20" height="15" rx="3"/><path d="M2 10h20M7 6l2-3M14 6l2-3"/>'),
  tv: S('<rect x="2" y="7" width="20" height="14" rx="2"/><path d="m8 2 4 4 4-4"/>'),
  // Straw hat silhouette: crown and brim in one shape, with the ribbon cut out
  hat: { box: '0 14 220 114', d: '<path fill-rule="evenodd" d="M110 22C77 22 57 44 55 72C26 76 8 85 6 95C3 108 50 120 110 120C170 120 217 108 214 95C212 85 194 76 165 72C163 44 143 22 110 22ZM57 73C78 82 142 82 163 73L165 85C143 94 77 94 55 85Z"/>' },
  bookmark: S('<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>'),
  search: S('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  calendar: S('<rect x="3" y="4.5" width="18" height="16.5" rx="3"/><path d="M3 10h18M8 2.5v4M16 2.5v4"/>'),
  chevron: S('<path d="m6 9 6 6 6-6"/>'),
  right: S('<path d="m9 6 6 6-6 6"/>'),
  left: S('<path d="m15 6-6 6 6 6"/>'),
  check: S('<path d="M20 6 9 17l-5-5"/>'),
  close: S('<path d="M18 6 6 18M6 6l12 12"/>'),
  plus: S('<path d="M12 5v14M5 12h14"/>'),
  info: S('<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>'),
  play: F('<path d="M8 5.14v14l11-7-11-7z"/>'),
  star: F('<path d="m12 2.5 2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/>'),
  clock: S('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  shuffle: S('<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>'),
  filters: S('<path d="M4 6h10M18 6h2M4 12h2M10 12h10M4 18h8M16 18h4"/><circle cx="16" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="14" cy="18" r="2"/>'),
  tree: S('<path d="m12 2 5 6h-3l4 5h-3.5l4 5h-13l4-5H6l4-5H7zM12 18v4"/>'),
  menu: S('<path d="M4 6h16M4 12h16M4 18h16"/>'),
  party: S('<circle cx="9" cy="8" r="3.5"/><path d="M2.500 20c.6-3.700 3.200-5.500 6.500-5.500s5.900 1.800 6.500 5.500M16 4.800a3.500 3.500 0 0 1 0 6.400M18 14.800c2 .7 3.200 2.400 3.600 5.200"/>'),
  settings: S('<circle cx="12" cy="12" r="3.2"/><path d="M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M18.700 5.300l-2.100 2.100M7.400 16.600l-2.100 2.100"/>'),
  edit: S('<path d="M12 20h9M16.500 3.500a2.100 2.100 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  list: S('<path d="M8 6h13M8 12h13M8 18h13M3.500 6h.01M3.500 12h.01M3.500 18h.01"/>'),
  trash: S('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>'),
  globe: S('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.500 2.600 3.800 5.600 3.800 9s-1.300 6.400-3.800 9c-2.500-2.600-3.800-5.600-3.800-9S9.500 5.600 12 3z"/>'),
  lock: S('<rect x="5" y="11" width="14" height="10" rx="2.500"/><path d="M8 11V7.500a4 4 0 0 1 8 0V11"/>'),
  user: S('<circle cx="12" cy="8" r="4"/><path d="M4.500 21c.8-4.200 3.700-6.300 7.500-6.300s6.700 2.100 7.500 6.300"/>'),
  // Title page, player and lists
  back: S('<path d="M20 12H4M11 5l-7 7 7 7"/>'),
  share: S('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>'),
  dots: S('<path d="M5 12h.01M12 12h.01M19 12h.01"/>'),
  eye: S('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'),
  grid: S('<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>'),
  sort: S('<path d="M7 4v16M3.5 16.5 7 20l3.5-3.5M17 20V4M13.5 7.5 17 4l3.5 3.5"/>'),
  shield: S('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>'),
  flag: S('<path d="M5 21V4M5 4h11l-1.8 4L16 12H5"/>'),
  server: S('<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>'),
  popout: S('<rect x="3" y="5" width="18" height="14" rx="2.5"/><rect x="12" y="11.5" width="6.5" height="5" rx="1" fill="currentColor"/>'),
  expand: S('<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M16 21h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>'),
  prev: S('<path d="M18 5v14L8 12zM5 5v14"/>'),
  next: S('<path d="M6 5v14l10-7zM19 5v14"/>'),
  repeat: S('<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3"/>'),
  undo: S('<path d="M8 5 3.5 9.5 8 14M4 9.5h10a5.5 5.5 0 0 1 0 11h-3"/>'),
  // Sort options
  popular: S('<path d="M12 3c1 3.5 5 5.2 5 10a5 5 0 0 1-10 0c0-1.7.6-3 1.4-4C9 11 10 11.5 11 11.5 11.7 8.500 10.500 6 12 3z"/>'),
  rating: S('<path d="m12 3 2.700 5.700 6.300.8-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.8z"/>'),
  hidden: S('<path d="M6 3h12l4 6-10 12L2 9z"/><path d="M2 9h20M9 9l3 12 3-12"/>'),
  newest: S('<path d="M12 3v3M12 18v3M3 12h3M18 12h3M6 6l1.700 1.700M16.300 16.300 18 18M18 6l-1.700 1.700M7.700 16.300 6 18"/><circle cx="12" cy="12" r="3"/>'),
  now: S('<rect x="2.500" y="5" width="19" height="14" rx="3"/><path d="m10.500 9.500 4 2.500-4 2.500z"/>'),
  upcoming: S('<rect x="3" y="4.500" width="18" height="16.500" rx="3"/><path d="M3 10h18M8 2.500v4M16 2.500v4M12 13v4M10 15h4"/>')
};

module.exports = (name, size = 18) => {
  const i = ICONS[name];
  if (!i) return '';
  const paint = i.stroke
    ? 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'
    : 'fill="currentColor"';
  return `<svg class="ic ic-${name}" viewBox="${i.box}" width="${size}" height="${size}" ${paint} aria-hidden="true">${i.d}</svg>`;
};
