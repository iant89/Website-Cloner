package com.websitecloser.model;

import jakarta.persistence.*;
import java.time.Instant;

/** snapshots table (spec §6, §51). */
@Entity
@Table(name = "snapshots")
public class SnapshotEntity {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "project_id", nullable = false) private Long projectId;
    @Enumerated(EnumType.STRING) @Column(nullable = false)
    private JobStatus status = JobStatus.QUEUED;
    @Column(name = "started_at") private Instant startedAt;
    @Column(name = "completed_at") private Instant completedAt;
    @Column(name = "requested_url", nullable = false) private String requestedUrl;
    @Column(name = "page_count") private int pageCount;
    @Column(name = "asset_count") private int assetCount;
    @Column(name = "html_count") private int htmlCount;
    @Column(name = "css_count") private int cssCount;
    @Column(name = "js_count") private int jsCount;
    @Column(name = "image_count") private int imageCount;
    @Column(name = "font_count") private int fontCount;
    @Column(name = "svg_count") private int svgCount;
    @Column(name = "media_count") private int mediaCount;
    @Column(name = "bytes_downloaded") private long bytesDownloaded;
    @Column(name = "bytes_processed") private long bytesProcessed;
    @Column(name = "failed_requests") private int failedRequests;
    @Column(name = "blocked_requests") private int blockedRequests;
    @Column(name = "skipped_requests") private int skippedRequests;
    @Column(name = "artifact_path") private String artifactPath;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getProjectId() { return projectId; }
    public void setProjectId(Long projectId) { this.projectId = projectId; }
    public JobStatus getStatus() { return status; }
    public void setStatus(JobStatus status) { this.status = status; }
    public Instant getStartedAt() { return startedAt; }
    public void setStartedAt(Instant startedAt) { this.startedAt = startedAt; }
    public Instant getCompletedAt() { return completedAt; }
    public void setCompletedAt(Instant completedAt) { this.completedAt = completedAt; }
    public String getRequestedUrl() { return requestedUrl; }
    public void setRequestedUrl(String requestedUrl) { this.requestedUrl = requestedUrl; }
    public int getPageCount() { return pageCount; }
    public void setPageCount(int pageCount) { this.pageCount = pageCount; }
    public int getAssetCount() { return assetCount; }
    public void setAssetCount(int assetCount) { this.assetCount = assetCount; }
    public int getHtmlCount() { return htmlCount; }
    public void setHtmlCount(int htmlCount) { this.htmlCount = htmlCount; }
    public int getCssCount() { return cssCount; }
    public void setCssCount(int cssCount) { this.cssCount = cssCount; }
    public int getJsCount() { return jsCount; }
    public void setJsCount(int jsCount) { this.jsCount = jsCount; }
    public int getImageCount() { return imageCount; }
    public void setImageCount(int imageCount) { this.imageCount = imageCount; }
    public int getFontCount() { return fontCount; }
    public void setFontCount(int fontCount) { this.fontCount = fontCount; }
    public int getSvgCount() { return svgCount; }
    public void setSvgCount(int svgCount) { this.svgCount = svgCount; }
    public int getMediaCount() { return mediaCount; }
    public void setMediaCount(int mediaCount) { this.mediaCount = mediaCount; }
    public long getBytesDownloaded() { return bytesDownloaded; }
    public void setBytesDownloaded(long bytesDownloaded) { this.bytesDownloaded = bytesDownloaded; }
    public long getBytesProcessed() { return bytesProcessed; }
    public void setBytesProcessed(long bytesProcessed) { this.bytesProcessed = bytesProcessed; }
    public int getFailedRequests() { return failedRequests; }
    public void setFailedRequests(int failedRequests) { this.failedRequests = failedRequests; }
    public int getBlockedRequests() { return blockedRequests; }
    public void setBlockedRequests(int blockedRequests) { this.blockedRequests = blockedRequests; }
    public int getSkippedRequests() { return skippedRequests; }
    public void setSkippedRequests(int skippedRequests) { this.skippedRequests = skippedRequests; }
    public String getArtifactPath() { return artifactPath; }
    public void setArtifactPath(String artifactPath) { this.artifactPath = artifactPath; }
}
