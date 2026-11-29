package com.websitecloser.model;

import jakarta.persistence.*;
import java.time.Instant;

/** assets table (spec §24-25, §51): deduplicated by SHA-256(content). */
@Entity
@Table(name = "assets", indexes = @Index(name = "idx_assets_hash", columnList = "hash"))
public class AssetEntity {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, length = 64) private String hash;   // sha256 hex
    @Column(name = "content_type") private String contentType;
    @Column(name = "asset_type") @Enumerated(EnumType.STRING) private AssetType assetType;
    private long size;
    @Column(name = "storage_path", nullable = false) private String storagePath;
    @Column(name = "ref_count") private int refCount = 1;
    @Column(name = "created_at") private Instant createdAt = Instant.now();

    public enum AssetType { HTML, CSS, JAVASCRIPT, IMAGE, SVG, FONT, VIDEO, AUDIO, JSON, XML, WASM, DOCUMENT, OTHER }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getHash() { return hash; }
    public void setHash(String hash) { this.hash = hash; }
    public String getContentType() { return contentType; }
    public void setContentType(String contentType) { this.contentType = contentType; }
    public AssetType getAssetType() { return assetType; }
    public void setAssetType(AssetType assetType) { this.assetType = assetType; }
    public long getSize() { return size; }
    public void setSize(long size) { this.size = size; }
    public String getStoragePath() { return storagePath; }
    public void setStoragePath(String storagePath) { this.storagePath = storagePath; }
    public int getRefCount() { return refCount; }
    public void setRefCount(int refCount) { this.refCount = refCount; }
    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
}
