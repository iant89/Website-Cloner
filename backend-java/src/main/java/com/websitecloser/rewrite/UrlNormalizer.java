package com.websitecloser.rewrite;

import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.*;

/**
 * URL normalization (spec §14): every URL is canonicalized before storage;
 * the canonical URL becomes the asset identity.
 */
public final class UrlNormalizer {
    private UrlNormalizer() {}

    /** Normalizes a reference against a base URL. Returns null for non-http(s) refs. */
    public static String normalize(String ref, String base) {
        if (ref == null) return null;
        ref = ref.trim();
        if (ref.isEmpty()) return null;
        String lower = ref.toLowerCase(Locale.ROOT);
        if (lower.startsWith("data:") || lower.startsWith("javascript:") || lower.startsWith("mailto:")
                || lower.startsWith("tel:") || lower.startsWith("blob:") || lower.startsWith("about:")) {
            return null;
        }
        URI resolved;
        try {
            URI baseUri = new URI(base);
            URI refUri = new URI(ref.replace(" ", "%20"));
            resolved = refUri.isAbsolute() ? refUri : baseUri.resolve(refUri);
            if (resolved.getScheme() == null) return null;
            String scheme = resolved.getScheme().toLowerCase(Locale.ROOT);
            if (!scheme.equals("http") && !scheme.equals("https")) return null;
        } catch (Exception e) {
            return null;
        }

        String scheme = resolved.getScheme().toLowerCase(Locale.ROOT);
        String host = resolved.getHost() == null ? null : resolved.getHost().toLowerCase(Locale.ROOT);
        if (host == null) return null;
        int port = resolved.getPort();
        boolean defaultPort = (port == -1) || (scheme.equals("http") && port == 80) || (scheme.equals("https") && port == 443);

        String path = resolved.getRawPath();
        if (path == null || path.isEmpty()) path = "/";
        path = normalizePath(path);
        path = removeDotSegments(path);

        String query = canonicalQuery(resolved.getRawQuery());
        StringBuilder out = new StringBuilder();
        out.append(scheme).append("://").append(host);
        if (!defaultPort) out.append(':').append(port);
        out.append(path);
        if (query != null) out.append('?').append(query);
        return out.toString();
    }

    /** Splits off the fragment (fragments are never fetched). */
    public static String stripFragment(String url) {
        if (url == null) return null;
        int i = url.indexOf('#');
        return i >= 0 ? url.substring(0, i) : url;
    }

    public static String fragmentOf(String url) {
        if (url == null) return "";
        int i = url.indexOf('#');
        return i >= 0 ? url.substring(i + 1) : "";
    }

    /** Sorts query parameters, drops the fragment, percent-encodes consistently. */
    static String canonicalQuery(String rawQuery) {
        if (rawQuery == null || rawQuery.isEmpty()) return null;
        TreeMap<String, List<String>> params = new TreeMap<>();
        for (String pair : rawQuery.split("&")) {
            if (pair.isEmpty()) continue;
            int eq = pair.indexOf('=');
            String k = eq >= 0 ? pair.substring(0, eq) : pair;
            String v = eq >= 0 ? pair.substring(eq + 1) : "";
            params.computeIfAbsent(k, x -> new ArrayList<>()).add(v);
        }
        StringBuilder sb = new StringBuilder();
        for (var e : params.entrySet()) {
            for (String v : e.getValue()) {
                if (sb.length() > 0) sb.append('&');
                sb.append(e.getKey());
                if (!v.isEmpty()) sb.append('=').append(v);
            }
        }
        return sb.length() == 0 ? null : sb.toString();
    }

    /** Normalizes percent-encoding while preserving already-encoded sequences. */
    static String normalizePath(String path) {
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < path.length(); i++) {
            char c = path.charAt(i);
            if (c == '%') {
                if (i + 2 < path.length() && isHex(path.charAt(i + 1)) && isHex(path.charAt(i + 2))) {
                    String hex = path.substring(i + 1, i + 3).toUpperCase(Locale.ROOT);
                    char decoded = (char) Integer.parseInt(hex, 16);
                    if (isUnreserved(decoded)) out.append(decoded);
                    else out.append('%').append(hex);
                    i += 2;
                } else {
                    out.append("%25");
                }
            } else if (isUnreserved(c)) {
                out.append(c);
            } else {
                out.append(URLEncoder.encode(String.valueOf(c), StandardCharsets.UTF_8));
            }
        }
        return out.toString();
    }

    static String removeDotSegments(String path) {
        Deque<String> segments = new ArrayDeque<>();
        boolean absolute = path.startsWith("/");
        for (String seg : path.split("/")) {
            if (seg.isEmpty() || seg.equals(".")) continue;
            if (seg.equals("..")) { if (!segments.isEmpty()) segments.removeLast(); continue; }
            segments.addLast(seg);
        }
        StringBuilder sb = new StringBuilder(absolute ? "/" : "");
        boolean first = true;
        for (String seg : segments) {
            if (!first) sb.append('/');
            sb.append(seg);
            first = false;
        }
        if (path.endsWith("/") && sb.length() > 0 && sb.charAt(sb.length() - 1) != '/') sb.append('/');
        if (sb.length() == 0) sb.append('/');
        return sb.toString();
    }

    private static boolean isHex(char c) {
        return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
    }

    private static boolean isUnreserved(char c) {
        return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')
                || c == '-' || c == '.' || c == '_' || c == '~';
    }
}
