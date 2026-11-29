package com.websitecloser.repository;

import com.websitecloser.model.CrawlLogEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface CrawlLogRepository extends JpaRepository<CrawlLogEntity, Long> {
    List<CrawlLogEntity> findByCrawlIdOrderById(Long crawlId);
}
