package com.websitecloser.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/**
 * Environment configuration (spec §66). Secrets come from env vars / Docker
 * secrets and are never committed to source control.
 */
@Configuration
@ConfigurationProperties(prefix = "websitecloser")
public class AppProperties {
    private String storagePath = "/data";
    private String encryptionKey;                 // WEBSITE_CLOSER_ENCRYPTION_KEY (base64 32 bytes)
    private String browserUrl = "http://website-closer-browser:8091";
    private int maxWorkers = 8;
    private int maxMemoryMb = 2048;
    private boolean allowPrivateNetworks = false; // SSRF default deny (§44)
    private String[] ssrfAllowlist = new String[0];
    private int sessionTtlSeconds = 43200;
    private boolean secureCookies = true;
    private String previewBasePath = "/preview";

    public String getStoragePath() { return storagePath; }
    public void setStoragePath(String storagePath) { this.storagePath = storagePath; }
    public String getEncryptionKey() { return encryptionKey; }
    public void setEncryptionKey(String encryptionKey) { this.encryptionKey = encryptionKey; }
    public String getBrowserUrl() { return browserUrl; }
    public void setBrowserUrl(String browserUrl) { this.browserUrl = browserUrl; }
    public int getMaxWorkers() { return maxWorkers; }
    public void setMaxWorkers(int maxWorkers) { this.maxWorkers = maxWorkers; }
    public int getMaxMemoryMb() { return maxMemoryMb; }
    public void setMaxMemoryMb(int maxMemoryMb) { this.maxMemoryMb = maxMemoryMb; }
    public boolean isAllowPrivateNetworks() { return allowPrivateNetworks; }
    public void setAllowPrivateNetworks(boolean allowPrivateNetworks) { this.allowPrivateNetworks = allowPrivateNetworks; }
    public String[] getSsrfAllowlist() { return ssrfAllowlist; }
    public void setSsrfAllowlist(String[] ssrfAllowlist) { this.ssrfAllowlist = ssrfAllowlist; }
    public int getSessionTtlSeconds() { return sessionTtlSeconds; }
    public void setSessionTtlSeconds(int sessionTtlSeconds) { this.sessionTtlSeconds = sessionTtlSeconds; }
    public boolean isSecureCookies() { return secureCookies; }
    public void setSecureCookies(boolean secureCookies) { this.secureCookies = secureCookies; }
    public String getPreviewBasePath() { return previewBasePath; }
    public void setPreviewBasePath(String previewBasePath) { this.previewBasePath = previewBasePath; }
}
