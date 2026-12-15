// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// A link to one staked challenge. It holds only public numbers: the network, the board and the challenge.

export const takeLink = ({ origin, pathname }, { chainId, board }, id) => `${origin}${pathname}#take=${chainId}-${board.toLowerCase()}-${id}`;

/** null for anything that is not such a link. */
export function readTakeLink(hash) {
  const m = /^#take=(\d{1,12})-(0x[0-9a-fA-F]{40})-([1-9]\d{0,11})$/.exec(hash ?? "");
  return m ? { chainId: Number(m[1]), board: m[2].toLowerCase(), id: Number(m[3]) } : null;
}
