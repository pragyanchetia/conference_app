-- Phase 1: Safe schema hardening & normalization migration
-- 1. Backfill any legacy NULL values before enforcing NOT NULL constraints
UPDATE `User` SET `email` = CONCAT('legacy-', `id`, '@invalid.local') WHERE `email` IS NULL OR TRIM(`email`) = '';
UPDATE `Room` SET `name` = CONCAT('Room ', LEFT(`id`, 8)) WHERE `name` IS NULL OR TRIM(`name`) = '';
UPDATE `Room` SET `inviteCode` = UUID() WHERE `inviteCode` IS NULL OR TRIM(`inviteCode`) = '';

-- Clear orphaned admin IDs that do not match an existing User.id before adding FK
UPDATE `Room` r
LEFT JOIN `User` u ON r.`admin` = u.`id`
SET r.`admin` = NULL
WHERE r.`admin` IS NOT NULL AND u.`id` IS NULL;

-- 2. Drop legacy unused Clerk indexes/columns on User & harden User columns
-- Split into individual ALTER TABLE statements for TiDB Serverless compatibility
DROP INDEX `User_userId_key` ON `User`;
DROP INDEX `User_username_key` ON `User`;

ALTER TABLE `User` DROP COLUMN `userId`;
ALTER TABLE `User` DROP COLUMN `username`;
ALTER TABLE `User` MODIFY COLUMN `email` VARCHAR(191) NOT NULL;
ALTER TABLE `User` ADD COLUMN `emailVerified` DATETIME(3) NULL;
ALTER TABLE `User` MODIFY COLUMN `image` TEXT NULL;

-- 3. Drop global unique room name constraint, enforce NOT NULL on name & inviteCode, and index/FK admin
DROP INDEX `Room_name_key` ON `Room`;

ALTER TABLE `Room` MODIFY COLUMN `name` VARCHAR(191) NOT NULL;
ALTER TABLE `Room` MODIFY COLUMN `inviteCode` VARCHAR(191) NOT NULL;

CREATE INDEX `Room_admin_idx` ON `Room`(`admin`);

ALTER TABLE `Room`
    ADD CONSTRAINT `Room_admin_fkey` FOREIGN KEY (`admin`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- 4. Create OAuth Account table
CREATE TABLE `Account` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `type` VARCHAR(191) NOT NULL,
    `provider` VARCHAR(191) NOT NULL,
    `providerAccountId` VARCHAR(191) NOT NULL,
    `refresh_token` TEXT NULL,
    `access_token` TEXT NULL,
    `expires_at` INTEGER NULL,
    `token_type` VARCHAR(191) NULL,
    `scope` VARCHAR(191) NULL,
    `id_token` TEXT NULL,
    `session_state` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Account_userId_idx`(`userId`),
    UNIQUE INDEX `Account_provider_providerAccountId_key`(`provider`, `providerAccountId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `Account`
    ADD CONSTRAINT `Account_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- 5. Create Meeting metadata table
CREATE TABLE `Meeting` (
    `id` VARCHAR(191) NOT NULL,
    `streamCallId` VARCHAR(191) NOT NULL,
    `roomId` VARCHAR(191) NOT NULL,
    `createdById` VARCHAR(191) NULL,
    `title` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `startsAt` DATETIME(3) NOT NULL,
    `endedAt` DATETIME(3) NULL,
    `isPersonal` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Meeting_streamCallId_key`(`streamCallId`),
    INDEX `Meeting_roomId_startsAt_idx`(`roomId`, `startsAt`),
    INDEX `Meeting_createdById_idx`(`createdById`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `Meeting`
    ADD CONSTRAINT `Meeting_roomId_fkey` FOREIGN KEY (`roomId`) REFERENCES `Room`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `Meeting`
    ADD CONSTRAINT `Meeting_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
