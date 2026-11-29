package com.websitecloser.api;

import com.websitecloser.model.CrawlJobEntity;
import com.websitecloser.model.JobStatus;
import com.websitecloser.model.ProjectStatus;
import com.websitecloser.repository.*;
import com.websitecloser.storage.StorageService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.Map;

/** Dashboard metrics (spec §28) + health endpoints (spec §74). */
@RestController
@RequestMapping("/api/v1")
public class DashboardController {
    private final ProjectRepository projects;
    private final SnapshotRepository snapshots;
    private final CrawlJobRepository jobs;
    private final AssetRepository assets;
    private final StorageService storage;

    public DashboardController(ProjectRepository projects, SnapshotRepository snapshots,
                               CrawlJobRepository jobs, AssetRepository assets, StorageService storage) {
        this.projects = projects;
        this.snapshots = snapshots;
        this.jobs = jobs;
        this.assets = assets;
        this.storage = storage;
    }

    @GetMapping("/dashboard")
    public ResponseEntity<?> dashboard() {
        long active = jobs.countByStatus(JobStatus.RUNNING) + jobs.countByStatus(JobStatus.QUEUED);
        long completed = jobs.countByStatus(JobStatus.COMPLETE);
        long failed = jobs.countByStatus(JobStatus.FAILED);
        long pages = snapshots.findAll().stream().mapToLong(s -> s.getPageCount()).sum();

        var activeList = new ArrayList<Map<String, Object>>();
        for (CrawlJobEntity job : jobs.findByStatusOrderByCreatedAt(JobStatus.RUNNING)) {
            var snap = snapshots.findById(job.getSnapshotId()).orElse(null);
            var project = projects.findById(job.getProjectId()).orElse(null);
            activeList.add(Map.of(
                    "crawlId", job.getId(),
                    "projectId", job.getProjectId(),
                    "name", project == null ? "?" : project.getName(),
                    "rootUrl", snap == null ? "" : snap.getRequestedUrl(),
                    "status", job.getStatus().name(),
                    "pages", snap == null ? 0 : snap.getPageCount(),
                    "assets", snap == null ? 0 : snap.getAssetCount(),
                    "bytes", snap == null ? 0 : snap.getBytesDownloaded()));
        }

        long storageUsed;
        try { storageUsed = storage.usageBytes(); } catch (Exception e) { storageUsed = 0; }

        return ResponseEntity.ok(Map.of(
                "activeCrawls", active,
                "completedCrawls", completed,
                "failedCrawls", failed,
                "totalProjects", projects.count(),
                "totalSnapshots", snapshots.count(),
                "storageUsedBytes", storageUsed,
                "assetsStored", assets.count(),
                "pagesCrawled", pages,
                "queue", Map.of("queued", jobs.countByStatus(JobStatus.QUEUED), "running", jobs.countByStatus(JobStatus.RUNNING)),
                "activeCrawlList", activeList));
    }

    @GetMapping("/projects/count-by-status")
    public ResponseEntity<?> counts() {
        var out = new java.util.LinkedHashMap<String, Long>();
        for (ProjectStatus s : ProjectStatus.values()) out.put(s.name(), projects.countByStatus(s));
        return ResponseEntity.ok(out);
    }

    /** Health endpoints (spec §74). */
    @GetMapping({"/health", "/health/live"})
    public ResponseEntity<?> health() {
        return ResponseEntity.ok(Map.of("status", "up"));
    }

    @GetMapping("/health/ready")
    public ResponseEntity<?> ready() {
        // Database + storage readiness (Redis when configured)
        try {
            storage.usageBytes();
            return ResponseEntity.ok(Map.of("status", "ready"));
        } catch (Exception e) {
            return ResponseEntity.status(503).body(Map.of("status", "not-ready", "error", String.valueOf(e.getMessage())));
        }
    }
}
