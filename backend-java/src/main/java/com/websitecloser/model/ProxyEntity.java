package com.websitecloser.model;

import jakarta.persistence.*;

/** proxies table (spec §12, §51): passwords AES-256-GCM encrypted at rest. */
@Entity
@Table(name = "proxies")
public class ProxyEntity {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false) private String name;
    @Column(nullable = false) private String host;
    @Column(nullable = false) private int port;
    private String username;
    @Column(name = "encrypted_password") private String encryptedPassword;
    private boolean enabled = true;
    @Enumerated(EnumType.STRING) private ProxyStatus status = ProxyStatus.OFFLINE;
    @Column(name = "last_test_at") private java.time.Instant lastTestAt;
    @Column(name = "last_latency_ms") private Long lastLatencyMs;

    public enum ProxyStatus { ONLINE, OFFLINE, AUTH_FAILED, TIMEOUT }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getHost() { return host; }
    public void setHost(String host) { this.host = host; }
    public int getPort() { return port; }
    public void setPort(int port) { this.port = port; }
    public String getUsername() { return username; }
    public void setUsername(String username) { this.username = username; }
    public String getEncryptedPassword() { return encryptedPassword; }
    public void setEncryptedPassword(String encryptedPassword) { this.encryptedPassword = encryptedPassword; }
    public boolean isEnabled() { return enabled; }
    public void setEnabled(boolean enabled) { this.enabled = enabled; }
    public ProxyStatus getStatus() { return status; }
    public void setStatus(ProxyStatus status) { this.status = status; }
    public java.time.Instant getLastTestAt() { return lastTestAt; }
    public void setLastTestAt(java.time.Instant lastTestAt) { this.lastTestAt = lastTestAt; }
    public Long getLastLatencyMs() { return lastLatencyMs; }
    public void setLastLatencyMs(Long lastLatencyMs) { this.lastLatencyMs = lastLatencyMs; }
}
