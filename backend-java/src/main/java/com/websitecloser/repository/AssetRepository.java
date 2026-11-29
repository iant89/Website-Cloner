package com.websitecloser.repository;

import com.websitecloser.model.AssetEntity;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AssetRepository extends JpaRepository<AssetEntity, Long> {
    AssetEntity findByHash(String hash);
}
