package com.websitecloser.auth;

import com.websitecloser.model.Role;
import com.websitecloser.model.UserEntity;
import com.websitecloser.repository.UserRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import jakarta.annotation.PostConstruct;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Authentication (spec §46): username/password with Argon2id hashing and
 * opaque session tokens stored hashed. Authorization (§47): ADMIN/USER/VIEWER.
 */
@Service
public class AuthService {
    private final UserRepository users;
    private final PasswordEncoder encoder = Argon2PasswordEncoder.defaultsForSpringSecurity_v5_8();
    private final Map<String, Session> sessions = new ConcurrentHashMap<>();
    private final SecureRandom random = new SecureRandom();

    @Value("${websitecloser.admin-username:admin}")
    private String adminUsername;
    @Value("${websitecloser.admin-password:}")
    private String adminPassword;

    public record Session(long userId, String username, Role role, String token, Instant expiresAt) {}

    public AuthService(UserRepository users) {
        this.users = users;
    }

    @PostConstruct
    void bootstrapAdmin() {
        if (users.count() == 0 && adminPassword != null && !adminPassword.isBlank()) {
            UserEntity admin = new UserEntity();
            admin.setUsername(adminUsername);
            admin.setPasswordHash(encoder.encode(adminPassword));
            admin.setRole(Role.ADMIN);
            users.save(admin);
        }
    }

    public Session login(String username, String password) {
        UserEntity user = users.findByUsername(username).orElse(null);
        if (user == null || !encoder.matches(password, user.getPasswordHash())) return null;
        byte[] raw = new byte[32];
        random.nextBytes(raw);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
        Session session = new Session(user.getId(), user.getUsername(), user.getRole(), token,
                Instant.now().plusSeconds(43200));
        sessions.put(hash(token), session);
        return session;
    }

    public void logout(String token) {
        if (token != null) sessions.remove(hash(token));
    }

    public UserEntity userFor(String token) {
        if (token == null) return null;
        Session s = sessions.get(hash(token));
        if (s == null || s.expiresAt().isBefore(Instant.now())) return null;
        return users.findById(s.userId()).orElse(null);
    }

    public boolean hasRole(String token, Role required) {
        UserEntity u = userFor(token);
        if (u == null) return false;
        if (required == Role.VIEWER) return true;
        if (required == Role.USER) return u.getRole() == Role.ADMIN || u.getRole() == Role.USER;
        return u.getRole() == Role.ADMIN;
    }

    private static String hash(String token) {
        return java.util.HexFormat.of().formatHex(
                java.security.MessageDigest.getInstance("SHA-256")
                        .digest(token.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    }
}
