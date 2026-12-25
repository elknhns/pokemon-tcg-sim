import { afterEach, expect, it, vi } from "vitest";
import { isCode, newCode } from "@/server/room-code";
import { shareLink } from "./share";

afterEach(() => vi.unstubAllGlobals());
const sheet = (name?: string) => vi.fn(async () => { if (name) throw Object.assign(new Error(name), { name }); });
const phone = (share: unknown, writeText: unknown = vi.fn(async () => {})) => { vi.stubGlobal("navigator", { share, clipboard: { writeText } }); return writeText; };

it("uses the share sheet; closing it copies nothing", async () => {
  const share = sheet(), copy = phone(share);
  expect(await shareLink("Ayo", "http://x/r/ABC234")).toBe("shared");
  expect(share).toHaveBeenCalledWith({ text: "Ayo", url: "http://x/r/ABC234" });
  phone(sheet("AbortError"), copy);
  expect(await shareLink("Ayo", "http://x")).toBe("cancelled");
  expect(copy).not.toHaveBeenCalled();
});

it("copies just the link without a sheet, or when the sheet is refused", async () => {
  for (const share of [undefined, sheet("NotAllowedError")]) {
    const copy = phone(share);
    expect(await shareLink("Ayo", "http://x")).toBe("copied");
    expect(copy).toHaveBeenCalledWith("http://x");
  }
  phone(undefined, async () => { throw new Error("no"); });
  expect(await shareLink("Ayo", "http://x")).toBe("failed");
});

it("a link preview repeats only real room codes", () => {
  for (let i = 0; i < 50; i++) expect(isCode(newCode())).toBe(true);
  for (const s of ["", "ABC", "<B>HAL", "ABC2345", "ABC 23"]) expect(isCode(s)).toBe(false);
});
