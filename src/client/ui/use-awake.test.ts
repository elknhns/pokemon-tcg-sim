import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { IDLE_MS, keepAwake } from "./use-awake";

let held: { released: boolean; release: () => Promise<void> }[] = [];
const on = () => held.filter((l) => !l.released).length;
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  held = [];
  vi.useFakeTimers();
  const request = async () => {
    const lock = { released: false, release: async () => { lock.released = true; } };
    held.push(lock);
    return lock;
  };
  Object.defineProperty(navigator, "wakeLock", { value: { request }, configurable: true });
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); Reflect.deleteProperty(navigator, "wakeLock"); });

it("holds the screen on once, and lets go at the end, even when stopped before the lock came", async () => {
  const a = keepAwake();
  a.alive();
  await pass(0);
  a.alive();
  await pass(0);
  expect([held.length, on()]).toEqual([1, 1]);
  a.stop();
  expect(on()).toBe(0);
  keepAwake().stop();
  await pass(0);
  expect(on()).toBe(0);
});

it("lets the phone sleep when nothing happens, until something does", async () => {
  const a = keepAwake();
  await pass(IDLE_MS - 1000);
  a.alive();
  await pass(2000);
  expect(on()).toBe(1);
  await pass(IDLE_MS);
  expect(on()).toBe(0);
  a.alive();
  await pass(0);
  expect(on()).toBe(1);
  a.stop();
});

it("takes the lock again when the page comes back", async () => {
  const a = keepAwake();
  await pass(0);
  held[0].released = true; // what the browser does when the page is hidden
  document.dispatchEvent(new Event("visibilitychange"));
  await pass(0);
  expect(on()).toBe(1);
  a.stop();
});

it("does nothing in a browser without it", async () => {
  Reflect.deleteProperty(navigator, "wakeLock");
  const a = keepAwake();
  await pass(0);
  a.stop();
});

it("asks again after a touch, which Safari wants first", async () => {
  let touched = false;
  const { request } = navigator.wakeLock;
  navigator.wakeLock.request = (t) => (touched ? request(t) : Promise.reject(new DOMException("", "NotAllowedError")));
  const a = keepAwake();
  await pass(0);
  expect(on()).toBe(0);
  touched = true;
  dispatchEvent(new Event("pointerup"));
  await pass(0);
  expect(on()).toBe(1);
  a.stop();
});
