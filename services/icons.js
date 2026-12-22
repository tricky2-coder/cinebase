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
