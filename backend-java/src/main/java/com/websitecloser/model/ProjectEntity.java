package com.websitecloser.model;

import jakarta.persistence.*;
import java.time.Instant;

/** projects table (spec §5, §51). */
@Entity
@Table(name = "projects")
public class ProjectEntity {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "owner_id") private Long ownerId;
    @Column(nullable = false) private String name;
    private String description;
    @Column(name = "root_url", nullable = false) private String rootUrl;
    @Enumerated(EnumType.STRING) @Column(nullable = false)
    private ProjectStatus status = ProjectStatus.CREATED;
    @Column(name = "configuration_id") private Long configurationId;
    @Column(name = "active_snapshot_id") private Long activeSnapshotId;
    @Column(name = "created_at", nullable = false) private Instant createdAt = Instant.now();
    @Column(name = "updated_at", nullable = false) private Instant updatedAt = Instant.now();

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getOwnerId() { return ownerId; }
    public void setOwnerId(Long ownerId) { this.ownerId = ownerId; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public String getRootUrl() { return rootUrl; }
    public void setRootUrl(String rootUrl) { this.rootUrl = rootUrl; }
    public ProjectStatus getStatus() { return status; }
    public void setStatus(ProjectStatus status) { this.status = status; }
    public Long getConfigurationId() { return configurationId; }
    public void setConfigurationId(Long configurationId) { this.configurationId = configurationId; }
    public Long getActiveSnapshotId() { return activeSnapshotId; }
    public void setActiveSnapshotId(Long activeSnapshotId) { this.activeSnapshotId = activeSnapshotId; }
    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
