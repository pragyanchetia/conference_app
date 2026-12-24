-- Per-member invite code view/copy approval granted by the room admin
CREATE TABLE `RoomInviteAccess` (
    `id` VARCHAR(191) NOT NULL,
    `roomId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `RoomInviteAccess_userId_idx`(`userId`),
    UNIQUE INDEX `RoomInviteAccess_roomId_userId_key`(`roomId`, `userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `RoomInviteAccess`
    ADD CONSTRAINT `RoomInviteAccess_roomId_fkey` FOREIGN KEY (`roomId`) REFERENCES `Room`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `RoomInviteAccess`
    ADD CONSTRAINT `RoomInviteAccess_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
