package com.websitecloser.repository;

import com.websitecloser.model.*;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import java.util.List;

public interface CrawlJobRepository extends JpaRepository<CrawlJobEntity, Long> {
    List<CrawlJobEntity> findByStatusOrderByCreatedAt(JobStatus status);

    @Query("select j from CrawlJobEntity j where j.status = 'QUEUED' order by j.priority, j.createdAt")
    List<CrawlJobEntity> findClaimable();

    long countByStatus(JobStatus status);
}
