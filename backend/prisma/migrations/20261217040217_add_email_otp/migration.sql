-- AlterTable
ALTER TABLE "RemediationRequest" ADD COLUMN     "approvalExpiresAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "EmailOtp_expiresAt_idx" ON "EmailOtp"("expiresAt");

-- CreateIndex
CREATE INDEX "Incident_tenantId_detectedAt_idx" ON "Incident"("tenantId", "detectedAt");

-- CreateIndex
CREATE INDEX "RefreshToken_expiresAt_idx" ON "RefreshToken"("expiresAt");
