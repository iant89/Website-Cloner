# Website Closer — Architecture Notes

Implements the *Website Closer Production PaaS Design Specification v1.0*.

## Two-layer backend strategy

The spec nominally targets Java 25 + Spring Boot + PostgreSQL + Redis (§2); this
implementation targets **Java 21** for broader toolchain availability. Because
the build sandbox has no JDK/Maven/Docker, the repository ships:

1. **`backend/` — runnable reference implementation (Node.js, zero deps beyond
   `ws`)**. It implements the exact API contract (§49-50), the full crawl
   pipeline (§7), SSRF (§44/§76), secrets (§45), auth/roles (§46-47), audit
   (§48), jobs + crash recovery (§69-72), preview (§53) and export (§83).
   This is what the unit + e2e tests exercise.
2. **`backend-java/` — production Spring Boot source**. Same domain model and
   endpoints; JPA entities + Flyway migration implement the §51 schema. Build
   with `mvn -pl backend-java package` on a JDK 21 toolchain, or via the
   multi-stage `backend-java/Dockerfile` (`maven:3.9-eclipse-temurin-21`).

Both front the same frontend (`frontend/`) and browser worker (`worker/browser/`).

## Crawl pipeline (§7)

| Phase | Module | Notes |
|---|---|---|
| 1 Initialize | `crawler.js initCrawl` | validates URL, loads config/proxy/cookies |
| 2 Fetch root | `fetcher.js fetchWithRetries` | redirects recorded, error taxonomy (§40) |
| 3 Parse | `discovery.js` | HTML tags/attrs, srcset, data-attrs, inline CSS, `<style>`, CSS `url()`/`@import`, SVG use/image, JS static patterns |
| 4 Asset queue | `crawler.js` queue | DISCOVERED → NORMALIZED → QUEUED → DOWNLOADING → PROCESSING → STORED |
| 5 Recursive | depth + filters | allow/deny patterns, per-host concurrency, delay range (§32-35) |
| 6 Rewrite | `rewrite.js` | filesystem-depth-aware relative refs (§15) |
| 7 Validation | `crawler.js validate` | missing assets, unresolved URLs reported |
| 8 Package | `storage.js` | site dir + metadata.json + ZIP + TAR.GZ |

## Key invariants

- **Canonical URL = asset identity** (§14). Fragments stripped for fetch, kept
  for SVG `#symbol` refs (§20).
- **SHA-256(content) = object identity** (§25): `objects/sha256/ab/abcdef…`,
  shared across snapshots; site dirs hold rewritten copies.
- **SSRF before every request** (§44/§76): DNS resolve → IP check → connect to
  the pinned address (anti-rebinding). Private/metadata ranges blocked unless
  `WEBSITE_CLOSER_ALLOW_PRIVATE` or explicit allowlist (admin-only exception).
- **Secrets**: AES-256-GCM at rest, masked in API responses, redacted from
  logs (`security.js redact`).
- **Jobs**: lease + heartbeat; expired lease ⇒ re-queue ⇒ another worker
  resumes (§72). Pause preserves queue/state/session/cookies (§71).
- **Untrusted content** (§95): parsed as data; JS executes only in the
  sandboxed browser worker; path traversal blocked at every file write
  (`safeJoin`, zip entries validated).

## Realtime (§50)

WebSocket hub at `/ws` — channels `crawl.progress`, `crawl.logs`,
`crawl.status`, `crawl.errors`, `browser.status`. Same payloads stream from
the Java backend over STOMP `/topic/*` (`CrawlEventsPublisher`).

## Scaling (§68)

API is stateless; workers claim jobs from the queue with leases, so crawler,
browser, asset and processor workers scale horizontally. The docker-compose
file runs `website-closer-worker` with `scale: N` and strict sandbox options
(non-root, cap_drop ALL, no-new-privileges, memory/cpu limits).
