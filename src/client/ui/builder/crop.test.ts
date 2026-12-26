import { describe, expect, it } from "vitest";
import { CENTRED, drawBox, fit, FRAME_H, moveBy, pictureSize, ZOOM_MAX, zoomAt, type Size } from "./crop";

const WIDE: Size = { w: 1600, h: 900 }, TALL: Size = { w: 500, h: 2000 }, CARD: Size = { w: 630, h: 880 };

/** The picture reaches every edge of the frame. */
const covers = (c: Parameters<typeof fit>[0], p: Size) => {
  const d = drawBox(c, p, 1);
  expect(d.x).toBeLessThanOrEqual(1e-9);
  expect(d.y).toBeLessThanOrEqual(1e-9);
  expect(d.x + d.w).toBeGreaterThanOrEqual(1 - 1e-9);
  expect(d.y + d.h).toBeGreaterThanOrEqual(FRAME_H - 1e-9);
};

describe("card back crop", () => {
  it("starts with the picture just covering the card, never stretched", () => {
    for (const p of [WIDE, TALL, CARD]) {
      covers(CENTRED, p);
      const s = pictureSize(p, 1);
      expect(s.w / s.h).toBeCloseTo(p.w / p.h);
    }
    expect(pictureSize(WIDE, 1).h).toBeCloseTo(FRAME_H);
    expect(pictureSize(TALL, 1).w).toBeCloseTo(1);
  });

  it("can't be moved or zoomed out until a gap shows", () => {
    for (const p of [WIDE, TALL, CARD]) {
      for (const [dx, dy] of [[9, 9], [-9, 9], [9, -9], [-9, -9]]) covers(moveBy({ ...CENTRED, zoom: 2 }, dx, dy, p), p);
      const corner = moveBy({ ...CENTRED, zoom: 3 }, 9, 9, p);
      const out = zoomAt(corner, 0.01, { x: 0.4, y: -0.3 }, p);
      expect(out.zoom).toBe(1);
      covers(out, p);
    }
    expect(moveBy(CENTRED, 5, 5, CARD)).toEqual({ x: expect.closeTo(0), y: expect.closeTo(0), zoom: 1 });
    expect(zoomAt(CENTRED, 100, { x: 0, y: 0 }, CARD).zoom).toBe(ZOOM_MAX);
  });

  it("keeps what's under the finger there while zooming", () => {
    const at = { x: 0.2, y: -0.1 }, c = { x: 0.05, y: 0.02, zoom: 2 };
    const under = (k: typeof c) => { const s = pictureSize(CARD, k.zoom); return [(at.x - k.x) / s.w, (at.y - k.y) / s.h]; };
    const next = zoomAt(c, 1.5, at, CARD);
    expect(under(next)[0]).toBeCloseTo(under(c)[0]);
    expect(under(next)[1]).toBeCloseTo(under(c)[1]);
  });
});
