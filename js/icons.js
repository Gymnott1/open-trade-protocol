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

const line = (d) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
export const ICONS = {
  play: line("M8 5.500v13l10.500-6.500z"),
  stats: line("M5 19v-6M12 19V5M19 19v-9"),
  leaders: line("M7 4h10v5a5 5 0 0 1-10 0zM12 14v4M8 20h8M7 6H4c0 3 1 4.500 3.500 5M17 6h3c0 3-1 4.500-3.500 5"),
  vote: line("M4.500 12.500l5 5 10-11"),
  info: line("M12 11v6M12 7.200v.1M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z"),
  link: line("M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"),
  close: line("M6 6l12 12M18 6L6 18"),
  next: line("M9.500 5.500l6.500 6.500-6.500 6.500"),
  back: line("M14.500 5.500L8 12l6.500 6.500"),
  clock: line("M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7.500V12l3 2"),
  wallet: line("M4 7.500h14.500a1.500 1.500 0 0 1 1.500 1.500v9a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 18zM4 7.500 15 4v3.500M16 13.500h.1"),
};
