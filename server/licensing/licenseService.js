const { normalizeAccessToken, hashAccessToken } = require('./accessToken');
const { signLicense, verifyLicense } = require('./license');
const {
  tokenAccessState,
  licenseExpiry,
  deviceSlotDecision,
  isValidMachineId,
  isRenewable,
  buildLicensePayload,
} = require('./policy');

// Ativacao, renovacao e desativacao da licenca do Ressoa Desktop.
// Independe do banco: recebe um `repo` (ver sequelizeRepository.js) — os testes usam um em memoria.

class LicenseError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'LicenseError';
    this.status = status;
    this.code = code;
  }
}

const MESSAGES = Object.freeze({
  invalidToken: 'Token de acesso inválido. Confira o código recebido por e-mail.',
  invalidMachine: 'Não foi possível identificar este computador. Reinstale o Ressoa ou fale com o suporte.',
  blocked: 'Este token de acesso foi bloqueado. Fale com o suporte.',
  expired: 'O plano deste token venceu. Renove o plano para continuar usando o Ressoa.',
  invalidLicense: 'A licença deste computador não é válida. Ative novamente com o seu token de acesso.',
  licenseTooOld: 'Faz muito tempo que este computador não se conecta. Ative novamente com o seu token de acesso.',
  deviceRevoked: 'Este computador foi desativado. Ative novamente com o seu token de acesso.',
});

const PLATFORMS = new Set(['win32', 'darwin', 'linux']);
const APP_VERSION_PATTERN = /^[0-9A-Za-z.+-]{1,40}$/;
const MAX_MACHINE_NAME = 120;
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g; // eslint-disable-line no-control-regex

function sanitizeDeviceMeta({ machineName, platform, appVersion }) {
  return {
    // Vem do cliente: sem caracteres de controle (evita sequencias ANSI no terminal do admin).
    machineName: typeof machineName === 'string'
      ? machineName.replace(CONTROL_CHARS, '').trim().slice(0, MAX_MACHINE_NAME) || null
      : null,
    platform: PLATFORMS.has(platform) ? platform : null,
    appVersion: typeof appVersion === 'string' && APP_VERSION_PATTERN.test(appVersion) ? appVersion : null,
  };
}

function assertTokenUsable(token, now, config) {
  const state = tokenAccessState(token, now, config);
  if (state === 'blocked') throw new LicenseError(403, 'token_blocked', MESSAGES.blocked);
  if (state === 'expired') throw new LicenseError(403, 'plan_expired', MESSAGES.expired);
}

function deviceLimitMessage(maxDevices) {
  const label = maxDevices === 1 ? '1 computador' : `${maxDevices} computadores`;
  return `Este plano permite ${label} e todos já estão em uso. Desative o Ressoa em outro computador ou fale com o suporte.`;
}

/**
 * @param {{
 *   repo: object,
 *   keys: { privateKey: import('crypto').KeyObject, publicKey: import('crypto').KeyObject },
 *   config: { offlineGraceDays: number, billingGraceHours: number, renewMaxExpiredDays: number },
 *   clock?: () => number,
 * }} deps
 */
function createLicenseService({ repo, keys, config, clock = () => Date.now() }) {
  function issue({ token, plan, activation, now }) {
    const expiresAt = licenseExpiry({ now, paidUntil: token.paidUntil, config });
    const payload = buildLicensePayload({
      activationId: activation.id,
      tokenId: token.id,
      machineId: activation.machineId,
      plan,
      paidUntil: token.paidUntil,
      now,
      expiresAt,
    });
    return {
      license: signLicense(payload, keys.privateKey),
      expiresAt: expiresAt.toISOString(),
      paidUntil: payload.paidUntil,
      plan: { code: plan.code, name: plan.name, limits: payload.lim },
    };
  }

  function verifyForMachine(license, machineId) {
    if (!isValidMachineId(machineId)) throw new LicenseError(400, 'invalid_machine', MESSAGES.invalidMachine);
    const result = verifyLicense(license, keys.publicKey, { now: clock(), allowExpired: true });
    if (!result.ok || result.payload.mid !== machineId) {
      throw new LicenseError(401, 'invalid_license', MESSAGES.invalidLicense);
    }
    return result.payload;
  }

  async function activate({ accessToken, machineId, machineName, platform, appVersion }) {
    const normalized = normalizeAccessToken(accessToken);
    if (!normalized) throw new LicenseError(400, 'invalid_token', MESSAGES.invalidToken);
    if (!isValidMachineId(machineId)) throw new LicenseError(400, 'invalid_machine', MESSAGES.invalidMachine);
    const meta = sanitizeDeviceMeta({ machineName, platform, appVersion });

    return repo.withTransaction(async (tx) => {
      // Trava o token: duas ativacoes simultaneas nao passam do limite de computadores.
      const token = await repo.findTokenByHashForUpdate(hashAccessToken(normalized), tx);
      if (!token) throw new LicenseError(403, 'invalid_token', MESSAGES.invalidToken);
      const now = clock();
      assertTokenUsable(token, now, config);

      const plan = await repo.findPlanById(token.planId, tx);
      const actives = await repo.listActiveActivations(token.id, tx);
      const decision = deviceSlotDecision({
        activeMachineIds: actives.map((a) => a.machineId),
        machineId,
        maxDevices: plan.maxDevices,
      });
      if (!decision.allowed) throw new LicenseError(409, 'device_limit', deviceLimitMessage(plan.maxDevices));

      const activation = await repo.upsertActiveActivation(
        { accessTokenId: token.id, machineId, ...meta, lastSeenAt: new Date(now) },
        tx
      );
      return issue({ token, plan, activation, now });
    });
  }

  async function renew({ license, machineId, appVersion }) {
    const payload = verifyForMachine(license, machineId);
    if (!isRenewable(payload, clock(), config)) throw new LicenseError(401, 'license_too_old', MESSAGES.licenseTooOld);

    return repo.withTransaction(async (tx) => {
      const activation = await repo.findActivationById(payload.lid, tx);
      const sameDevice = activation
        && activation.status === 'active'
        && activation.accessTokenId === payload.tid
        && activation.machineId === machineId;
      if (!sameDevice) throw new LicenseError(403, 'device_revoked', MESSAGES.deviceRevoked);

      const token = await repo.findTokenById(activation.accessTokenId, tx);
      if (!token) throw new LicenseError(403, 'device_revoked', MESSAGES.deviceRevoked); // token apagado: trata como desativado
      const now = clock();
      assertTokenUsable(token, now, config);
      const plan = await repo.findPlanById(token.planId, tx);
      const meta = sanitizeDeviceMeta({ appVersion });
      await repo.touchActivation(activation.id, { lastSeenAt: new Date(now), appVersion: meta.appVersion }, tx);
      return issue({ token, plan, activation, now });
    });
  }

  /**
   * Autoriza uma chamada do app (ex.: IA): licença válida e DENTRO do prazo, deste computador,
   * ativação ainda ativa e token em dia. Usado a cada pedido — bloqueio vale na hora.
   * @returns {Promise<{ tokenId: string, activationId: string, planCode: string }>}
   */
  async function authorize({ license, machineId }) {
    if (!isValidMachineId(machineId)) throw new LicenseError(401, 'invalid_license', MESSAGES.invalidLicense);
    const result = verifyLicense(license, keys.publicKey, { now: clock() });
    if (!result.ok || result.payload.mid !== machineId) {
      throw new LicenseError(401, 'invalid_license', MESSAGES.invalidLicense);
    }
    const { payload } = result;
    return repo.withTransaction(async (tx) => {
      const activation = await repo.findActivationById(payload.lid, tx);
      const sameDevice = activation
        && activation.status === 'active'
        && activation.accessTokenId === payload.tid
        && activation.machineId === machineId;
      if (!sameDevice) throw new LicenseError(403, 'device_revoked', MESSAGES.deviceRevoked);
      const token = await repo.findTokenById(activation.accessTokenId, tx);
      if (!token) throw new LicenseError(403, 'device_revoked', MESSAGES.deviceRevoked); // token apagado: trata como desativado
      assertTokenUsable(token, clock(), config);
      return { tokenId: token.id, activationId: activation.id, planCode: payload.plan };
    });
  }

  async function deactivate({ license, machineId }) {
    const payload = verifyForMachine(license, machineId);
    await repo.revokeActivation({ activationId: payload.lid, accessTokenId: payload.tid, machineId });
    return { deactivated: true };
  }

  return Object.freeze({ activate, renew, deactivate, authorize });
}

module.exports = { createLicenseService, LicenseError, sanitizeDeviceMeta };
