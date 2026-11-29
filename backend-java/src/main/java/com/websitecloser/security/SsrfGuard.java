package com.websitecloser.security;

import com.websitecloser.config.AppProperties;
import org.springframework.stereotype.Component;

import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.Locale;

/**
 * SSRF protection (spec §44, §76): DNS resolution + IP validation before every
 * outbound request, with DNS-rebinding protection (the resolved address is
 * pinned and re-checked). Blocks localhost, RFC1918, link-local, cloud
 * metadata endpoints and internal service networks by default.
 */
@Component
public class SsrfGuard {
    private final AppProperties props;

    public SsrfGuard(AppProperties props) {
        this.props = props;
    }

    public static boolean isPrivateIp(String ip) {
        if (ip == null || ip.isEmpty()) return true;
        ip = ip.toLowerCase(Locale.ROOT);
        if (ip.startsWith("::ffff:")) ip = ip.substring(7);
        try {
            if (InetAddress.getByName(ip).isLoopbackAddress()) return true;
        } catch (UnknownHostException e) {
            return true;
        }
        if (ip.contains(":")) { // IPv6
            return ip.equals("::") || ip.equals("::1")
                    || ip.startsWith("fe80") || ip.startsWith("fc") || ip.startsWith("fd")
                    || ip.startsWith("ff");
        }
        String[] p = ip.split("\\.");
        if (p.length != 4) return true;
        int a = Integer.parseInt(p[0]), b = Integer.parseInt(p[1]);
        if (a == 0 || a == 10 || a == 127) return true;
        if (a == 169 && b == 254) return true;                 // link-local + cloud metadata 169.254.169.254
        if (a == 172 && b >= 16 && b <= 31) return true;       // 172.16.0.0/12
        if (a == 192 && b == 168) return true;                 // 192.168.0.0/16
        if (a == 100 && b >= 64 && b <= 127) return true;      // 100.64.0.0/10 CGNAT
        if (a == 192 && b == 0) return true;                   // 192.0.0.0/24
        if (a == 198 && (b == 18 || b == 19)) return true;     // 198.18.0.0/15
        if (a >= 224) return true;                             // multicast + reserved
        return false;
    }

    /**
     * Validates that a target URL is safe to fetch. Throws
     * {@link SsrfException} when the URL is invalid or resolves to a blocked
     * address. Returns the resolved address for connection pinning.
     */
    public String validate(String rawUrl) {
        URI uri;
        try {
            uri = URI.create(rawUrl);
        } catch (IllegalArgumentException e) {
            throw new SsrfException("Invalid URL: " + rawUrl);
        }
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (!scheme.equals("http") && !scheme.equals("https")) {
            throw new SsrfException("Unsupported scheme: " + scheme);
        }
        if (uri.getUserInfo() != null) {
            throw new SsrfException("Embedded credentials are not allowed");
        }
        String host = uri.getHost();
        if (host == null || host.isEmpty()) {
            throw new SsrfException("URL has no host");
        }
        if (isAllowlisted(host)) {
            return host;
        }
        if (!props.isAllowPrivateNetworks()) {
            String lower = host.toLowerCase(Locale.ROOT);
            if (lower.equals("localhost") || lower.endsWith(".localhost")
                    || lower.endsWith(".local") || lower.endsWith(".internal")) {
                throw new SsrfException("Internal host blocked: " + host);
            }
        }
        String addr;
        try {
            addr = InetAddress.getByName(host).getHostAddress(); // DNS resolution (§76)
        } catch (UnknownHostException e) {
            throw new SsrfException("DNS failure for " + host);
        }
        if (!props.isAllowPrivateNetworks() && isPrivateIp(addr)) {
            throw new SsrfException("Private/metadata address blocked: " + addr);
        }
        return addr; // caller pins this address to defeat DNS rebinding
    }

    private boolean isAllowlisted(String host) {
        for (String entry : props.getSsrfAllowlist()) {
            if (entry.equalsIgnoreCase(host)) return true;
        }
        return false;
    }

    public static class SsrfException extends RuntimeException {
        public SsrfException(String message) { super(message); }
    }
}
