"use client";
/** Hand a link to the phone's share sheet, or copy it where there is none. "cancelled": the player closed the sheet. */
export async function shareLink(text: string, url: string): Promise<"shared" | "copied" | "cancelled" | "failed"> {
  if (navigator.share) {
    try {
      await navigator.share({ text, url });
      return "shared";
    } catch (e) {
      if ((e as Error).name === "AbortError") return "cancelled";
      // Refused for another reason: copying may still work.
    }
  }
  return navigator.clipboard.writeText(url).then(() => "copied" as const, () => "failed" as const);
}
