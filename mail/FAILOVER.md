# Mail Atlas backup status

Original, frozen mailbox snapshot: `fubuikclgsgcxviymshr`, organization `pyuefjcsvkjpupoqvsys`.
Designated active mailbox service: `cyslrsdcnbgatjrxgppz`, organization `nfjgbarozxabdmbomeen`.

The December 2, 2026 copy contains the two Auth accounts with their existing password hashes and identities, profiles, administrator role, mailbox credentials re-encrypted into the destination Vault, and all mailbox database tables. Eleven business tables were compared using row counts and ordered row digests. The copy contains 557 messages, 71 contacts, one local draft, 13 translations, one scheduled-delivery record, manuscript history, and send idempotency records. No scheduled delivery was pending when copied.

Storage downloads on the original return HTTP 402. The original Storage bucket is not fully copied. Missing mail raw MIME files and their embedded attachments are being recovered directly from the connected mail providers. Recovery uses read-only IMAP locks, checks Message-ID before saving and keeps all existing mail rows and metadata. If the provider no longer has a matching original, the file stays pending. New uploads and newly received messages use the new project's storage. Its AI key is configured. This is a controlled single-writer handover, not a complete or continuously replicated project.

## File recovery and browser cache

An authenticated `attachment` or `raw` request can recover a missing raw file into the active project's `mail-files` bucket. A cron-token-protected maintenance request can recover up to 15 specified message IDs in a bounded batch. Neither path sends mail or changes provider flags. Local sent copies are located by Message-ID, never by a similar subject. Temporary Storage errors do not trigger provider downloads.

At bootstrap the browser checks only this signed-in owner's exact photo sources in the former project cache. Existing small JPEG thumbnails can be restored into the active project's derived thumbnail paths; originals and chosen photo paths are never replaced. Original avatars without an available cached or downloadable file remain pending. Photographs must not be substituted by a new public search during migration.

The browser stores response data in IndexedDB when Remember me is enabled. Thumbnails and opened original avatar bytes can remain for 90 days within a 64 MiB / 240-item per-owner cache; other mail responses and opened attachments keep the existing seven-day policy. Original-avatar reads validate the current photo path; repeated reads reuse cached bytes. Mail and attachment reads validate their server versions. Closing and reopening a normal browser preserves this cache. Explicit sign-out clears the signed-in owner's current and former project caches; private browsing, clearing site data or browser storage eviction can remove it. Cache is a speed optimization, not the only file backup.

## Current behavior

The owner explicitly requested that the new organization take over normal sending, receiving and editing. On opening the mailbox, the client checks the new project's `mail-status` endpoint first and uses its verified policy. A recovered original project does not automatically regain writes. If the new project is unavailable, the original may only be selected when its server reports a verified read-only snapshot. If neither can be verified, the app fails closed rather than silently selecting an unavailable project.

Each project has a separate Auth session and response-cache namespace. The first switch requires signing in with the existing account; primary refresh tokens are never sent to the backup. There is no automatic cross-project replay of an in-flight send.

The original project's mailbox policy was frozen and its sync and scheduled-send cron jobs disabled before activating the new writer. No scheduled deliveries or recent active send locks existed at the boundary. The new writer enables normal mail actions and runs both existing mailbox cron dispatchers once per minute. Per-account polling intervals and scheduled delivery times still govern actual work. SMTP connection verification authenticates without delivering a message.

The original is an older read-only snapshot once new changes arrive. Do not change it back to writable or replay its scheduled queue. It must be reconciled with the active project first. Other applications' tables and jobs were not frozen by this mailbox handover.

The baseline on the backup is consolidated. Do not replay the entire old migration history into this already initialized project; apply new migrations separately to both projects.

## Completing the backup

1. After primary Storage becomes readable, copy actual `mail-files` and required `avatars` objects with the same paths. Verify byte counts/checksums; Storage metadata alone is not a file copy.
2. Reconcile database and Auth changes from the active new project toward the original, preserving newer edits, passwords, translations, manuscript history and send-idempotency records. Do not overwrite the active new database with the older original snapshot.
3. Securely configure missing AI/provider secrets and verify authentication, attachments and thumbnail access.
4. Implement and verify continuous change replication before considering automatic writable failover. The two databases must never independently run the same pending delivery queue. Do not replay `sending` or `uncertain` deliveries.
5. Any future writer handover must freeze the current writer, quiesce active work, reconcile and verify the destination, then activate only the destination. Automatic writable switching between both projects remains unfinished.

## Traffic estimate

The user supplied a 5,000,000,000-byte budget per organization. The original organization resets on the 16th; the new organization was created on December 2 and resets on the 2nd. Period boundaries use Asia/Shanghai. The next boundaries are December 16, 2026, 00:00 CST for the original and January 2, 2027, 00:00 CST for the new organization. Correcting the new organization’s period preserves measurements already collected.

`mail_record_egress` records UTF-8 JSON response-body bytes for `mail-api`, `manuscripts-api` and `scheduled-mail`. It uses server-issued receipt IDs to avoid double counting retries. Unchanged cached responses count only their small conditional response; locally reused thumbnails transfer zero new response bytes. The counter is shared across mailbox users and their devices because it is stored server-side.

This is a **site estimate**, not Supabase billing. It excludes HTTP headers/compression differences, Auth service traffic, direct Storage downloads, other applications, database-to-function traffic and background/external traffic. Historical usage before instrumentation is unknown. The primary's confirmed quota restriction is shown separately until the supplied reset date. It must not be displayed as zero previous usage or a new full allowance. Only service-role code may write counters; the public status endpoint exposes aggregate counters and readiness fields, never messages, users, keys or mailbox credentials.
