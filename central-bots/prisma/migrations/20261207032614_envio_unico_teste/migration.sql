-- CreateTable
CREATE TABLE "TestClip" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "fileUniqueId" TEXT NOT NULL,
    "durationSec" INTEGER,
    "sizeBytes" INTEGER,
    "mimeType" TEXT,
    "caption" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TestClip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestSend" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "destinationId" TEXT NOT NULL,
    "clipId" TEXT NOT NULL,
    "simulated" BOOLEAN NOT NULL,
    "realSlot" TEXT,
    "status" TEXT NOT NULL,
    "messageId" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TestSend_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TestClip_botId_fileUniqueId_key" ON "TestClip"("botId", "fileUniqueId");

-- CreateIndex
CREATE UNIQUE INDEX "TestSend_realSlot_key" ON "TestSend"("realSlot");

-- AddForeignKey
ALTER TABLE "TestSend" ADD CONSTRAINT "TestSend_clipId_fkey" FOREIGN KEY ("clipId") REFERENCES "TestClip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
