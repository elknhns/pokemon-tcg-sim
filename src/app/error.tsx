"use client";
import { ErrorScreen } from "@/client/ui/ErrorScreen";

export default function PageError({ error }: { error: Error & { digest?: string } }) {
  return <ErrorScreen error={error} />;
}
