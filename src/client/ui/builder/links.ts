/** Addresses of the two deck pages. `back`: the page that opened them (the home page or a room). */

/** Only paths on this site. */
export const safeBack = (b: unknown) => (typeof b === "string" && b.startsWith("/") && !b.startsWith("//") && !b.includes("\\") ? b : "/");

const query = (q: Record<string, string>, back: string) => {
  const s = new URLSearchParams(back === "/" ? q : { ...q, back }).toString();
  return s ? `?${s}` : "";
};
export const listHref = (back: string) => `/deck${query({}, back)}`;
/** Play this deck against the computer, then come back to the editor. */
export const tryHref = (id: string, back: string) => `/latihan${query({ deck: id }, back)}`;
/** The same for a deck shared by link, coming back to its page. */
export const trySharedHref = (share: string) => `/latihan${query({ link: share }, "/")}`;
export const editHref = (id: string, back: string) => `/deck/edit${query({ id }, back)}`;
