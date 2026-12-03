-- Remove the "Personal Meet" feature: delete any always-on lounge rows, then drop the flag column.
DELETE FROM `Meeting` WHERE `isPersonal` = true;

ALTER TABLE `Meeting` DROP COLUMN `isPersonal`;
