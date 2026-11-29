# Website Closer

**Self-hosted Website Cloning / Archiving PaaS** — specification v1.0 implementation.

Website Closer crawls a target website (HTML, CSS, JavaScript, images, fonts,
SVG, media), stores every capture as an **immutable, versioned snapshot**,
rewrites all references to local relative paths, and lets you **preview**,
**download (ZIP / TAR.GZ)** and **deploy** fully offline-capable copies.

```
Project ──▶ Snapshot 1 ──▶ Snapshot 2 ──▶ Snapshot 3
                │
                ├── site/            rewritten offline site
                ├── metadata.json    URL → asset mappings, crawl config
                ├── snapshot.zip     downloadable archive (§83)
                └── snapshot.tar.gz
```

---

## Repository layout

| Path | Spec § | Contents |
|---|---|---|
| `Dockerfile` | §67 | **All-in-one image**: builds the React frontend and runs API + SPA on a single port |
| `backend/` | §7, §49 | **Runnable reference backend** (Node.js): crawl pipeline, SSRF guard, AES-256-GCM secrets, REST `/api/v1`, WebSocket `/ws`, job scheduler with lease-based crash recovery, preview + site hosting + static SPA serving |
| `backend-java/` | §2, §96 | **Production Spring Boot source** (Java 21): JPA entities + Flyway migration for the §51 schema, auth (Argon2id), SSRF guard, secret cipher, job scheduler, controllers |
| `frontend/` | §59-61, §90 | **React + TypeScript + Vite** UI in the ENTERPRISE-UI dark-graphite design language |
| `worker/browser/` | §10, §23 | **Playwright/Chromium browser worker**: JS rendering, network interception, challenge detection, per-project sessions |
| `test-site/` | §79 | Dedicated test website (srcset, lazy-load, inline CSS, data attributes, iframe, SVG sprites, fonts, redirects) |
| `infrastructure/` | §67, §73 | nginx configs, Prometheus scrape config |
| `docker-compose.yml` | §67 | Full stack: api / scheduler / crawler-worker / browser-worker / frontend / test-site / postgres / redis |
| `scripts/smoke-test.sh` | §78 | End-to-end test: crawl → rewrite → ZIP → preview |
| `docs/` | — | Architecture notes, API reference |

Every service keeps its **Dockerfile inside its build context**
(`backend/Dockerfile`, `frontend/Dockerfile`, `worker/browser/Dockerfile`,
`backend-java/Dockerfile`, `test-site/Dockerfile`), each with a matching
`.dockerignore`.

---

## Quick start (Docker)

### All-in-one container — API + UI on one port

```bash
docker build -t website-closer .
docker run -p 8080:8080 \
  -e WEBSITE_CLOSER_ADMIN_PASSWORD=change-me \
  -v wc-data:/data website-closer
# → http://localhost:8080  (login: admin / change-me)
```

The image multi-stage-builds the React frontend and the API serves it from
the same origin (REST + WebSocket + preview + SPA), so no separate web
server is needed.

### Full production stack (§67)

```bash
export WEBSITE_CLOSER_ENCRYPTION_KEY=$(openssl rand -base64 32)
export WEBSITE_CLOSER_ADMIN_PASSWORD=change-me
docker compose up --build
# → frontend http://localhost:80 , API http://localhost:8080
# → + §79 test website on http://localhost:18081 with:
docker compose --profile demo up --build
```

### Local development (no Docker)

```bash
# Backend — unit tests (§78) + API on :8080
cd backend && npm install && npm test && node src/index.js

# Frontend dev server on :5173 (proxies /api + /ws to :8080)
cd frontend && npm install && npm run dev

# Full e2e smoke test (crawl → rewrite → ZIP → preview)
./scripts/smoke-test.sh
```

> The Java backend requires a JDK 21 + Maven toolchain (`backend-java/pom.xml`);
> inside Docker that toolchain comes from the `maven:3.9-eclipse-temurin-21`
> build stage. The Node backend is the runnable reference implementation of the
> same API contract and is what the sandbox verifies end-to-end.

---

## Architecture (spec §3, §100)

```
React UI ──REST/WS──▶ API (stateless) ──▶ PostgreSQL (metadata)
                          │               Redis (queue/cache)
                          ▼
                    Job Scheduler ──▶ crawler-worker ─┐
                          ├──▶ browser-worker (Playwright/Chromium, sandboxed)
                          ├──▶ asset-worker  (SHA-256 dedup)
                          └──▶ processor-worker (rewrite/validate/package)
                                     │
                                     ▼
                          Storage (content-addressed /objects + snapshot site dirs)
                                     │
                                     ▼
                     Preview ─ Download ─ Deploy (static / nginx / caddy / docker)
```

**Security boundary (§95):** untrusted website content → sandboxed worker →
storage → validated output → API. Downloaded JavaScript is *data*; it only
executes inside the isolated browser worker.

---

## Feature coverage vs. MVP checklist (§98)

- [x] React + TypeScript UI, ENTERPRISE-UI design language (§90)
- [x] Spring Boot API source + PostgreSQL schema (§51) + Redis-ready config
- [x] Project management, snapshots with version history (§5-6, §56)
- [x] Website crawling pipeline, all 8 phases (§7)
- [x] HTML / CSS / JS / images / fonts / SVG / media download
- [x] CSS asset discovery (url, @font-face, @import) (§18)
- [x] HTML asset discovery incl. srcset + data attributes (§16-17, §21)
- [x] Inline CSS + `<style>` rewriting (§19)
- [x] SVG sprite preservation with fragments + xlink (§20)
- [x] JS static-pattern discovery + browser network interception (§22-23)
- [x] URL normalization & depth-aware rewriting (§14-15)
- [x] Snapshot creation, ZIP + TAR.GZ export with metadata.json (§83)
- [x] Crawl progress + realtime logs over WebSocket (§30-31, §50)
- [x] Proxy configuration with health checks + masked secrets (§12-13)
- [x] Per-project cookie jars (§9)
- [x] fetch/curl import with masking (§8)
- [x] Playwright rendering + challenge detection (§10-11)
- [x] SSRF protection with DNS pinning (§44, §76)
- [x] AES-256-GCM secret encryption (§45)
- [x] Auth + roles ADMIN/USER/VIEWER (§46-47), audit log (§48)
- [x] URL filtering / depth / concurrency / throttling (§32-35)
- [x] robots.txt policy (§38), errors/retries/limits (§40-42)
- [x] Pause / resume / cancel / crash recovery (§70-72)
- [x] Preview server (§53), static deployment + site management (§54-55, §87)
- [x] Snapshot diff, search, asset graph (§52, §57-58, §64)
- [x] Notifications + webhooks (§92-93), admin dashboard (§89)
- [x] Health/metrics endpoints (§74), observability config (§73)
- [x] Docker deployment + sandboxed workers (§43, §67)
- [x] Test website suite (§79), unit + e2e tests (§78)

Post-MVP items (§99): OIDC, visual regression, S3 storage, scheduled crawls,
retention policies — interfaces are in place (`DeploymentProvider`,
`StorageProvider`, plugin seams in `backend/src/storage.js`).

---

## REST API (§49) — base `/api/v1`

| Method | Path | Purpose |
|---|---|---|
| POST | `/auth/login` `/auth/logout` | session cookie auth |
| GET/POST | `/projects` | list / create |
| GET/PATCH/DELETE | `/projects/{id}` | read / update / delete |
| GET | `/projects/{id}/snapshots` | version history |
| POST | `/projects/{id}/crawls` | start crawl (wizard config) |
| GET | `/crawls/{id}` | crawl + snapshot status |
| POST | `/crawls/{id}/cancel` `/pause` `/resume` | lifecycle (§70-71) |
| GET/DELETE | `/snapshots/{id}` | read / delete |
| GET | `/snapshots/{id}/download?format=zip\|tar.gz` | export (§83) |
| GET | `/snapshots/{id}/assets` `/graph` `/diff` | assets, dependency graph, diff |
| GET/POST | `/proxies` … `/proxies/{id}/test` | proxy management (§12) |
| GET/POST/DELETE | `/browser/sessions` | browser sessions (§10) |
| GET | `/dashboard` `/search` `/logs` `/audit` `/notifications` `/webhooks` `/settings` `/users` | platform ops |
| GET | `/health` `/health/live` `/health/ready` `/metrics` | observability (§74) |
| WS | `/ws` | `crawl.progress`, `crawl.logs`, `crawl.status`, `crawl.errors`, `browser.status` (§50) |

---

## Configuration (§66)

| Variable | Default | Purpose |
|---|---|---|
| `WEBSITE_CLOSER_PORT` | `8080` | API port |
| `WEBSITE_CLOSER_DATA_PATH` | `./data` | metadata + object storage |
| `WEBSITE_CLOSER_ENCRYPTION_KEY` | generated (dev) | AES-256-GCM master key — **required in production** |
| `WEBSITE_CLOSER_DATABASE_URL` | — | PostgreSQL JDBC URL (Java backend) |
| `WEBSITE_CLOSER_REDIS_URL` | — | Redis for queue/cache |
| `WEBSITE_CLOSER_BROWSER_URL` | `http://127.0.0.1:8091` | browser worker |
| `WEBSITE_CLOSER_ALLOW_PRIVATE` | `false` | SSRF exception for localhost targets (§44) |
| `WEBSITE_CLOSER_MAX_WORKERS` / `MAX_MEMORY` | `8` / `2048` | worker limits (§42) |
| `WEBSITE_CLOSER_ADMIN_USERNAME/PASSWORD` | `admin` / `admin123` | bootstrap admin |

Secrets are never committed to source control (§66).

---

## Testing (§78)

```bash
cd backend && npm test          # unit: normalization, rewriting, srcset, SVG,
                                #       hashing, SSRF, secrets, import, cookies
./scripts/smoke-test.sh         # e2e: create project → crawl test-site →
                                #      verify rewritten HTML/CSS → ZIP integrity → preview
cd frontend && npm run build    # TypeScript strict compile
```

The test website (`test-site/`) exercises every discovery feature required by
§79: srcset, lazy-loading data attributes, inline CSS, `<style>` blocks, SVG
sprites with `#fragment` references, fonts via `@font-face` + preload, iframes,
video posters, JSON APIs and dynamically imported chunks.

---

## License

MIT — use only against websites you are authorized to copy.
