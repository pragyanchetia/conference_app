-- Reliability hardening: sessionVersion for JWT invalidation, explicit MeetingStatus state machine,
-- idempotencyKey for duplicate-safe meeting creation, and composite active-meeting indexes.
-- Split into individual statements for TiDB Serverless & MySQL 8 compatibility.

ALTER TABLE `User` ADD COLUMN `sessionVersion` INTEGER NOT NULL DEFAULT 1;

ALTER TABLE `Meeting` ADD COLUMN `idempotencyKey` VARCHAR(191) NULL;
ALTER TABLE `Meeting` ADD COLUMN `status` ENUM('SCHEDULED', 'LIVE', 'ENDED', 'CANCELLED') NOT NULL DEFAULT 'SCHEDULED';

-- Backfill existing meeting status from timestamps
UPDATE `Meeting` SET `status` = 'ENDED' WHERE `endedAt` IS NOT NULL;
UPDATE `Meeting` SET `status` = 'LIVE' WHERE `endedAt` IS NULL AND `startsAt` <= CURRENT_TIMESTAMP(3);

CREATE UNIQUE INDEX `Meeting_idempotencyKey_key` ON `Meeting`(`idempotencyKey`);
CREATE INDEX `Meeting_roomId_endedAt_idx` ON `Meeting`(`roomId`, `endedAt`);
CREATE INDEX `Meeting_roomId_status_startsAt_idx` ON `Meeting`(`roomId`, `status`, `startsAt`);
