package com.websitecloser.repository;

import com.websitecloser.model.AssetReferenceEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface AssetReferenceRepository extends JpaRepository<AssetReferenceEntity, Long> {
    List<AssetReferenceEntity> findBySourceUrlId(Long sourceUrlId);
    List<AssetReferenceEntity> findByTargetUrlId(Long targetUrlId);
}
