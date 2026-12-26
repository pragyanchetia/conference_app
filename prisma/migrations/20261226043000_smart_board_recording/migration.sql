-- Per-meeting Smart Board persistent state and separate timeline recording events
CREATE TABLE `MeetingBoard` (
    `id` VARCHAR(191) NOT NULL,
    `meetingId` VARCHAR(191) NOT NULL,
    `elementsJson` LONGTEXT NOT NULL,
    `thumbnailDataUrl` LONGTEXT NULL,
    `durationMs` INTEGER NOT NULL DEFAULT 0,
    `eventCount` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `MeetingBoard_meetingId_key`(`meetingId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `MeetingBoardEvent` (
    `id` VARCHAR(191) NOT NULL,
    `boardId` VARCHAR(191) NOT NULL,
    `offsetMs` INTEGER NOT NULL,
    `actorId` VARCHAR(191) NULL,
    `actorName` VARCHAR(191) NULL,
    `eventType` VARCHAR(191) NOT NULL,
    `payloadJson` LONGTEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `MeetingBoardEvent_boardId_offsetMs_idx`(`boardId`, `offsetMs`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `MeetingBoard`
    ADD CONSTRAINT `MeetingBoard_meetingId_fkey` FOREIGN KEY (`meetingId`) REFERENCES `Meeting`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `MeetingBoardEvent`
    ADD CONSTRAINT `MeetingBoardEvent_boardId_fkey` FOREIGN KEY (`boardId`) REFERENCES `MeetingBoard`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
