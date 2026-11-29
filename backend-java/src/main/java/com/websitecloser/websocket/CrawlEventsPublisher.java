package com.websitecloser.websocket;

import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.Map;

/**
 * WebSocket API (spec §50): channels crawl.progress, crawl.logs, crawl.status,
 * crawl.errors, browser.status. Event propagation target <250 ms (§81).
 */
@Service
public class CrawlEventsPublisher {
    private final SimpMessagingTemplate template;

    public CrawlEventsPublisher(SimpMessagingTemplate template) {
        this.template = template;
    }

    public void crawlProgress(long crawlId, long snapshotId, long pages, long assets, long bytes,
                              int progress, String status, int queuePending, int queueActive, int queueComplete) {
        template.convertAndSend("/topic/crawl.progress", Map.of(
                "type", "crawl.progress",
                "crawlId", crawlId, "snapshotId", snapshotId,
                "pages", pages, "assets", assets, "bytes", bytes,
                "progress", progress, "status", status,
                "queue", Map.of("pending", queuePending, "active", queueActive, "complete", queueComplete),
                "timestamp", Instant.now().toString()));
    }

    public void crawlLog(long crawlId, String level, String message) {
        template.convertAndSend("/topic/crawl.logs", Map.of(
                "type", "crawl.logs",
                "crawlId", crawlId, "level", level, "message", message,
                "timestamp", Instant.now().toString()));
    }

    public void crawlStatus(long crawlId, String status) {
        template.convertAndSend("/topic/crawl.status", Map.of(
                "type", "crawl.status", "crawlId", crawlId, "status", status,
                "timestamp", Instant.now().toString()));
    }

    public void crawlError(long crawlId, String url, String category, String message) {
        template.convertAndSend("/topic/crawl.errors", Map.of(
                "type", "crawl.errors", "crawlId", crawlId, "url", url,
                "category", category, "message", message,
                "timestamp", Instant.now().toString()));
    }

    public void browserStatus(boolean available, int sessions) {
        template.convertAndSend("/topic/browser.status", Map.of(
                "type", "browser.status", "available", available, "sessions", sessions,
                "timestamp", Instant.now().toString()));
    }
}
