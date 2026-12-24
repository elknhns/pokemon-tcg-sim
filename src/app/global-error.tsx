"use client";
/** The root layout itself broke, so this brings its own document and styles. */
import "./globals.css";
import { ErrorScreen } from "@/client/ui/ErrorScreen";

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="id">
      <body><ErrorScreen error={error} /></body>
    </html>
  );
}
