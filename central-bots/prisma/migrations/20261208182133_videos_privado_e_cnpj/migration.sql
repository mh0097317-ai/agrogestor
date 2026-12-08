-- CreateTable
CREATE TABLE "LibraryVideo" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "fileUniqueId" TEXT NOT NULL,
    "caption" TEXT,
    "durationSec" INTEGER,
    "position" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LibraryVideo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VideoView" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "telegramUserId" BIGINT NOT NULL,
    "videoId" TEXT NOT NULL,
    "free" BOOLEAN NOT NULL,
    "status" TEXT NOT NULL,
    "messageId" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VideoView_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditPlan" (
    "botId" TEXT NOT NULL,
    "priceStars" INTEGER,
    "packSize" INTEGER NOT NULL DEFAULT 10,
    "freeCount" INTEGER NOT NULL DEFAULT 3,
    "title" TEXT NOT NULL DEFAULT 'Pacote de consultas de CNPJ',
    "description" TEXT NOT NULL DEFAULT 'Créditos para consultar dados públicos de empresas (CNPJ). Sem renovação automática.',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CreditPlan_pkey" PRIMARY KEY ("botId")
);

-- CreateTable
CREATE TABLE "CreditBalance" (
    "botId" TEXT NOT NULL,
    "telegramUserId" BIGINT NOT NULL,
    "freeUsed" INTEGER NOT NULL DEFAULT 0,
    "credits" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CreditBalance_pkey" PRIMARY KEY ("botId","telegramUserId")
);

-- CreateTable
CREATE TABLE "CreditOrder" (
    "id" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "telegramUserId" BIGINT NOT NULL,
    "amountStars" INTEGER NOT NULL,
    "packSize" INTEGER NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'CREATED',
    "telegramPaymentChargeId" TEXT,
    "rejectReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),
    "refundedAt" TIMESTAMP(3),

    CONSTRAINT "CreditOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CnpjLookup" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "telegramUserId" BIGINT NOT NULL,
    "cnpj" TEXT NOT NULL,
    "charge" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CnpjLookup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LibraryVideo_botId_position_idx" ON "LibraryVideo"("botId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "LibraryVideo_botId_fileUniqueId_key" ON "LibraryVideo"("botId", "fileUniqueId");

-- CreateIndex
CREATE INDEX "VideoView_botId_telegramUserId_idx" ON "VideoView"("botId", "telegramUserId");

-- CreateIndex
CREATE UNIQUE INDEX "VideoView_botId_telegramUserId_videoId_key" ON "VideoView"("botId", "telegramUserId", "videoId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditOrder_payload_key" ON "CreditOrder"("payload");

-- CreateIndex
CREATE UNIQUE INDEX "CreditOrder_telegramPaymentChargeId_key" ON "CreditOrder"("telegramPaymentChargeId");

-- CreateIndex
CREATE INDEX "CreditOrder_telegramUserId_idx" ON "CreditOrder"("telegramUserId");

-- CreateIndex
CREATE INDEX "CnpjLookup_botId_telegramUserId_idx" ON "CnpjLookup"("botId", "telegramUserId");

-- AddForeignKey
ALTER TABLE "VideoView" ADD CONSTRAINT "VideoView_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "LibraryVideo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
