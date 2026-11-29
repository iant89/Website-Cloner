package com.websitecloser.api;

import com.websitecloser.jobs.JobScheduler;
import com.websitecloser.model.*;
import com.websitecloser.repository.CrawlJobRepository;
import com.websitecloser.repository.ProjectRepository;
import com.websitecloser.repository.SnapshotRepository;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.Map;

/** REST API (spec §49): crawl lifecycle — start, cancel, pause, resume. */
@RestController
@RequestMapping("/api/v1")
public class CrawlController {
    private final ProjectRepository projects;
    private final SnapshotRepository snapshots;
    private final CrawlJobRepository jobs;
    private final JobScheduler scheduler;

    public CrawlController(ProjectRepository projects, SnapshotRepository snapshots,
                           CrawlJobRepository jobs, JobScheduler scheduler) {
        this.projects = projects;
        this.snapshots = snapshots;
        this.jobs = jobs;
        this.scheduler = scheduler;
    }

    @PostMapping("/projects/{id}/crawls")
    public ResponseEntity<?> start(@PathVariable Long id, @RequestBody(required = false) Map<String, Object> body) {
        ProjectEntity project = projects.findById(id).orElse(null);
        if (project == null) return ResponseEntity.status(404).body(Map.of("error", "Project not found"));

        SnapshotEntity snapshot = new SnapshotEntity();
        snapshot.setProjectId(id);
        snapshot.setStatus(JobStatus.QUEUED);
        snapshot.setRequestedUrl(project.getRootUrl());
        snapshot = snapshots.save(snapshot);

        CrawlJobEntity job = new CrawlJobEntity();
        job.setProjectId(id);
        job.setSnapshotId(snapshot.getId());
        job.setJobType(CrawlJobEntity.JobType.CRAWL_PAGE);
        job.setStatus(JobStatus.QUEUED);
        job.setConfigJson(body == null ? null : body.toString());
        job = jobs.save(job);

        project.setStatus(ProjectStatus.QUEUED);
        projects.save(project);
        scheduler.schedule(job.getId());

        return ResponseEntity.ok(Map.of("crawl", job, "snapshot", snapshot));
    }

    @GetMapping("/crawls/{id}")
    public ResponseEntity<?> get(@PathVariable Long id) {
        return jobs.findById(id).<ResponseEntity<?>>map(job -> {
            SnapshotEntity snap = snapshots.findById(job.getSnapshotId()).orElse(null);
            return ResponseEntity.ok(Map.of("crawl", job, "snapshot", snap == null ? Map.of() : snap));
        }).orElse(ResponseEntity.status(404).body(Map.of("error", "Crawl not found")));
    }

    @PostMapping("/crawls/{id}/cancel")
    public ResponseEntity<?> cancel(@PathVariable Long id) {
        return jobs.findById(id).<ResponseEntity<?>>map(job -> {
            // §70: stop scheduling, finish active requests, persist state
            job.setStatus(JobStatus.CANCELLING);
            jobs.save(job);
            snapshots.findById(job.getSnapshotId()).ifPresent(s -> { s.setStatus(JobStatus.CANCELLED); snapshots.save(s); });
            scheduler.cancel(id);
            return ResponseEntity.ok(Map.of("ok", true));
        }).orElse(ResponseEntity.status(404).body(Map.of("error", "Crawl not found")));
    }

    @PostMapping("/crawls/{id}/pause")
    public ResponseEntity<?> pause(@PathVariable Long id) {
        return jobs.findById(id).<ResponseEntity<?>>map(job -> {
            // §71: stop new requests, preserve queue/state/browser session/cookies
            job.setStatus(JobStatus.PAUSED);
            jobs.save(job);
            scheduler.pause(id);
            return ResponseEntity.ok(Map.of("ok", true));
        }).orElse(ResponseEntity.status(404).body(Map.of("error", "Crawl not found")));
    }

    @PostMapping("/crawls/{id}/resume")
    public ResponseEntity<?> resume(@PathVariable Long id) {
        return jobs.findById(id).<ResponseEntity<?>>map(job -> {
            job.setStatus(JobStatus.QUEUED);
            job.setStartedAt(Instant.now());
            jobs.save(job);
            scheduler.schedule(id);
            return ResponseEntity.ok(Map.of("ok", true));
        }).orElse(ResponseEntity.status(404).body(Map.of("error", "Crawl not found")));
    }
}
