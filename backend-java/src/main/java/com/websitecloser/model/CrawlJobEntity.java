package com.websitecloser.model;

import jakarta.persistence.*;
import java.time.Instant;

/** crawl_jobs table (spec §69, §51): lease-based for crash recovery (§72). */
@Entity
@Table(name = "crawl_jobs")
public class CrawlJobEntity {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "project_id", nullable = false) private Long projectId;
    @Column(name = "snapshot_id", nullable = false) private Long snapshotId;
    @Enumerated(EnumType.STRING) @Column(nullable = false)
    private JobStatus status = JobStatus.QUEUED;
    @Enumerated(EnumType.STRING) @Column(name = "job_type")
    private JobType jobType = JobType.CRAWL_PAGE;
    private int priority = 100;
    private int attempt;
    @Column(name = "lease_expires_at") private Instant leaseExpiresAt;
    @Column(name = "created_at", nullable = false) private Instant createdAt = Instant.now();
    @Column(name = "started_at") private Instant startedAt;
    @Column(name = "completed_at") private Instant completedAt;
    private String error;
    @Column(name = "config_json") private String configJson;

    public enum JobType { CRAWL_PAGE, BYPASS_PROTECTION, DOWNLOAD_ASSET, PROCESS_HTML, PROCESS_CSS, PROCESS_SVG, REWRITE_DOCUMENT, VALIDATE_SNAPSHOT, PACKAGE_SNAPSHOT }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getProjectId() { return projectId; }
    public void setProjectId(Long projectId) { this.projectId = projectId; }
    public Long getSnapshotId() { return snapshotId; }
    public void setSnapshotId(Long snapshotId) { this.snapshotId = snapshotId; }
    public JobStatus getStatus() { return status; }
    public void setStatus(JobStatus status) { this.status = status; }
    public JobType getJobType() { return jobType; }
    public void setJobType(JobType jobType) { this.jobType = jobType; }
    public int getPriority() { return priority; }
    public void setPriority(int priority) { this.priority = priority; }
    public int getAttempt() { return attempt; }
    public void setAttempt(int attempt) { this.attempt = attempt; }
    public Instant getLeaseExpiresAt() { return leaseExpiresAt; }
    public void setLeaseExpiresAt(Instant leaseExpiresAt) { this.leaseExpiresAt = leaseExpiresAt; }
    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
    public Instant getStartedAt() { return startedAt; }
    public void setStartedAt(Instant startedAt) { this.startedAt = startedAt; }
    public Instant getCompletedAt() { return completedAt; }
    public void setCompletedAt(Instant completedAt) { this.completedAt = completedAt; }
    public String getError() { return error; }
    public void setError(String error) { this.error = error; }
    public String getConfigJson() { return configJson; }
    public void setConfigJson(String configJson) { this.configJson = configJson; }
}
