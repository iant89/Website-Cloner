package com.websitecloser.storage;

import com.websitecloser.config.AppProperties;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.file.*;
import java.util.stream.Stream;

/**
 * Storage architecture (spec §26, §82): content-addressed object store
 * (objects/sha256/ab/abcdef…) plus per-snapshot site directories, with
 * SHA-256 deduplication across snapshots.
 */
@Service
public class StorageService {
    private final Path root;

    public StorageService(AppProperties props) {
        this.root = Path.of(props.getStoragePath());
        try {
            Files.createDirectories(root.resolve("objects/sha256"));
            Files.createDirectories(root.resolve("projects"));
        } catch (IOException e) {
            throw new IllegalStateException("Cannot initialise storage at " + root, e);
        }
    }

    /** Stores bytes by hash; returns the object path relative to storage root. */
    public String putObject(String sha256Hex) {
        return "objects/sha256/" + sha256Hex.substring(0, 2) + "/" + sha256Hex;
    }

    public Path objectPath(String sha256Hex) {
        return root.resolve(putObject(sha256Hex));
    }

    public void writeObject(String sha256Hex, byte[] data) throws IOException {
        Path p = objectPath(sha256Hex);
        if (Files.exists(p)) return; // dedup (§25)
        Files.createDirectories(p.getParent());
        Path tmp = p.resolveSibling(p.getFileName() + ".tmp");
        Files.write(tmp, data, StandardOpenOption.CREATE, StandardOpenOption.TRUNCATE_EXISTING);
        Files.move(tmp, p, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
    }

    public byte[] readObject(String sha256Hex) throws IOException {
        return Files.readAllBytes(objectPath(sha256Hex));
    }

    public Path siteDir(long projectId, long snapshotId) {
        return root.resolve("projects/" + projectId + "/snapshots/" + snapshotId + "/site");
    }

    /** Writes a snapshot site file with path-traversal protection (§75, §95). */
    public Path writeSiteFile(long projectId, long snapshotId, String relativePath, byte[] data) throws IOException {
        Path base = siteDir(projectId, snapshotId).toAbsolutePath().normalize();
        Path target = base.resolve(relativePath).normalize();
        if (!target.startsWith(base)) {
            throw new SecurityException("Path traversal blocked: " + relativePath);
        }
        Files.createDirectories(target.getParent());
        Files.write(target, data, StandardOpenOption.CREATE, StandardOpenOption.TRUNCATE_EXISTING);
        return target;
    }

    public long usageBytes() throws IOException {
        try (Stream<Path> walk = Files.walk(root)) {
            return walk.filter(Files::isRegularFile).mapToLong(p -> {
                try { return Files.size(p); } catch (IOException e) { return 0; }
            }).sum();
        }
    }
}
