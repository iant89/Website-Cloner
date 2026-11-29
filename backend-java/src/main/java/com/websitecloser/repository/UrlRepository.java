package com.websitecloser.repository;

import com.websitecloser.model.UrlEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface UrlRepository extends JpaRepository<UrlEntity, Long> {
    List<UrlEntity> findBySnapshotId(Long snapshotId);
    long countBySnapshotIdAndStatus(Long snapshotId, UrlEntity.UrlStatus status);
}
