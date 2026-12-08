-- CreateEnum
CREATE TYPE "BotModule" AS ENUM ('VIDEOS', 'AFILIADOS', 'CONSULTAS');

-- CreateEnum
CREATE TYPE "BotEnvironment" AS ENUM ('TEST', 'PRODUCTION');

-- CreateEnum
CREATE TYPE "BotStatus" AS ENUM ('NOT_CONNECTED', 'CONNECTED', 'PAUSED', 'ERROR');

-- CreateEnum
CREATE TYPE "DestinationKind" AS ENUM ('TEST', 'FREE', 'VIP', 'AFFILIATE');

-- CreateEnum
CREATE TYPE "BatchStatus" AS ENUM ('PREVIEW', 'APPROVED', 'REJECTED', 'PAUSED');

-- CreateEnum
CREATE TYPE "VideoStatus" AS ENUM ('INVALID', 'DUPLICATE', 'PENDING_REVIEW', 'APPROVED', 'PAUSED', 'REJECTED', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "VideoTier" AS ENUM ('FREE', 'VIP');

-- CreateEnum
CREATE TYPE "PostStatus" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'UNCERTAIN', 'FAILED', 'CANCELLED', 'SIMULATED');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('CREATED', 'PRECHECKOUT_OK', 'PAID', 'REFUNDED', 'REJECTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "PassStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "OutboxStatus" AS ENUM ('PENDING', 'SENT', 'SIMULATED', 'FAILED');

-- CreateEnum
CREATE TYPE "AffiliateStatus" AS ENUM ('INVALID', 'DUPLICATE', 'PENDING_REVIEW', 'APPROVED', 'SCHEDULED', 'PAUSED', 'SENT', 'SIMULATED', 'UNCERTAIN', 'FAILED');

-- CreateTable
CREATE TABLE "AdminUser" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminSession" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "userAgent" TEXT,

    CONSTRAINT "AdminSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PasswordResetToken" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginAttempt" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "success" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target" TEXT,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bot" (
    "id" TEXT NOT NULL,
    "module" "BotModule" NOT NULL,
    "name" TEXT NOT NULL,
    "username" TEXT,
    "telegramBotId" TEXT,
    "environment" "BotEnvironment" NOT NULL DEFAULT 'TEST',
    "tokenEncrypted" TEXT,
    "webhookSecret" TEXT,
    "status" "BotStatus" NOT NULL DEFAULT 'NOT_CONNECTED',
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "lastCheckAt" TIMESTAMP(3),
    "lastError" TEXT,
    "settings" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Bot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Destination" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "kind" "DestinationKind" NOT NULL,
    "chatId" TEXT NOT NULL,
    "title" TEXT,
    "chatType" TEXT,
    "authorized" BOOLEAN NOT NULL DEFAULT false,
    "permissions" JSONB,
    "verifiedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Destination_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BotCheck" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "summary" TEXT NOT NULL,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BotCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcessedUpdate" (
    "botId" TEXT NOT NULL,
    "updateId" BIGINT NOT NULL,
    "kind" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcessedUpdate_pkey" PRIMARY KEY ("botId","updateId")
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceRef" TEXT,
    "label" TEXT NOT NULL,
    "status" "BatchStatus" NOT NULL DEFAULT 'PREVIEW',
    "commercialAttested" BOOLEAN NOT NULL DEFAULT false,
    "commercialAttestedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3),

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Video" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "sourceFileId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mimeType" TEXT,
    "sizeBytes" BIGINT,
    "md5" TEXT,
    "durationSec" INTEGER,
    "canDownload" BOOLEAN NOT NULL DEFAULT false,
    "commercialLicense" BOOLEAN NOT NULL DEFAULT false,
    "status" "VideoStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "issues" JSONB,
    "tier" "VideoTier" NOT NULL DEFAULT 'VIP',
    "position" INTEGER,
    "freeSlot" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Video_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduledPost" (
    "id" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    "destinationId" TEXT NOT NULL,
    "slotAt" TIMESTAMP(3),
    "status" "PostStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "claimedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "telegramMessageId" TEXT,
    "error" TEXT,
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScheduledPost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VipPlan" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "priceStars" INTEGER,
    "durationDays" INTEGER NOT NULL DEFAULT 30,
    "title" TEXT NOT NULL DEFAULT 'Passe VIP — 30 dias',
    "description" TEXT NOT NULL DEFAULT 'Acesso ao grupo VIP por 30 dias. Sem renovação automática.',
    "supportText" TEXT NOT NULL DEFAULT 'Suporte de pagamento: responda esta conversa com /suporte e o número do pedido.',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VipPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VipOrder" (
    "id" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "telegramUserId" BIGINT NOT NULL,
    "botId" TEXT NOT NULL,
    "environment" "BotEnvironment" NOT NULL,
    "amountStars" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'XTR',
    "durationDays" INTEGER NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'CREATED',
    "telegramPaymentChargeId" TEXT,
    "providerPaymentChargeId" TEXT,
    "rejectReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),
    "refundedAt" TIMESTAMP(3),

    CONSTRAINT "VipOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VipGrant" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "telegramUserId" BIGINT NOT NULL,
    "days" INTEGER NOT NULL,
    "fromDate" TIMESTAMP(3) NOT NULL,
    "toDate" TIMESTAMP(3) NOT NULL,
    "reversedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VipGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VipPass" (
    "telegramUserId" BIGINT NOT NULL,
    "botId" TEXT NOT NULL,
    "environment" "BotEnvironment" NOT NULL,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "status" "PassStatus" NOT NULL DEFAULT 'ACTIVE',
    "accessRemovedAt" TIMESTAMP(3),
    "joinedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VipPass_pkey" PRIMARY KEY ("telegramUserId")
);

-- CreateTable
CREATE TABLE "InviteLink" (
    "id" TEXT NOT NULL,
    "telegramUserId" BIGINT NOT NULL,
    "orderId" TEXT NOT NULL,
    "destinationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "link" TEXT,
    "simulated" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InviteLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JoinDecision" (
    "id" TEXT NOT NULL,
    "telegramUserId" BIGINT NOT NULL,
    "chatId" TEXT NOT NULL,
    "inviteName" TEXT,
    "approved" BOOLEAN NOT NULL,
    "reason" TEXT NOT NULL,
    "simulated" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JoinDecision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Outbox" (
    "id" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "telegramUserId" BIGINT NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "status" "OutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "Outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AllowedDomain" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "domain" TEXT NOT NULL,

    CONSTRAINT "AllowedDomain_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AffiliateLink" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "destinationId" TEXT,
    "url" TEXT NOT NULL,
    "normalizedUrl" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "priceText" TEXT,
    "priceConfirmedAt" TIMESTAMP(3),
    "status" "AffiliateStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "issues" JSONB,
    "scheduledAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "messageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AffiliateLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HolderAccount" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HolderAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HolderRecord" (
    "id" TEXT NOT NULL,
    "holderId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HolderRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobLock" (
    "name" TEXT NOT NULL,
    "lockedAt" TIMESTAMP(3) NOT NULL,
    "lockedBy" TEXT NOT NULL,

    CONSTRAINT "JobLock_pkey" PRIMARY KEY ("name")
);

-- CreateIndex
CREATE UNIQUE INDEX "AdminUser_email_key" ON "AdminUser"("email");

-- CreateIndex
CREATE UNIQUE INDEX "AdminSession_tokenHash_key" ON "AdminSession"("tokenHash");

-- CreateIndex
CREATE INDEX "AdminSession_userId_idx" ON "AdminSession"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");

-- CreateIndex
CREATE INDEX "LoginAttempt_key_createdAt_idx" ON "LoginAttempt"("key", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Destination_botId_kind_chatId_key" ON "Destination"("botId", "kind", "chatId");

-- CreateIndex
CREATE INDEX "BotCheck_botId_createdAt_idx" ON "BotCheck"("botId", "createdAt");

-- CreateIndex
CREATE INDEX "Video_botId_status_idx" ON "Video"("botId", "status");

-- CreateIndex
CREATE INDEX "Video_botId_md5_idx" ON "Video"("botId", "md5");

-- CreateIndex
CREATE INDEX "ScheduledPost_status_slotAt_idx" ON "ScheduledPost"("status", "slotAt");

-- CreateIndex
CREATE INDEX "ScheduledPost_destinationId_slotAt_idx" ON "ScheduledPost"("destinationId", "slotAt");

-- CreateIndex
CREATE UNIQUE INDEX "ScheduledPost_videoId_destinationId_key" ON "ScheduledPost"("videoId", "destinationId");

-- CreateIndex
CREATE UNIQUE INDEX "VipOrder_payload_key" ON "VipOrder"("payload");

-- CreateIndex
CREATE UNIQUE INDEX "VipOrder_telegramPaymentChargeId_key" ON "VipOrder"("telegramPaymentChargeId");

-- CreateIndex
CREATE INDEX "VipOrder_telegramUserId_idx" ON "VipOrder"("telegramUserId");

-- CreateIndex
CREATE UNIQUE INDEX "VipGrant_orderId_key" ON "VipGrant"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "InviteLink_orderId_key" ON "InviteLink"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "Outbox_dedupeKey_key" ON "Outbox"("dedupeKey");

-- CreateIndex
CREATE INDEX "Outbox_status_idx" ON "Outbox"("status");

-- CreateIndex
CREATE UNIQUE INDEX "AllowedDomain_botId_domain_key" ON "AllowedDomain"("botId", "domain");

-- CreateIndex
CREATE UNIQUE INDEX "AffiliateLink_botId_normalizedUrl_key" ON "AffiliateLink"("botId", "normalizedUrl");

-- CreateIndex
CREATE INDEX "HolderRecord_holderId_idx" ON "HolderRecord"("holderId");

-- AddForeignKey
ALTER TABLE "AdminSession" ADD CONSTRAINT "AdminSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Destination" ADD CONSTRAINT "Destination_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BotCheck" ADD CONSTRAINT "BotCheck_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessedUpdate" ADD CONSTRAINT "ProcessedUpdate_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Video" ADD CONSTRAINT "Video_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Video" ADD CONSTRAINT "Video_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduledPost" ADD CONSTRAINT "ScheduledPost_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduledPost" ADD CONSTRAINT "ScheduledPost_destinationId_fkey" FOREIGN KEY ("destinationId") REFERENCES "Destination"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VipGrant" ADD CONSTRAINT "VipGrant_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "VipOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AllowedDomain" ADD CONSTRAINT "AllowedDomain_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AffiliateLink" ADD CONSTRAINT "AffiliateLink_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AffiliateLink" ADD CONSTRAINT "AffiliateLink_destinationId_fkey" FOREIGN KEY ("destinationId") REFERENCES "Destination"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HolderRecord" ADD CONSTRAINT "HolderRecord_holderId_fkey" FOREIGN KEY ("holderId") REFERENCES "HolderAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
