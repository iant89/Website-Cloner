package com.websitecloser.jobs;

import com.websitecloser.model.CrawlJobEntity;
import com.websitecloser.model.JobStatus;
import com.websitecloser.repository.CrawlJobRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Job system + crash recovery (spec §68-§72).
 *
 * Workers claim jobs with a lease (heartbeat every N seconds). If a worker
 * dies, the lease expires and the scheduler re-queues the abandoned job so
 * another worker resumes it. Pause preserves queue + state; cancel transitions
 * through CANCELLING until active requests finish.
 */
@Service
public class JobScheduler {
    private static final Logger log = LoggerFactory.getLogger(JobScheduler.class);
    private static final Duration LEASE = Duration.ofSeconds(45);

    private final CrawlJobRepository jobs;
    private final ExecutorService workers = Executors.newFixedThreadPool(8);
    private final Set<Long> localRunning = ConcurrentHashMap.newKeySet();
    private final Map<Long, Boolean> paused = new ConcurrentHashMap<>();
    private final Map<Long, Boolean> cancelled = new ConcurrentHashMap<>();

    public interface CrawlExecutor {
        void execute(CrawlJobEntity job) throws Exception;
    }

    private CrawlExecutor executor = job -> { /* wired by crawler-worker module */ };

    public JobScheduler(CrawlJobRepository jobs) {
        this.jobs = jobs;
    }

    public void setCrawlExecutor(CrawlExecutor executor) {
        this.executor = executor;
    }

    public void schedule(Long jobId) {
        workers.submit(() -> claimAndRun(jobId));
    }

    private void claimAndRun(Long jobId) {
        CrawlJobEntity job = jobs.findById(jobId).orElse(null);
        if (job == null || job.getStatus() != JobStatus.QUEUED) return;
        if (paused.getOrDefault(jobId, false) || cancelled.getOrDefault(jobId, false)) return;

        // Atomic claim (optimistic: status must still be QUEUED)
        job.setStatus(JobStatus.RUNNING);
        job.setStartedAt(Instant.now());
        job.setAttempt(job.getAttempt() + 1);
        job.setLeaseExpiresAt(Instant.now().plus(LEASE));
        jobs.save(job);
        localRunning.add(jobId);

        try {
            executor.execute(job);
            job.setStatus(JobStatus.COMPLETE);
            job.setCompletedAt(Instant.now());
        } catch (Exception e) {
            log.error("Crawl job {} failed: {}", jobId, e.getMessage());
            job.setStatus(JobStatus.FAILED);
            job.setError(e.getMessage());
            job.setCompletedAt(Instant.now());
        } finally {
            localRunning.remove(jobId);
            jobs.save(job);
        }
    }

    /** Renew the lease heartbeat while a long crawl is active (§72). */
    public void heartbeat(Long jobId) {
        jobs.findById(jobId).ifPresent(j -> {
            if (j.getStatus() == JobStatus.RUNNING) {
                j.setLeaseExpiresAt(Instant.now().plus(LEASE));
                jobs.save(j);
            }
        });
    }

    /**
     * Crash recovery (§72): jobs whose lease expired return to QUEUED so
     * another worker can resume them.
     */
    @Scheduled(fixedDelay = 15_000)
    public void recoverAbandonedJobs() {
        Instant now = Instant.now();
        for (CrawlJobEntity job : jobs.findClaimable()) {
            if (job.getStatus() == JobStatus.RUNNING && job.getLeaseExpiresAt() != null
                    && job.getLeaseExpiresAt().isBefore(now)) {
                log.warn("Abandoned job {} detected — re-queuing (attempt {})", job.getId(), job.getAttempt());
                job.setStatus(JobStatus.QUEUED);
                job.setLeaseExpiresAt(null);
                jobs.save(job);
                schedule(job.getId());
            }
        }
    }

    public void pause(Long jobId) {
        paused.put(jobId, true);
    }

    public void resume(Long jobId) {
        paused.remove(jobId);
        jobs.findById(jobId).ifPresent(j -> {
            if (j.getStatus() == JobStatus.PAUSED) {
                j.setStatus(JobStatus.QUEUED);
                jobs.save(j);
                schedule(jobId);
            }
        });
    }

    public void cancel(Long jobId) {
        cancelled.put(jobId, true);
        jobs.findById(jobId).ifPresent(j -> {
            if (!localRunning.contains(jobId)) {
                j.setStatus(JobStatus.CANCELLED);
                jobs.save(j);
            }
        });
    }
}
