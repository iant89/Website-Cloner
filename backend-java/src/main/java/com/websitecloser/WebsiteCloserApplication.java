package com.websitecloser;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * Website Closer API server (spec §2, §3, §100).
 * Stateless API + job scheduler in front of PostgreSQL/Redis/Storage.
 */
@SpringBootApplication
public class WebsiteCloserApplication {
    public static void main(String[] args) {
        SpringApplication.run(WebsiteCloserApplication.class, args);
    }
}
