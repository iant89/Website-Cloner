package com.websitecloser.repository;

import com.websitecloser.model.*;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface ProjectRepository extends JpaRepository<ProjectEntity, Long> {
    List<ProjectEntity> findByOwnerId(Long ownerId);
    long countByStatus(ProjectStatus status);
}
