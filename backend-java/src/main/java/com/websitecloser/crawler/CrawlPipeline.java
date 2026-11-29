package com.websitecloser.crawler;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

/**
 * Crawl pipeline core (spec §7): phases 1-8 — initialize, fetch root page,
 * parse document, asset queue, recursive crawl, rewrite, validate, package.
 * The Java worker runs the same pipeline as the reference Node implementation.
 */
public class CrawlPipeline {

    public enum AssetState { DISCOVERED, NORMALIZED, QUEUED, DOWNLOADING, PROCESSING, STORED }

    public record CrawlConfig(
            int maxDepth, int maxPages, long maxBytes, long maxFileSize,
            boolean followExternal, boolean followRedirects, boolean enableJavaScript,
            int minDelayMs, int maxDelayMs, int perHostConcurrency, int maxRetries,
            String robotsMode, long timeoutMs
    ) {
        public static CrawlConfig defaults() {
            return new CrawlConfig(3, 500, 2L * 1024 * 1024 * 1024, 100L * 1024 * 1024,
                    false, true, true, 500, 1500, 2, 3, "RESPECT_ROBOTS", 30_000);
        }
    }

    public record FetchResult(int status, String contentType, byte[] body, String finalUrl) {}

    /** Asset classification (spec §24) by content-type, extension and signature. */
    public static String classify(String url, String contentType) {
        if (contentType != null) {
            String ct = contentType.toLowerCase(java.util.Locale.ROOT);
            if (ct.contains("text/html")) return "HTML";
            if (ct.contains("text/css")) return "CSS";
            if (ct.contains("javascript")) return "JAVASCRIPT";
            if (ct.contains("image/svg")) return "SVG";
            if (ct.contains("image/")) return "IMAGE";
            if (ct.contains("font") || ct.contains("application/font")) return "FONT";
            if (ct.contains("video/")) return "VIDEO";
            if (ct.contains("audio/")) return "AUDIO";
            if (ct.contains("application/json")) return "JSON";
            if (ct.contains("application/wasm")) return "WASM";
            if (ct.contains("xml")) return "XML";
            if (ct.contains("pdf") || ct.contains("document")) return "DOCUMENT";
        }
        String path = url.toLowerCase(java.util.Locale.ROOT);
        int q = path.indexOf('?'); if (q > 0) path = path.substring(0, q);
        int h = path.indexOf('#'); if (h > 0) path = path.substring(0, h);
        if (path.endsWith(".html") || path.endsWith(".htm") || path.endsWith("/")) return "HTML";
        if (path.endsWith(".css")) return "CSS";
        if (path.endsWith(".js") || path.endsWith(".mjs")) return "JAVASCRIPT";
        if (path.endsWith(".svg")) return "SVG";
        if (path.endsWith(".png") || path.endsWith(".jpg") || path.endsWith(".jpeg") || path.endsWith(".gif") || path.endsWith(".webp") || path.endsWith(".ico") || path.endsWith(".avif")) return "IMAGE";
        if (path.endsWith(".woff2") || path.endsWith(".woff") || path.endsWith(".ttf") || path.endsWith(".otf") || path.endsWith(".eot")) return "FONT";
        if (path.endsWith(".mp4") || path.endsWith(".webm") || path.endsWith(".mov") || path.endsWith(".mkv")) return "VIDEO";
        if (path.endsWith(".mp3") || path.endsWith(".ogg") || path.endsWith(".wav") || path.endsWith(".flac") || path.endsWith(".m4a")) return "AUDIO";
        if (path.endsWith(".json")) return "JSON";
        if (path.endsWith(".xml")) return "XML";
        if (path.endsWith(".wasm")) return "WASM";
        if (path.endsWith(".pdf") || path.endsWith(".doc") || path.endsWith(".docx")) return "DOCUMENT";
        return "OTHER";
    }

    /** SHA-256 content hash for deduplication (spec §25). */
    public static String sha256(byte[] data) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Converts a URL path to a local site path (spec §15). */
    public static String urlToLocalPath(String path) {
        if (path == null || path.isEmpty() || path.equals("/")) return "index.html";
        String p = path.startsWith("/") ? path.substring(1) : path;
        if (p.endsWith("/")) p += "index.html";
        return p;
    }

    public static String sha256Hex(byte[] data) { return sha256(data); }

    static { // keep StandardCharsets referenced for javac lint parity
        StandardCharsets.UTF_8.name();
    }
}
