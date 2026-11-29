package com.websitecloser.api;

import com.websitecloser.model.ProjectEntity;
import com.websitecloser.model.ProjectStatus;
import com.websitecloser.model.Role;
import com.websitecloser.repository.ProjectRepository;
import com.websitecloser.repository.SnapshotRepository;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/** REST API (spec §49): projects CRUD + snapshots listing. */
@RestController
@RequestMapping("/api/v1/projects")
public class ProjectController {
    private final ProjectRepository projects;
    private final SnapshotRepository snapshots;

    public ProjectController(ProjectRepository projects, SnapshotRepository snapshots) {
        this.projects = projects;
        this.snapshots = snapshots;
    }

    public record ProjectRequest(String name, String description, String rootUrl) {}

    @GetMapping
    public ResponseEntity<?> list(@RequestParam(defaultValue = "1") int page,
                                  @RequestParam(defaultValue = "20") int pageSize,
                                  @RequestParam(required = false) String q) {
        List<ProjectEntity> all = projects.findAll();
        if (q != null && !q.isBlank()) {
            String lower = q.toLowerCase();
            all = all.stream().filter(p ->
                    p.getName().toLowerCase().contains(lower) || p.getRootUrl().toLowerCase().contains(lower)
                    || (p.getDescription() != null && p.getDescription().toLowerCase().contains(lower))).toList();
        }
        int total = all.size();
        int from = Math.max(0, (page - 1) * pageSize);
        List<ProjectEntity> slice = all.subList(Math.min(from, total), Math.min(from + pageSize, total));
        return ResponseEntity.ok(Map.of(
                "items", slice, "page", page, "pageSize", pageSize, "total", total,
                "totalPages", Math.max(1, (total + pageSize - 1) / pageSize)));
    }

    @PostMapping
    public ResponseEntity<?> create(@RequestBody ProjectRequest req) {
        if (req.name() == null || req.name().isBlank() || req.rootUrl() == null || req.rootUrl().isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "name and rootUrl are required"));
        }
        ProjectEntity p = new ProjectEntity();
        p.setName(req.name().trim());
        p.setDescription(req.description() == null ? "" : req.description());
        p.setRootUrl(req.rootUrl().trim());
        p.setStatus(ProjectStatus.CREATED);
        return ResponseEntity.ok(projects.save(p));
    }

    @GetMapping("/{id}")
    public ResponseEntity<?> get(@PathVariable Long id) {
        return projects.findById(id)
                .<ResponseEntity<?>>map(ResponseEntity::ok)
                .orElse(ResponseEntity.status(404).body(Map.of("error", "Project not found")));
    }

    @PatchMapping("/{id}")
    public ResponseEntity<?> update(@PathVariable Long id, @RequestBody ProjectRequest req) {
        return projects.findById(id).<ResponseEntity<?>>map(p -> {
            if (req.name() != null && !req.name().isBlank()) p.setName(req.name().trim());
            if (req.description() != null) p.setDescription(req.description());
            if (req.rootUrl() != null && !req.rootUrl().isBlank()) p.setRootUrl(req.rootUrl().trim());
            p.setUpdatedAt(java.time.Instant.now());
            return ResponseEntity.ok(projects.save(p));
        }).orElse(ResponseEntity.status(404).body(Map.of("error", "Project not found")));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<?> delete(@PathVariable Long id) {
        if (!projects.existsById(id)) return ResponseEntity.status(404).body(Map.of("error", "Project not found"));
        projects.deleteById(id);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @GetMapping("/{id}/snapshots")
    public ResponseEntity<?> projectSnapshots(@PathVariable Long id) {
        var list = snapshots.findByProjectIdOrderByStartedAtDesc(id);
        return ResponseEntity.ok(Map.of("items", list, "total", list.size()));
    }
}
