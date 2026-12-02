-- Safe, repeatable MySQL 8.4 schema. Existing legacy tables are not modified.
-- Select the already-created lost_found database before applying this file.
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS profiles (
    user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    email VARCHAR(254) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('user', 'admin') NOT NULL DEFAULT 'user',
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (user_id),
    UNIQUE KEY uq_profiles_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS lostfound_items (
    id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    type ENUM('lost', 'found') NOT NULL,
    name VARCHAR(80) NOT NULL,
    category VARCHAR(40) NOT NULL,
    location VARCHAR(100) NOT NULL,
    date DATE NOT NULL,
    description VARCHAR(300) NOT NULL DEFAULT '',
    contact VARCHAR(80) NOT NULL,
    photo MEDIUMTEXT NULL,
    status ENUM('open', 'done') NOT NULL DEFAULT 'open',
    review_status ENUM('pending', 'verified', 'rejected') NOT NULL DEFAULT 'pending',
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    KEY idx_items_public (review_status, date, created_at),
    KEY idx_items_owner (user_id, created_at),
    KEY idx_items_status (status, review_status),
    CONSTRAINT fk_items_profile FOREIGN KEY (user_id)
        REFERENCES profiles (user_id) ON DELETE CASCADE,
    CONSTRAINT chk_items_name CHECK (CHAR_LENGTH(TRIM(name)) BETWEEN 1 AND 80),
    CONSTRAINT chk_items_category CHECK (CHAR_LENGTH(TRIM(category)) BETWEEN 1 AND 40),
    CONSTRAINT chk_items_location CHECK (CHAR_LENGTH(TRIM(location)) BETWEEN 1 AND 100),
    CONSTRAINT chk_items_contact CHECK (CHAR_LENGTH(TRIM(contact)) BETWEEN 1 AND 80),
    CONSTRAINT chk_items_description CHECK (CHAR_LENGTH(description) <= 300)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS lostfound_claims (
    id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    item_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    claimant_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    name VARCHAR(60) NOT NULL,
    contact VARCHAR(80) NOT NULL,
    item_name VARCHAR(80) NOT NULL,
    status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
    pending_item_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin
        GENERATED ALWAYS AS (CASE WHEN status = 'pending' THEN item_id ELSE NULL END) STORED,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    UNIQUE KEY uq_claims_one_pending_per_item (pending_item_id),
    KEY idx_claims_claimant (claimant_id, created_at),
    KEY idx_claims_item (item_id, created_at),
    KEY idx_claims_status (status, created_at),
    CONSTRAINT fk_claims_item FOREIGN KEY (item_id)
        REFERENCES lostfound_items (id) ON DELETE CASCADE,
    CONSTRAINT fk_claims_profile FOREIGN KEY (claimant_id)
        REFERENCES profiles (user_id) ON DELETE CASCADE,
    CONSTRAINT chk_claims_name CHECK (CHAR_LENGTH(TRIM(name)) BETWEEN 1 AND 60),
    CONSTRAINT chk_claims_contact CHECK (CHAR_LENGTH(TRIM(contact)) BETWEEN 1 AND 80)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
