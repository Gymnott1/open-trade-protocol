// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Our own drawings. Every finger is a thick line with a thin gap around it, so the hands read well at any size.
const finger = (d, w = 9) => `<path class="gap" stroke-width="${w + 4}" d="${d}"/><path stroke-width="${w}" d="${d}"/>`;
const hand = (body) => `<svg class="hand" viewBox="0 0 64 64" aria-hidden="true" focusable="false">${body}</svg>`;
const palm = (d) => `<path class="solid" d="${d}"/>`;

export const HANDS = {
  rock: hand(palm("M15 30h36v12c0 9-6 15-15 15h-5c-9 0-16-6-16-15z")
    + finger("M47.500 24v11", 8.500) + finger("M38 21.500v13", 8.500) + finger("M28.500 21v13", 8.500) + finger("M19 23v12", 8.500)
    + finger("M17.500 42.500c6-3.500 11-4 18.500-3", 9)),
  paper: hand(palm("M19 32h28v11c0 9-5 15-14 15s-14-6-14-14z")
    + finger("M23 36 19.500 15", 7.600) + finger("M31 34V9", 7.600) + finger("M39 35l3.500-23", 7.600) + finger("M45.500 39l6.500-17", 7.200)
    + finger("M22 47 10.500 35", 8)),
  scissors: hand(palm("M19 42h28v2c0 9-5 14-14 14s-14-5-14-14z")
    + finger("M27 36 19 9.500", 8.200) + finger("M35 35 45 9.500", 8.200)
    + finger("M43.500 35.500v6", 8) + finger("M20.500 43c5-2.500 10-2.500 17 1", 8.600)),
};

const icon = (d) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
export const ICONS = {
  close: icon("M6 6l12 12M18 6L6 18"),
  next: icon("M9.500 5.500l6.500 6.500-6.500 6.500"),
  back: icon("M14.500 5.500L8 12l6.500 6.500"),
  clock: icon("M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7.500V12l3 2"),
  wallet: icon("M4 7.500h14.500a1.500 1.500 0 0 1 1.500 1.500v9a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 18zM4 7.500 15 4v3.500M16 13.500h.1"),
  first: icon("M17.500 5.500 11 12l6.500 6.500M6.500 5.500v13"),
  last: icon("M6.500 5.500 13 12l-6.500 6.500M17.500 5.500v13"),
  up: icon("M12 19V5M6 11l6-6 6 6"),
  down: icon("M12 5v14M6 13l6 6 6-6"),
  filter: icon("M4 7h16M7 12h10M10 17h4"),
  equal: icon("M5 9h14M5 15h14"),
  plus: icon("M12 5v14M5 12h14"),
  check: icon("M5 12.500l4.500 4.500L19 7.500"),
  key: icon("M8.500 19a4.500 4.500 0 1 1 3.200-7.700L20 3M17 6l2.500 2.500M14 9l2 2"),
};

/** A medal for the first three ranks. */
export const medal = (rank) => `<svg class="medal m${rank}" viewBox="0 0 32 32" role="img" aria-label="Rank ${rank}"><path class="ribbon" d="M9 2h5l3 9-5 2zM23 2h-5l-3 9 5 2z"/><circle cx="16" cy="20" r="10"/><text x="16" y="24.500">${rank}</text></svg>`;
