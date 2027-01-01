/**
 * The shape and colours of Mega Arena's mark: the Mega Evolution helix as printed beside "Wujud Evolusi Mega dari …"
 * on the cards, redrawn as thick lines: the outline (stroke 10.5, round joins) and straight bars across it (stroke 6). So thick on purpose:
 * only two slits and a small triangle at each end stay open, as on the card.
 * Used by the page (MegaMark, Arena) and the icons (scripts/app-icons.ts; run it after a change). viewBox 0 0 64 64.
 */
export const MARK_OUTLINE =
  "M36.49 7.05C24.94 6.59 10.75 13.52 10.75 25.4C10.75 36.62 19 41.24 23.62 44.54C26.79 46.85 27.84 51.8 27.51 56.95C39.06 57.41 53.25 50.48 53.25 38.6C53.25 27.38 45 22.76 40.38 19.46C37.21 17.15 36.16 12.2 36.49 7.05Z";
export const MARK_BARS = "M15.48 14.61L51.4 30.26M10.98 22.81L53.02 41.19M12.6 33.74L48.52 49.39";
/** The browser tab's bars: two instead of three, so the gaps survive 16 pixels. */
export const TAB_BARS = "M13.06 17.6L52.94 34.98M11.06 29.02L50.94 46.4";

export const MARK_STOPS = [[0.08, "#FF5FA8"], [0.4, "#F5C443"], [0.68, "#4FE0B5"], [0.95, "#5AA8FF"]] as const;
