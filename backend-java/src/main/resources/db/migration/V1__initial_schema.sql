-- Database model (spec §51), version 1.
CREATE TABLE users (
    id            BIGSERIAL PRIMARY KEY,
    username      VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(512) NOT NULL,
    role          VARCHAR(16)  NOT NULL DEFAULT 'USER',
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE projects (
    id                  BIGSERIAL PRIMARY KEY,
    owner_id            BIGINT REFERENCES users(id),
    name                VARCHAR(255) NOT NULL,
    description         TEXT,
    root_url            TEXT NOT NULL,
    status              VARCHAR(16) NOT NULL DEFAULT 'CREATED',
    configuration_id    BIGINT,
    active_snapshot_id  BIGINT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE snapshots (
    id                BIGSERIAL PRIMARY KEY,
    project_id        BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    status            VARCHAR(16) NOT NULL DEFAULT 'QUEUED',
    started_at        TIMESTAMPTZ,
    completed_at      TIMESTAMPTZ,
    requested_url     TEXT NOT NULL,
    page_count        INTEGER NOT NULL DEFAULT 0,
    asset_count       INTEGER NOT NULL DEFAULT 0,
    html_count        INTEGER NOT NULL DEFAULT 0,
    css_count         INTEGER NOT NULL DEFAULT 0,
    js_count          INTEGER NOT NULL DEFAULT 0,
    image_count       INTEGER NOT NULL DEFAULT 0,
    font_count        INTEGER NOT NULL DEFAULT 0,
    svg_count         INTEGER NOT NULL DEFAULT 0,
    media_count       INTEGER NOT NULL DEFAULT 0,
    bytes_downloaded  BIGINT NOT NULL DEFAULT 0,
    bytes_processed   BIGINT NOT NULL DEFAULT 0,
    failed_requests   INTEGER NOT NULL DEFAULT 0,
    blocked_requests  INTEGER NOT NULL DEFAULT 0,
    skipped_requests  INTEGER NOT NULL DEFAULT 0,
    artifact_path     TEXT
);
CREATE INDEX idx_snapshots_project ON snapshots(project_id);

CREATE TABLE crawl_jobs (
    id               BIGSERIAL PRIMARY KEY,
    project_id       BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    snapshot_id      BIGINT NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
    job_type         VARCHAR(32) NOT NULL DEFAULT 'CRAWL_PAGE',
    status           VARCHAR(16) NOT NULL DEFAULT 'QUEUED',
    priority         INTEGER NOT NULL DEFAULT 100,
    attempt          INTEGER NOT NULL DEFAULT 0,
    lease_expires_at TIMESTAMPTZ,
    config_json      JSONB,
    error            TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    started_at       TIMESTAMPTZ,
    completed_at     TIMESTAMPTZ
);
CREATE INDEX idx_jobs_claim ON crawl_jobs(status, priority, created_at);
CREATE INDEX idx_jobs_lease ON crawl_jobs(status, lease_expires_at);

CREATE TABLE urls (
    id              BIGSERIAL PRIMARY KEY,
    snapshot_id     BIGINT NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
    url             TEXT NOT NULL,
    normalized_url  TEXT NOT NULL,
    depth           INTEGER NOT NULL DEFAULT 0,
    status          VARCHAR(16) NOT NULL DEFAULT 'DISCOVERED',
    content_type    TEXT,
    http_status     INTEGER,
    asset_id        BIGINT,
    local_path      TEXT,
    error           TEXT
);
CREATE INDEX idx_urls_snapshot ON urls(snapshot_id);
CREATE INDEX idx_urls_normalized ON urls(snapshot_id, normalized_url);

CREATE TABLE assets (
    id            BIGSERIAL PRIMARY KEY,
    hash          CHAR(64) NOT NULL,
    content_type  TEXT,
    asset_type    VARCHAR(16),
    size          BIGINT NOT NULL DEFAULT 0,
    storage_path  TEXT NOT NULL,
    ref_count     INTEGER NOT NULL DEFAULT 1,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_assets_hash ON assets(hash);

CREATE TABLE asset_references (
    id                  BIGSERIAL PRIMARY KEY,
    source_url_id       BIGINT NOT NULL REFERENCES urls(id) ON DELETE CASCADE,
    asset_id            BIGINT REFERENCES assets(id),
    target_url_id       BIGINT REFERENCES urls(id),
    original_reference  TEXT,
    rewritten_reference TEXT
);
CREATE INDEX idx_ref_source ON asset_references(source_url_id);
CREATE INDEX idx_ref_asset ON asset_references(asset_id);

CREATE TABLE proxies (
    id                 BIGSERIAL PRIMARY KEY,
    name               VARCHAR(255) NOT NULL,
    host               VARCHAR(255) NOT NULL,
    port               INTEGER NOT NULL,
    username           VARCHAR(255),
    encrypted_password TEXT,
    enabled            BOOLEAN NOT NULL DEFAULT TRUE,
    status             VARCHAR(16) NOT NULL DEFAULT 'OFFLINE',
    last_test_at       TIMESTAMPTZ,
    last_latency_ms    BIGINT
);

CREATE TABLE cookies (
    id              BIGSERIAL PRIMARY KEY,
    project_id      BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    domain          VARCHAR(255) NOT NULL,
    name            VARCHAR(255) NOT NULL,
    encrypted_value TEXT NOT NULL,
    path            VARCHAR(255) DEFAULT '/',
    expires         TIMESTAMPTZ,
    secure          BOOLEAN DEFAULT FALSE,
    http_only       BOOLEAN DEFAULT FALSE,
    same_site       VARCHAR(16)
);
CREATE INDEX idx_cookies_project ON cookies(project_id);

CREATE TABLE crawl_logs (
    id         BIGSERIAL PRIMARY KEY,
    crawl_id   BIGINT NOT NULL,
    timestamp  TIMESTAMPTZ NOT NULL DEFAULT now(),
    level      VARCHAR(8) NOT NULL,
    message    TEXT NOT NULL
);
CREATE INDEX idx_crawl_logs_crawl ON crawl_logs(crawl_id, id);

CREATE TABLE audit_log (
    id        BIGSERIAL PRIMARY KEY,
    actor     VARCHAR(255),
    timestamp TIMESTAMPTZ NOT NULL DEFAULT now(),
    action    VARCHAR(64) NOT NULL,
    target    TEXT,
    metadata  JSONB
);

CREATE TABLE sites (
    id          BIGSERIAL PRIMARY KEY,
    name        VARCHAR(255) NOT NULL,
    hostname    VARCHAR(255) NOT NULL UNIQUE,
    snapshot_id BIGINT REFERENCES snapshots(id),
    project_id  BIGINT REFERENCES projects(id),
    provider    VARCHAR(32) NOT NULL DEFAULT 'STATIC',
    status      VARCHAR(16) NOT NULL DEFAULT 'OFFLINE',
    requests    BIGINT NOT NULL DEFAULT 0,
    bandwidth   BIGINT NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
