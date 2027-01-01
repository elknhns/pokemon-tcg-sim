import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Pic } from "./Pic";
import { standIns } from "./preload";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const OWN = "https://asia.pokemon-card.com/id/card-img/id1.png", EN = "https://assets.tcgdex.net/en/sv/sv01/1/low.webp";
function pic(src: string) {
  const box = document.createElement("div");
  act(() => createRoot(box).render(<Pic src={src} alt="" width={63} height={88} />));
  return box.querySelector("img")!;
}
const fail = (img: HTMLImageElement) => act(() => { img.dispatchEvent(new Event("error")); });

it("a card's picture goes through our resizer, TCGdex's comes straight from there", () => {
  expect(pic(OWN).src).toContain("/_next/image?");
  expect(pic(EN).src).toBe(EN);
});

it("one that doesn't load is replaced by its stand-in, and hidden when that fails too", () => {
  standIns.set(OWN, EN);
  const img = pic(OWN);
  fail(img);
  expect([img.src, img.style.visibility]).toEqual([EN, ""]);
  fail(img);
  expect(img.style.visibility).toBe("hidden");
});
