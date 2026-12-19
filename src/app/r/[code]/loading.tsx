import { Loading } from "@/client/ui/Loading";
import { PageFade } from "@/client/ui/PageFade";

/** Prefetched with the route, so it shows the moment a room is opened. */
export default function RoomLoading() {
  return <PageFade><Loading text="Membuka room…" /></PageFade>;
}
