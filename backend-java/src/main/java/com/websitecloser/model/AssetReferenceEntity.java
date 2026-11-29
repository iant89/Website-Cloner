package com.websitecloser.model;

import jakarta.persistence.*;

/** asset_references table (spec §51, §52): dependency-graph edges. */
@Entity
@Table(name = "asset_references", indexes = {
        @Index(name = "idx_ref_source", columnList = "source_url_id"),
        @Index(name = "idx_ref_asset", columnList = "asset_id")
})
public class AssetReferenceEntity {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "source_url_id", nullable = false) private Long sourceUrlId;
    @Column(name = "asset_id") private Long assetId;
    @Column(name = "target_url_id") private Long targetUrlId;
    @Column(name = "original_reference", columnDefinition = "text") private String originalReference;
    @Column(name = "rewritten_reference", columnDefinition = "text") private String rewrittenReference;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getSourceUrlId() { return sourceUrlId; }
    public void setSourceUrlId(Long sourceUrlId) { this.sourceUrlId = sourceUrlId; }
    public Long getAssetId() { return assetId; }
    public void setAssetId(Long assetId) { this.assetId = assetId; }
    public Long getTargetUrlId() { return targetUrlId; }
    public void setTargetUrlId(Long targetUrlId) { this.targetUrlId = targetUrlId; }
    public String getOriginalReference() { return originalReference; }
    public void setOriginalReference(String originalReference) { this.originalReference = originalReference; }
    public String getRewrittenReference() { return rewrittenReference; }
    public void setRewrittenReference(String rewrittenReference) { this.rewrittenReference = rewrittenReference; }
}
