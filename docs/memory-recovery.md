# Memory recovery

History now uses the existing SQLite database in DATA_DIR. On first access,
recent points from snapshots.json are imported in 64 KiB chunks in a transaction.
The source JSON is preserved. Reads are limited to one story and 14,400 points;
points older than ten days are removed during recording, including expired stories.
Allow additional disk space for the imported history and SQLite WAL.

Market response caches have a 128-entry ceiling, and missing-candle lookups
have a 256-entry ceiling. Broad volume listings discard unused contracts.
Market fetch concurrency is limited to three page requests and one bulk request.
Concurrent story and volume builds share a promise; background recording skips
an interval while its previous refresh is pending.

Deploy the latest GitHub commit in Railway and keep DATA_DIR=/data and the
existing volume. Retain the current memory setting for the first comparison;
do not raise it past the service's available RAM. Watch runtime logs and memory
through several refresh intervals. A passing build alone does not prove recovery.
DISABLE_HISTORY_RECORDING=1 disables the background timer only; requests still
record snapshots. It is an optional diagnostic, not required for this release.

Validation: production build and 33 automated tests pass. Tests also pass with
a 256 MiB JavaScript heap. This is not a 512 MiB container load test; production
traffic and the actual persisted history have not been reproduced locally.

## Demo recovery follow-up

The volume endpoint now reports only events represented in displayed stories,
with matching UI labels. It no longer triggers the broad exchange crawl.
Story builds are shared and cached for 30 seconds. Next.js's default 50 MB
in-memory incremental cache is disabled. Docker's health check follows PORT,
including Railway's observed port 8080, instead of always probing port 3000.
