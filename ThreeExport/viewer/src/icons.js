// Line icons (24 × 24, drawn with the current text colour). Elements with data-icon="name"
// get the icon put in front of their content by placeIcons(); code uses ICONS directly.
const svg = (body) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;

export const ICONS = {
  copy: svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>'),
  colour: svg('<path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 2-2 0-1.4-1.2-1.8-1.2-3 0-1.1.9-2 2-2H17a4 4 0 0 0 4-4c0-3.9-4-7-9-7z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10.5" cy="7" r="1.2"/><circle cx="15" cy="7.5" r="1.2"/>'),
  filter: svg('<path d="M4 5h16l-6.2 7.4V19l-3.6-1.8v-4.8z"/>'),
  // a triangle with an exclamation mark
  warning: svg('<path d="M12 4 2.8 20h18.4z"/><path d="M12 10v4.5M12 17.2v.3"/>'),
  check: svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  hide: svg('<path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.6"/><path d="M4 20 20 4"/>'),
  cut: svg('<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.1 8.1 20 19M8.1 15.9 20 5"/>'),
  isolate: svg('<rect x="8.5" y="8.5" width="7" height="7" rx="1"/><path d="M3 7V4.5A1.5 1.5 0 0 1 4.5 3H7M17 3h2.5A1.5 1.5 0 0 1 21 4.5V7M21 17v2.5a1.5 1.5 0 0 1-1.5 1.5H17M7 21H4.5A1.5 1.5 0 0 1 3 19.5V17" stroke-dasharray="2 2.2"/>'),
  // a block with four arrows pointing away from it
  explode: svg('<rect x="9" y="9" width="6" height="6" rx="1"/><path d="M7 7 3.5 3.5m0 0v3.2m0-3.2h3.2M17 7l3.5-3.5m0 0v3.2m0-3.2h-3.2M7 17l-3.5 3.5m0 0v-3.2m0 3.2h3.2M17 17l3.5 3.5m0 0v-3.2m0 3.2h-3.2"/>'),
  // a ruler with ticks
  measure: svg('<path d="m3.5 15.8 12.3-12.3 4.7 4.7L8.2 20.5z"/><path d="m7.3 12 1.9 1.9M10.1 9.2l1.4 1.4M12.9 6.4l1.9 1.9"/>'),
  // a block cut into three Parts
  zones: svg('<path d="M3 9.5 9 6.5h12l-6 3z"/><path d="M3 9.5v7h12v-7M15 16.5l6-3v-7"/><path d="M7 9.5v7M11 9.5v7M7 9.5l6-3M11 9.5l6-3"/>'),
  // a wall with a window, one of its faces hatched
  areas: svg('<path d="M4 7.5 14 4v13L4 20.5z"/><path d="M14 4l6 2.5v13L14 17"/><path d="M4 12.5 9 6M4 17.5 14 5.5M7.5 19 14 11"/>'),
  // two blocks, one into the other, and a spark where they meet
  clash: svg('<path d="M3.5 13.5v7h9.5v-4"/><path d="M3.5 13.5v-3H8"/><path d="M20.5 10.5v-7H11v4"/><path d="M20.5 10.5v3H16"/><path d="m12 8.6 1.1 2.3 2.3 1.1-2.3 1.1L12 15.4l-1.1-2.3L8.6 12l2.3-1.1z"/>'),
  // a table with a header row
  table: svg('<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10"/>'),
  // a floppy disk: save the page
  save: svg('<path d="M5.5 4h10.8L20 7.7v10.8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4z"/><path d="M8 4v4.5h7V4M7.5 20v-6h9v6"/>'),
  // a gear: Settings
  settings: svg('<circle cx="12" cy="12" r="3"/><path d="M10.3 3h3.4l.5 2.4 1.6.9 2.3-.8 1.7 2.9-1.8 1.6v1.9l1.8 1.6-1.7 2.9-2.3-.8-1.6.9-.5 2.4h-3.4l-.5-2.4-1.6-.9-2.3.8-1.7-2.9 1.8-1.6v-1.9L3.9 8.4l1.7-2.9 2.3.8 1.6-.9z"/>'),
  // a floor grid seen in perspective
  grid: svg('<path d="M8 6h8l5 13H3z"/><path d="M6.3 10.5h11.4M4.7 14.5h14.6M10.7 6 9 19M13.3 6 15 19"/>'),
  download: svg('<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14"/>'),
  // corners of a frame: fit to view
  fit: svg('<path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/><circle cx="12" cy="12" r="2.2"/>'),
  zoom: svg('<circle cx="10.5" cy="10.5" r="6"/><path d="m20 20-5.2-5.2M10.5 8v5M8 10.5h5"/>'),
  chevron: svg('<path d="m6 9 6 6 6-6"/>'),
  undo: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  // a box drawn with its hidden edges: see-through
  cube: svg('<path d="M12 3.5 4.5 7.8v8.4l7.5 4.3 7.5-4.3V7.8z"/><path d="M4.5 7.8 12 12l7.5-4.2M12 12v8.5"/><path d="M4.5 16.2 12 12" stroke-dasharray="1.6 1.8" opacity=".6"/>'),
  // a turning arrow
  turn: svg('<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.8 3.8v3.6h-3.6"/>'),
  // a bookmark: saved views
  bookmark: svg('<path d="M7 3.5h10a1 1 0 0 1 1 1V20.5l-6-4-6 4V4.5a1 1 0 0 1 1-1z"/>'),
  eye: svg('<path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.6"/>'),
  // two sheets, one behind the other: the files in the scene
  files: svg('<path d="M8 7V4.5A1.5 1.5 0 0 1 9.5 3H15l4 4v9.5a1.5 1.5 0 0 1-1.5 1.5H16"/><path d="M4.5 7H10l4 4v8.5a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 3 19.5v-11A1.5 1.5 0 0 1 4.5 7z"/>'),
  add: svg('<path d="M12 5v14M5 12h14"/>'),
  // two arrows, one each way: a newer version in place of this one
  replace: svg('<path d="M4 8h14m0 0-3.5-3.5M18 8l-3.5 3.5M20 16H6m0 0 3.5-3.5M6 16l3.5 3.5"/>'),
  // four arrows: move
  move: svg('<path d="M12 3v18M3 12h18M12 3 9.5 5.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5"/>'),
  // a calendar page: pick a day or a month
  calendar: svg('<rect x="4" y="5.5" width="16" height="14.5" rx="1.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>'),
};

/** Puts the icon named by data-icon in front of each element's content (once). */
export function placeIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    if (el.firstElementChild?.tagName.toLowerCase() === 'svg') continue;
    const icon = ICONS[el.dataset.icon];
    if (icon) el.insertAdjacentHTML('afterbegin', icon);
  }
}
