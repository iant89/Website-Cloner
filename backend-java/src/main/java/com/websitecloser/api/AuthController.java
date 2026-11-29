package com.websitecloser.api;

import com.websitecloser.auth.AuthService;
import com.websitecloser.model.Role;
import com.websitecloser.model.UserEntity;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/** REST API §49 authentication endpoints. Argon2id passwords, secure HTTP-only session cookies (§46). */
@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {
    private final AuthService auth;

    public AuthController(AuthService auth) {
        this.auth = auth;
    }

    public record LoginRequest(String username, String password) {}

    @PostMapping("/login")
    public ResponseEntity<?> login(@RequestBody LoginRequest req, HttpServletResponse response) {
        var session = auth.login(req.username(), req.password());
        if (session == null) return ResponseEntity.status(401).body(Map.of("error", "Invalid credentials"));
        Cookie cookie = new Cookie("wc_session", session.token());
        cookie.setHttpOnly(true);
        cookie.setSecure(true);
        cookie.setPath("/");
        cookie.setMaxAge(43200);
        response.addCookie(cookie);
        return ResponseEntity.ok(Map.of(
                "user", Map.of("id", session.userId(), "username", session.username(), "role", session.role()),
                "expiresAt", session.expiresAt().toString()));
    }

    @PostMapping("/logout")
    public ResponseEntity<?> logout(@CookieValue(name = "wc_session", required = false) String token,
                                    HttpServletResponse response) {
        auth.logout(token);
        Cookie cookie = new Cookie("wc_session", "");
        cookie.setPath("/");
        cookie.setMaxAge(0);
        response.addCookie(cookie);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @GetMapping("/me")
    public ResponseEntity<?> me(@CookieValue(name = "wc_session", required = false) String token) {
        UserEntity user = auth.userFor(token);
        if (user == null) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        return ResponseEntity.ok(Map.of("user", Map.of(
                "id", user.getId(), "username", user.getUsername(),
                "role", user.getRole().name(), "createdAt", user.getCreatedAt().toString())));
    }

    @GetMapping("/roles")
    public ResponseEntity<?> roles(@CookieValue(name = "wc_session", required = false) String token) {
        UserEntity user = auth.userFor(token);
        if (user == null) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        return ResponseEntity.ok(Map.of("roles", java.util.Arrays.stream(Role.values()).map(Enum::name).toList()));
    }
}
