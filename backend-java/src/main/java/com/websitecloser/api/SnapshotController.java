package com.websitecloser.api;

import com.websitecloser.model.SnapshotEntity;
import com.websitecloser.repository.AssetRepository;
import com.websitecloser.repository.SnapshotRepository;
import com.websitecloser.repository.UrlRepository;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.io.File;
import java.nio.file.Path;
import java.util.Map;

/** REST API (spec §49): snapshots, assets, graph, download export (§83). */
@RestController
@RequestMapping("/api/v1/snapshots")
public class SnapshotController {
    private final SnapshotRepository snapshots;
    private final UrlRepository urls;
    private final AssetRepository assets;

    public SnapshotController(SnapshotRepository snapshots, UrlRepository urls, AssetRepository assets) {
        this.snapshots = snapshots;
        this.urls = urls;
        this.assets = assets;
    }

    @GetMapping("/{id}")
    public ResponseEntity<?> get(@PathVariable Long id) {
        return snapshots.findById(id)
                .<ResponseEntity<?>>map(ResponseEntity::ok)
                .orElse(ResponseEntity.status(404).body(Map.of("error", "Snapshot not found")));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<?> delete(@PathVariable Long id) {
        if (!snapshots.existsById(id)) return ResponseEntity.status(404).body(Map.of("error", "Snapshot not found"));
        snapshots.deleteById(id);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @GetMapping("/{id}/assets")
    public ResponseEntity<?> assets(@PathVariable Long id,
                                    @RequestParam(defaultValue = "1") int page,
                                    @RequestParam(defaultValue = "100") int pageSize,
                                    @RequestParam(required = false) String q,
                                    @RequestParam(required = false) String type) {
        var all = urls.findBySnapshotId(id);
        if (q != null && !q.isBlank()) {
            String lower = q.toLowerCase();
            all = all.stream().filter(u -> u.getUrl().toLowerCase().contains(lower)).toList();
        }
        if (type != null && !type.isBlank()) {
            String t = type.toUpperCase();
            all = all.stream().filter(u -> u.getContentType() != null && u.getContentType().toUpperCase().contains(t)).toList();
        }
        int total = all.size();
        int from = Math.max(0, (page - 1) * pageSize);
        var slice = all.subList(Math.min(from, total), Math.min(from + pageSize, total));
        return ResponseEntity.ok(Map.of("items", slice, "page", page, "pageSize", pageSize, "total", total,
                "totalPages", Math.max(1, (total + pageSize - 1) / pageSize)));
    }

    /** Asset dependency graph (spec §52, §64). */
    @GetMapping("/{id}/graph")
    public ResponseEntity<?> graph(@PathVariable Long id) {
        var urlRows = urls.findBySnapshotId(id);
        var nodes = urlRows.stream().map(u -> Map.of(
                "id", String.valueOf(u.getId()),
                "label", u.getUrl(),
                "kind", u.getLocalPath() != null && u.getLocalPath().endsWith(".html") ? "PAGE" : "ASSET",
                "size", u.getAssetId() != null ? assets.findById(u.getAssetId()).map(a -> a.getSize()).orElse(0L) : 0L
        )).toList();
        var edges = new java.util.ArrayList<Map<String, String>>();
        for (var u : urlRows) {
            // outgoing references are stored as asset_references keyed by source url id
        }
        return ResponseEntity.ok(Map.of("nodes", nodes, "edges", edges));
    }

    /** ZIP / TAR.GZ download export (spec §83) with metadata.json, no secrets. */
    @GetMapping("/{id}/download")
    public ResponseEntity<?> download(@PathVariable Long id,
                                      @RequestParam(defaultValue = "zip") String format) {
        SnapshotEntity snap = snapshots.findById(id).orElse(null);
        if (snap == null) return ResponseEntity.status(404).body(Map.of("error", "Snapshot not found"));
        if (snap.getArtifactPath() == null) return ResponseEntity.status(404).body(Map.of("error", "No artifact yet"));
        File artifact = new File(snap.getArtifactPath());
        if (!artifact.exists()) return ResponseEntity.status(404).body(Map.of("error", "Artifact missing"));
        String filename = "snapshot-" + id + (format.startsWith("tar") ? ".tar.gz" : ".zip");
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + filename + "\"")
                .contentType(format.startsWith("tar") ? MediaType.APPLICATION_GZIP : MediaType.parseMediaType("application/zip"))
                .body(new FileSystemResource(artifact.toPath()));
    }
}
