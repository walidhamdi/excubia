-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "SensorType" ADD VALUE 'TEMPERATURE';
ALTER TYPE "SensorType" ADD VALUE 'FORCE';
ALTER TYPE "SensorType" ADD VALUE 'THERMAL_CAM';
ALTER TYPE "SensorType" ADD VALUE 'MOTION_CAM';
ALTER TYPE "SensorType" ADD VALUE 'HUMIDITY';
ALTER TYPE "SensorType" ADD VALUE 'PRESSURE';
ALTER TYPE "SensorType" ADD VALUE 'SPEED';
ALTER TYPE "SensorType" ADD VALUE 'SOUND';
ALTER TYPE "SensorType" ADD VALUE 'CUSTOM';
