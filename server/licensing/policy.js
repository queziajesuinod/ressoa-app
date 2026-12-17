// Regras de acesso do Ressoa Desktop (puras, sem banco), usadas na ativacao e na renovacao.

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MACHINE_ID_PATTERN = /^[a-f0-9]{64}$/;

function readInt(raw, fallback, min, max) {
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

/**
 * @param {Record<string, string|undefined>} [env]
 * @returns {{ offlineGraceDays: number, billingGraceHours: number, renewMaxExpiredDays: number }}
 */
function readPolicyConfig(env = process.env) {
  return Object.freeze({
    // Quanto tempo o app roda sem falar com o servidor.
    offlineGraceDays: readInt(env.LICENSE_OFFLINE_GRACE_DAYS, 7, 1, 30),
    // Folga apos o vencimento do plano, para o webhook da renovacao chegar.
    billingGraceHours: readInt(env.LICENSE_BILLING_GRACE_HOURS, 48, 0, 240),
    // Uma licenca vencida ainda pode ser renovada (sem redigitar o token) por este prazo.
    renewMaxExpiredDays: readInt(env.LICENSE_RENEW_MAX_EXPIRED_DAYS, 90, 1, 365),
  });
}

/**
 * @param {{ status: string, paidUntil: Date }} token
 * @param {number} now ms
 * @param {{ billingGraceHours: number }} config
 * @returns {'active'|'blocked'|'expired'}
 */
function tokenAccessState(token, now, config) {
  if (token.status !== 'active') return 'blocked';
  const accessEnds = new Date(token.paidUntil).getTime() + config.billingGraceHours * HOUR_MS;
  if (!Number.isFinite(accessEnds) || accessEnds <= now) return 'expired';
  return 'active';
}

/**
 * A licenca vence no que vier primeiro: tolerancia offline ou fim do plano (+ folga de cobranca).
 * @returns {Date}
 */
function licenseExpiry({ now, paidUntil, config }) {
  const offlineEnd = now + config.offlineGraceDays * DAY_MS;
  const planEnd = new Date(paidUntil).getTime() + config.billingGraceHours * HOUR_MS;
  return new Date(Math.min(offlineEnd, planEnd));
}

/**
 * @param {{ activeMachineIds: string[], machineId: string, maxDevices: number }} args
 * @returns {{ allowed: true, alreadyActive: boolean } | { allowed: false }}
 */
function deviceSlotDecision({ activeMachineIds, machineId, maxDevices }) {
  if (activeMachineIds.includes(machineId)) return { allowed: true, alreadyActive: true };
  if (activeMachineIds.length >= maxDevices) return { allowed: false };
  return { allowed: true, alreadyActive: false };
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isValidMachineId(value) {
  return typeof value === 'string' && MACHINE_ID_PATTERN.test(value);
}

/**
 * @param {{ exp: number }} payload exp em segundos
 * @param {number} now ms
 * @param {{ renewMaxExpiredDays: number }} config
 */
function isRenewable(payload, now, config) {
  return payload.exp * 1000 + config.renewMaxExpiredDays * DAY_MS > now;
}

/**
 * @returns {object} payload da licenca (sem `v`, que o signLicense coloca)
 */
function buildLicensePayload({ activationId, tokenId, machineId, plan, paidUntil, now, expiresAt }) {
  return {
    lid: activationId,
    tid: tokenId,
    mid: machineId,
    plan: plan.code,
    planName: plan.name,
    lim: { devices: plan.maxDevices, publishAccounts: plan.maxPublishAccounts },
    paidUntil: new Date(paidUntil).toISOString(),
    iat: Math.floor(now / 1000),
    exp: Math.floor(expiresAt.getTime() / 1000),
  };
}

module.exports = {
  readPolicyConfig,
  tokenAccessState,
  licenseExpiry,
  deviceSlotDecision,
  isValidMachineId,
  isRenewable,
  buildLicensePayload,
};
