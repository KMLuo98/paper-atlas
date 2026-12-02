# Mail Atlas backup status

Primary: `fubuikclgsgcxviymshr`, organization `pyuefjcsvkjpupoqvsys`.
Backup: `cyslrsdcnbgatjrxgppz`, organization `nfjgbarozxabdmbomeen`.

The December 2, 2026 copy contains the two Auth accounts with their existing password hashes and identities, profiles, administrator role, mailbox credentials re-encrypted into the destination Vault, and all mailbox database tables. Eleven business tables were compared using row counts and ordered row digests. The copy contains 557 messages, 71 contacts, one local draft, 13 translations, one scheduled-delivery record, manuscript history, and send idempotency records. No scheduled delivery was pending when copied.

Storage downloads on the primary return HTTP 402. Mail attachments, raw MIME files, avatar files and photo candidates have **not** been copied. The backup reports its AI key as configured; model/provider behavior still needs verification before writable activation. Do not describe this as a complete or continuously replicated project.

## Current behavior

On opening the mailbox, the client checks the primary Auth health endpoint. HTTP 402, server unavailability or a network failure triggers a check of the backup's `mail-status` endpoint. Only a verified database snapshot may be selected. Authentication or rate-limit errors do not trigger a switch.

Each project has a separate Auth session and response-cache namespace. The first switch requires signing in with the existing account; primary refresh tokens are never sent to the backup. There is no automatic cross-project replay of an in-flight send.

The backup is a **read-only snapshot**. Sending, scheduling, editing, synchronizing, AI requests and automatic read-flag changes are blocked. Its mail cron jobs were not installed. Both the backend policy and the UI enforce this mode. Primary crons remain unchanged. When opening the site after primary recovery, the read-only snapshot can safely give way to the primary because the snapshot accepts no mailbox changes.

The baseline on the backup is consolidated. Do not replay the entire old migration history into this already initialized project; apply new migrations separately to both projects.

## Completing the backup

1. After primary Storage becomes readable, copy actual `mail-files` and required `avatars` objects with the same paths. Verify byte counts/checksums; Storage metadata alone is not a file copy.
2. Repeat the database snapshot and verify Auth identities, account ownership, message counts/digests, translations, manuscript history and send-idempotency records.
3. Securely configure missing AI/provider secrets and verify authentication, attachments and thumbnail access.
4. Implement and verify continuous change replication and a single active writer before enabling writes. The two databases must never independently run the same pending delivery queue. Do not replay `sending` or `uncertain` deliveries.
5. Only after these checks should `replica_control` be promoted from `snapshot`; setting one readiness flag alone does not enable writes. Automatic writable failover remains unfinished until these requirements are met.

## Traffic estimate

The user supplied a 5,000,000,000-byte budget per organization and a reset on the 16th of each month. Period boundaries use Asia/Shanghai. The next boundary for this snapshot is December 16, 2026, 00:00 CST.

`mail_record_egress` records UTF-8 JSON response-body bytes for `mail-api`, `manuscripts-api` and `scheduled-mail`. It uses server-issued receipt IDs to avoid double counting retries. Unchanged cached responses count only their small conditional response; locally reused thumbnails transfer zero new response bytes. The counter is shared across mailbox users and their devices because it is stored server-side.

This is a **site estimate**, not Supabase billing. It excludes HTTP headers/compression differences, Auth service traffic, direct Storage downloads, other applications, database-to-function traffic and background/external traffic. Historical usage before instrumentation is unknown. The primary's confirmed quota restriction is shown separately until the supplied reset date. It must not be displayed as zero previous usage or a new full allowance. Only service-role code may write counters; the public status endpoint exposes aggregate counters and readiness fields, never messages, users, keys or mailbox credentials.
