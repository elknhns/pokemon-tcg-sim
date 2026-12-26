/** Cropping a picture to a card: how it lies under the frame. Sizes are in frame widths, so they hold at any screen size. */

/** The frame's height, in frame widths. */
export const FRAME_H = 88 / 63;
export const ZOOM_MAX = 6;

/** `zoom` 1 just covers the frame; `x`, `y`: how far the picture's centre is from the frame's. */
export interface Crop { x: number; y: number; zoom: number }
export const CENTRED: Crop = { x: 0, y: 0, zoom: 1 };
export interface Size { w: number; h: number }

/** The picture's size in frame widths at this zoom. */
export function pictureSize(p: Size, zoom: number): Size {
  const cover = Math.max(1 / p.w, FRAME_H / p.h) * zoom;
  return { w: p.w * cover, h: p.h * cover };
}

/** The nearest crop that leaves no gap: the picture always reaches every edge of the frame. */
export function fit(c: Crop, p: Size): Crop {
  const zoom = Math.min(ZOOM_MAX, Math.max(1, c.zoom));
  const s = pictureSize(p, zoom);
  const lim = (v: number, room: number) => { const m = Math.max(0, room / 2); return Math.min(m, Math.max(-m, v)) + 0; };
  return { x: lim(c.x, s.w - 1), y: lim(c.y, s.h - FRAME_H), zoom };
}

export const moveBy = (c: Crop, dx: number, dy: number, p: Size): Crop => fit({ ...c, x: c.x + dx, y: c.y + dy }, p);

/** Zoom by a factor around a point (from the frame's centre): what's under it stays under it. */
export function zoomAt(c: Crop, by: number, at: { x: number; y: number }, p: Size): Crop {
  const zoom = Math.min(ZOOM_MAX, Math.max(1, c.zoom * by));
  const k = zoom / c.zoom;
  return fit({ x: at.x - (at.x - c.x) * k, y: at.y - (at.y - c.y) * k, zoom }, p);
}

/** Where to draw the whole picture on a canvas this wide, so that the canvas shows what the frame does. */
export function drawBox(c: Crop, p: Size, width: number) {
  const s = pictureSize(p, c.zoom);
  return { x: (0.5 + c.x - s.w / 2) * width, y: (FRAME_H / 2 + c.y - s.h / 2) * width, w: s.w * width, h: s.h * width };
}
