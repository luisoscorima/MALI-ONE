-- Cola CRM Educación: filtros por asesor / pendientes / orden por último contacto.
CREATE INDEX IF NOT EXISTS "EducacionOpportunity_advisorEmail_closedAt_idx"
  ON "EducacionOpportunity"("advisorEmail", "closedAt");
CREATE INDEX IF NOT EXISTS "EducacionOpportunity_nextActionOwnerEmail_idx"
  ON "EducacionOpportunity"("nextActionOwnerEmail");
CREATE INDEX IF NOT EXISTS "EducacionOpportunity_nextActionType_nextActionAt_idx"
  ON "EducacionOpportunity"("nextActionType", "nextActionAt");
CREATE INDEX IF NOT EXISTS "EducacionOpportunity_paymentReviewPending_closedAt_idx"
  ON "EducacionOpportunity"("paymentReviewPending", "closedAt");
CREATE INDEX IF NOT EXISTS "EducacionOpportunity_lastInteractionAt_idx"
  ON "EducacionOpportunity"("lastInteractionAt");
CREATE INDEX IF NOT EXISTS "EducacionOpportunity_closedAt_stageSlug_idx"
  ON "EducacionOpportunity"("closedAt", "stageSlug");

