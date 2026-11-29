package com.websitecloser.model;

import jakarta.persistence.*;
import java.time.Instant;

/** crawl_logs table (spec §31, §51). Sensitive values redacted at write. */
@Entity
@Table(name = "crawl_logs", indexes = @Index(name = "idx_crawl_logs_crawl", columnList = "crawl_id"))
public class CrawlLogEntity {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "crawl_id", nullable = false) private Long crawlId;
    @Column(nullable = false) private Instant timestamp = Instant.now();
    @Enumerated(EnumType.STRING) @Column(nullable = false)
    private LogLevel level = LogLevel.INFO;
    @Column(nullable = false, columnDefinition = "text") private String message;

    public enum LogLevel { DEBUG, INFO, WARN, ERROR }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getCrawlId() { return crawlId; }
    public void setCrawlId(Long crawlId) { this.crawlId = crawlId; }
    public Instant getTimestamp() { return timestamp; }
    public void setTimestamp(Instant timestamp) { this.timestamp = timestamp; }
    public LogLevel getLevel() { return level; }
    public void setLevel(LogLevel level) { this.level = level; }
    public String getMessage() { return message; }
    public void setMessage(String message) { this.message = message; }
}
