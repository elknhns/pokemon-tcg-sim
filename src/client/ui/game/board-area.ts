/**
 * The width the board has on screen: the window without the side panel (`--side` in globals.css, 0 on a
 * phone or tablet). Half of it is the board's centre, where cards come up.
 */
export function boardWidth(): number {
  if (typeof window === "undefined") return 400;
  return window.innerWidth - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--side")) || 0);
}
