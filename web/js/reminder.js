// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Reminders to look at a posted challenge, as a calendar file. Nobody can warn a player while the page is closed: there is no server.
const H = 3600, LATE_MOVE = 1800; // a taker has half an hour to move

/** When to look, so that a move is always seen with time to spare: every 2 hours for a 4-hour challenge, at 9 and 21 o'clock for a 24-hour one.
 *  The last time is after the last moment a move can come. */
function times({ window, takeBy, now }) {
  const last = takeBy + LATE_MOVE, list = [];
  if (window < 12 * H) for (let t = now + window / 2; list.at(-1) === undefined || list.at(-1) < last; t += window / 2) list.push(t);
  else {
    const day = new Date(now * 1000);
    day.setHours(9, 0, 0, 0); // the player's own clock, also when it changes in between
    for (let i = 0; list.at(-1) === undefined || list.at(-1) < last; i++) {
      const t = new Date(day.getFullYear(), day.getMonth(), day.getDate() + Math.floor(i / 2), i % 2 ? 21 : 9).getTime() / 1000;
      if (t > now) list.push(t);
    }
  }
  return list;
}

const stamp = (t) => new Date(t * 1000).toISOString().replace(/[-:]|\.\d+/g, "");
/** Calendars take lines of at most 75 bytes. A line that goes on starts with a space. */
const fold = (line) => line.match(/.{1,73}/g).join("\r\n ");

/** One entry for each time, because not every calendar understands "every 12 hours". Holds nothing secret: no move, no code, no address of the player. */
export function reminders({ id, chainId, board, url, now, ...rest }) {
  const entry = (t, i) => ["BEGIN:VEVENT", `UID:${id}-${i}-${chainId}-${board}@open-trade`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(t)}`, "DURATION:PT15M", `SUMMARY:Check your challenge ${id}`,
    `DESCRIPTION:If someone played it\\, reveal your move in time. Otherwise you lose your stake and deposit. ${url}`, "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:PT0M", `DESCRIPTION:Check your challenge ${id}`, "END:VALARM", "END:VEVENT"];
  return [...["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Open Trade Protocol//Reminders//EN"], ...times({ now, ...rest }).flatMap(entry), "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}
