package com.websitecloser.api;

import com.websitecloser.model.ProxyEntity;
import com.websitecloser.model.ProxyEntity.ProxyStatus;
import com.websitecloser.repository.ProxyRepository;
import com.websitecloser.security.SecretCipher;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.ProxySelector;
import java.net.SocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * REST API (spec §49) + proxy management (§12-13). Passwords are AES-256-GCM
 * encrypted at rest and never returned by API responses.
 */
@RestController
@RequestMapping("/api/v1/proxies")
public class ProxyController {
    private final ProxyRepository proxies;
    private final SecretCipher cipher;

    public ProxyController(ProxyRepository proxies, SecretCipher cipher) {
        this.proxies = proxies;
        this.cipher = cipher;
    }

    public record ProxyRequest(String name, String host, int port, String username, String password, Boolean enabled) {}

    private Map<String, Object> mask(ProxyEntity p) {
        return Map.of(
                "id", p.getId(), "name", p.getName(), "host", p.getHost(), "port", p.getPort(),
                "username", p.getUsername() == null ? "" : p.getUsername(),
                "hasPassword", p.getEncryptedPassword() != null && !p.getEncryptedPassword().isBlank(),
                "enabled", p.isEnabled(), "status", p.getStatus().name(),
                "lastTest", p.getLastTestAt() == null ? "" : p.getLastTestAt().toString(),
                "lastLatencyMs", p.getLastLatencyMs() == null ? 0 : p.getLastLatencyMs());
    }

    @GetMapping
    public ResponseEntity<?> list() {
        List<ProxyEntity> all = proxies.findAll();
        return ResponseEntity.ok(all.stream().map(this::mask).toList());
    }

    @PostMapping
    public ResponseEntity<?> create(@RequestBody ProxyRequest req) {
        if (req.name() == null || req.host() == null || req.port() <= 0) {
            return ResponseEntity.badRequest().body(Map.of("error", "name, host, port required"));
        }
        ProxyEntity p = new ProxyEntity();
        p.setName(req.name());
        p.setHost(req.host());
        p.setPort(req.port());
        p.setUsername(req.username());
        if (req.password() != null && !req.password().isBlank()) p.setEncryptedPassword(cipher.encrypt(req.password()));
        p.setEnabled(req.enabled() == null || req.enabled());
        return ResponseEntity.ok(mask(proxies.save(p)));
    }

    @PatchMapping("/{id}")
    public ResponseEntity<?> update(@PathVariable Long id, @RequestBody ProxyRequest req) {
        ProxyEntity p = proxies.findById(id).orElse(null);
        if (p == null) return ResponseEntity.status(404).body(Map.of("error", "Proxy not found"));
        if (req.name() != null) p.setName(req.name());
        if (req.host() != null) p.setHost(req.host());
        if (req.port() > 0) p.setPort(req.port());
        if (req.username() != null) p.setUsername(req.username());
        if (req.password() != null && !req.password().isBlank()) p.setEncryptedPassword(cipher.encrypt(req.password()));
        if (req.enabled() != null) p.setEnabled(req.enabled());
        return ResponseEntity.ok(mask(proxies.save(p)));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<?> delete(@PathVariable Long id) {
        if (!proxies.existsById(id)) return ResponseEntity.status(404).body(Map.of("error", "Proxy not found"));
        proxies.deleteById(id);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    /** Connectivity / latency / auth / HTTP status health check (§12). */
    @PostMapping("/{id}/test")
    public ResponseEntity<?> test(@PathVariable Long id) {
        ProxyEntity p = proxies.findById(id).orElse(null);
        if (p == null) return ResponseEntity.status(404).body(Map.of("error", "Proxy not found"));
        long start = System.currentTimeMillis();
        ProxyStatus status;
        try {
            HttpClient client = HttpClient.newBuilder()
                    .proxy(ProxySelector.of(new InetSocketAddress(p.getHost(), p.getPort())))
                    .connectTimeout(Duration.ofSeconds(8))
                    .build();
            HttpResponse<String> resp = client.send(
                    HttpRequest.newBuilder(URI.create("http://www.gstatic.com/generate_204")).GET().timeout(Duration.ofSeconds(8)).build(),
                    HttpResponse.BodyHandlers.ofString());
            status = resp.statusCode() < 500 ? ProxyStatus.ONLINE : ProxyStatus.OFFLINE;
        } catch (Exception e) {
            String msg = String.valueOf(e.getMessage()).toLowerCase();
            status = msg.contains("auth") || msg.contains("407") ? ProxyStatus.AUTH_FAILED : ProxyStatus.TIMEOUT;
        }
        p.setStatus(status);
        p.setLastTestAt(Instant.now());
        p.setLastLatencyMs(System.currentTimeMillis() - start);
        proxies.save(p);
        return ResponseEntity.ok(mask(p));
    }
}
