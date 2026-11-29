package com.websitecloser.repository;

import com.websitecloser.model.*;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface SnapshotRepository extends JpaRepository<SnapshotEntity, Long> {
    List<SnapshotEntity> findByProjectIdOrderByStartedAtDesc(Long projectId);
    long countByProjectId(Long projectId);
}
