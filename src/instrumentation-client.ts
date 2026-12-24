/** Runs before the page is interactive: anything that goes wrong from here on is reported. */
import { reportError } from "@/client/report";

addEventListener("error", (e) => { if (e.error) reportError(e.error); });
addEventListener("unhandledrejection", (e) => reportError(e.reason));
