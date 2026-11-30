import { AppError } from "../middleware/errorHandler.js";

export const SINGLE_COMPANY_ID = 1;

/**
 * Single-company context resolver.
 * Multi-tenant switching (X-Tenant-ID / ?tenant_id) and workforce_user_tenant
 * membership gates have been removed; returns SINGLE_COMPANY_ID (1) for
 * legacy schema compatibility while still requiring an authenticated user.
 */
export async function resolveTenantId(req) {
  if (!req.user) {
    throw new AppError("Authentication required", 401);
  }
  return SINGLE_COMPANY_ID;
}

/**
 * Express middleware to attach req.tenantId (1) for single-company schema compatibility.
 */
export async function attachTenantContext(req, _res, next) {
  try {
    req.tenantId = await resolveTenantId(req);
    next();
  } catch (err) {
    next(err);
  }
}
