// Measured, not typed: what a good driver manages in one lap of each house in a robot, and how the other four classes compare.
// Par, cleaning targets and deposits all come from here, so the same driving earns the same grade wherever you do it.
// time: seconds. dust and crumbs: share of the reference amount. bill: dollars of damage. raid: dollars in ninety seconds of meaning it
export const HOUSE = {
  nap: { time: 64.4, dust: 0.73, crumbs: 1.13, bill: 242, raid: 2590 },
  nana: { time: 62.8, dust: 0.699, crumbs: 1.12, bill: 1780, raid: 8910 },
  shag: { time: 62.5, dust: 0.645, crumbs: 1.18, bill: 654, raid: 2790 },
  hotel: { time: 64.7, dust: 0.73, crumbs: 1.16, bill: 2440, raid: 15500 },
  smart: { time: 70.8, dust: 0.721, crumbs: 0.933, bill: 3790, raid: 17900 },
  jet: { time: 63.8, dust: 0.811, crumbs: 0.727, bill: 820, raid: 1480 },
  bowl: { time: 55.7, dust: 0.85, crumbs: 1.2, bill: 711, raid: 2710 },
  casino: { time: 61.7, dust: 0.729, crumbs: 1.29, bill: 2070, raid: 7880 },
};
export const CLASS = [
  { time: 1.26, dust: 1.3, crumbs: 1.32, bill: 0.608 },
  { time: 1.1, dust: 1.19, crumbs: 1.22, bill: 0.692 },
  { time: 1.02, dust: 1.31, crumbs: 1.22, bill: 0.742 },
  { time: 1, dust: 1, crumbs: 1, bill: 1 },
  { time: 0.853, dust: 1.15, crumbs: 1.13, bill: 1.15 },
];
