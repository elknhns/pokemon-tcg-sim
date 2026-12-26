/** Addresses of the two deck pages. `back`: the page that opened them (the home page or a room). */

/** Only paths on this site. */
export const safeBack = (b: unknown) => (typeof b === "string" && b.startsWith("/") && !b.startsWith("//") && !b.includes("\\") ? b : "/");

const query = (q: Record<string, string>, back: string) => {
  const s = new URLSearchParams(back === "/" ? q : { ...q, back }).toString();
  return s ? `?${s}` : "";
};
export const listHref = (back: string) => `/deck${query({}, back)}`;
export const editHref = (id: string, back: string) => `/deck/edit${query({ id }, back)}`;
