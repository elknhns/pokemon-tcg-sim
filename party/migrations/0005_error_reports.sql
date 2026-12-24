-- Problems reported by pages and rooms, one row per problem and build. No account, name or address is kept.
-- `sample`: the first report of it as gzipped JSON (src/server/reports.ts); read with `npm run reports`.
CREATE TABLE error_reports (
  fingerprint TEXT NOT NULL,
  build TEXT NOT NULL,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  count INTEGER NOT NULL,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  sample BLOB,
  PRIMARY KEY (fingerprint, build)
);
CREATE INDEX error_reports_first ON error_reports(first_at);
