/** A route's content: crossfades when you navigate to or away from it, and at no other time. */
import { ViewTransition, type ReactNode } from "react";

export const PageFade = ({ children }: { children: ReactNode }) => (
  <ViewTransition enter="page" exit="page" default="none">{children}</ViewTransition>
);
