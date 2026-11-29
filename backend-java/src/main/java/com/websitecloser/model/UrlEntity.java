package com.websitecloser.model;

import jakarta.persistence.*;

/** urls table (spec §51): one row per discovered/crawled URL in a snapshot. */
@Entity
@Table(name = "urls")
public class UrlEntity {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "snapshot_id", nullable = false) private Long snapshotId;
    @Column(nullable = false, columnDefinition = "text") private String url;
    @Column(name = "normalized_url", nullable = false, columnDefinition = "text") private String normalizedUrl;
    private int depth;
    @Enumerated(EnumType.STRING) private UrlStatus status = UrlStatus.DISCOVERED;
    @Column(name = "content_type") private String contentType;
    @Column(name = "http_status") private Integer httpStatus;
    @Column(name = "asset_id") private Long assetId;
    @Column(name = "local_path") private String localPath;
    private String error;

    public enum UrlStatus { DISCOVERED, NORMALIZED, QUEUED, DOWNLOADING, PROCESSING, STORED, FAILED, SKIPPED, BLOCKED }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getSnapshotId() { return snapshotId; }
    public void setSnapshotId(Long snapshotId) { this.snapshotId = snapshotId; }
    public String getUrl() { return url; }
    public void setUrl(String url) { this.url = url; }
    public String getNormalizedUrl() { return normalizedUrl; }
    public void setNormalizedUrl(String normalizedUrl) { this.normalizedUrl = normalizedUrl; }
    public int getDepth() { return depth; }
    public void setDepth(int depth) { this.depth = depth; }
    public UrlStatus getStatus() { return status; }
    public void setStatus(UrlStatus status) { this.status = status; }
    public String getContentType() { return contentType; }
    public void setContentType(String contentType) { this.contentType = contentType; }
    public Integer getHttpStatus() { return httpStatus; }
    public void setHttpStatus(Integer httpStatus) { this.httpStatus = httpStatus; }
    public Long getAssetId() { return assetId; }
    public void setAssetId(Long assetId) { this.assetId = assetId; }
    public String getLocalPath() { return localPath; }
    public void setLocalPath(String localPath) { this.localPath = localPath; }
    public String getError() { return error; }
    public void setError(String error) { this.error = error; }
}
