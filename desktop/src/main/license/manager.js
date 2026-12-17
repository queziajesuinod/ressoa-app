const { verifyLicense } = require('./verify');

// Estado da licenca do app. O processo principal consulta isActive() antes de qualquer
// funcao do Ressoa; a tela so mostra o estado (nunca decide sozinha).
//
// Estados: checking -> active | inactive | misconfigured

const RENEW_INTERVAL_MS = 6 * 60 * 60 * 1000;
const MAX_TIMER_MS = 2 ** 31 - 1;
// Relogio pode ter pequenas correcoes (NTP, fuso); atraso maior que isto e tratado como manipulacao.
const CLOCK_TOLERANCE_MS = 60 * 60 * 1000;
// Grava o "maior horario visto" no maximo a cada hora.
const SEEN_SAVE_STEP_MS = 60 * 60 * 1000;
// Respostas do servidor que encerram a licenca deste computador na hora.
const DEFINITIVE_REJECTIONS = new Set(['invalid_license', 'license_too_old', 'device_revoked', 'token_blocked', 'plan_expired']);

const MESSAGES = Object.freeze({
  misconfigured: 'Esta versão do Ressoa está sem a configuração de licença. Baixe o instalador oficial.',
  needsActivation: 'Ative o Ressoa com o token de acesso recebido por e-mail.',
  expiredOffline: 'A licença deste computador venceu e não consegui falar com o servidor. Conecte à internet e abra o Ressoa de novo.',
  clockBehind: 'A data e a hora deste computador estão atrasadas. Acerte o relógio e abra o Ressoa de novo.',
  badServerLicense: 'O servidor devolveu uma licença inválida. Tente de novo ou fale com o suporte.',
  emptyToken: 'Cole o token de acesso.',
  deactivateFailed: 'Não deu para desativar este computador agora. Verifique a internet e tente de novo em alguns minutos.',
  deactivated: 'Este computador foi desativado. Para usar de novo, ative com o token de acesso.',
});

/**
 * @param {{
 *   store: { load(): Promise<{license: string, seenAt: number}|null>, save(r: {license: string, seenAt: number}): Promise<void>, clear(): Promise<void> },
 *   client: { activate(b: object): Promise<any>, renew(b: object): Promise<any>, deactivate(b: object): Promise<any> },
 *   publicKey: import('crypto').KeyObject|null,
 *   getMachineId: () => Promise<string>,
 *   device: { platform: string, machineName: string, appVersion: string },
 *   clock?: () => number,
 *   onChange?: (state: object) => void,
 *   timers?: { setTimeout: Function, clearTimeout: Function, setInterval: Function, clearInterval: Function },
 * }} deps
 */
function createLicenseManager({
  store, client, publicKey, getMachineId, device, clock = Date.now, onChange = () => {}, timers = globalThis,
}) {
  let state = Object.freeze({ status: 'checking' });
  let license = null;
  let machineId = null;
  let seenAt = 0; // maior horario ja visto (relogio local ou emissao da licenca)
  let savedSeenAt = 0;
  let expiryTimer = null;
  let renewTimer = null;
  let queue = Promise.resolve();

  // Uma operacao por vez (ativar, renovar e desativar mexem na mesma licenca).
  function serial(fn) {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  }

  function setState(next) {
    state = Object.freeze(next);
    onChange(state);
  }

  function setInactive(message) {
    if (expiryTimer) timers.clearTimeout(expiryTimer);
    expiryTimer = null;
    setState({ status: 'inactive', message });
  }

  function setActive(payload) {
    setState({
      status: 'active',
      planCode: payload.plan,
      planName: payload.planName || payload.plan,
      limits: payload.lim || null,
      expiresAt: new Date(payload.exp * 1000).toISOString(),
      paidUntil: payload.paidUntil || null,
    });
    if (expiryTimer) timers.clearTimeout(expiryTimer);
    const ms = Math.min(Math.max(payload.exp * 1000 - clock(), 0) + 1000, MAX_TIMER_MS);
    expiryTimer = timers.setTimeout(checkExpiry, ms);
  }

  function clockIsBehind() {
    return clock() < seenAt - CLOCK_TOLERANCE_MS;
  }

  // Avanca o "maior horario visto" e grava de vez em quando (sem bloquear quem chamou).
  function recordSeen(time) {
    if (time <= seenAt) return;
    seenAt = time;
    if (license && seenAt - savedSeenAt >= SEEN_SAVE_STEP_MS) {
      savedSeenAt = seenAt;
      store.save({ license, seenAt }).catch(() => {});
    }
  }

  function verifyOwn(candidate, { allowExpired }) {
    const result = verifyLicense(candidate, publicKey, { now: clock(), allowExpired });
    return result.ok && result.payload.mid === machineId ? result.payload : null;
  }

  function checkExpiry() {
    if (state.status !== 'active') return;
    if (clockIsBehind()) {
      setInactive(MESSAGES.clockBehind);
      return;
    }
    if (Date.parse(state.expiresAt) <= clock()) {
      setInactive(MESSAGES.expiredOffline);
      renew(); // tenta recuperar se a internet tiver voltado
      return;
    }
    recordSeen(clock());
  }

  async function acceptFromServer(candidate) {
    const payload = verifyOwn(candidate, { allowExpired: false });
    if (!payload) throw new Error(MESSAGES.badServerLicense);
    license = candidate;
    seenAt = Math.max(seenAt, clock(), payload.iat * 1000);
    savedSeenAt = seenAt;
    await store.save({ license, seenAt });
    setActive(payload);
  }

  async function forget(message) {
    license = null;
    await store.clear();
    setInactive(message);
  }

  function renew() {
    return serial(async () => {
      if (!license) return state;
      try {
        const res = await client.renew({ license, machineId, appVersion: device.appVersion });
        await acceptFromServer(res.license);
        if (clockIsBehind()) setInactive(MESSAGES.clockBehind);
      } catch (err) {
        if (DEFINITIVE_REJECTIONS.has(err.code)) {
          await forget(err.message);
        } else if (!verifyOwn(license, { allowExpired: false })) {
          setInactive(MESSAGES.expiredOffline); // sem servidor e sem licenca valida
        }
        // offline com licenca ainda valida: segue ativo ate vencer
      }
      return state;
    });
  }

  async function init() {
    if (!publicKey) {
      setState({ status: 'misconfigured', message: MESSAGES.misconfigured });
      return state;
    }
    machineId = await getMachineId();
    const stored = await store.load();
    const payload = stored ? verifyOwn(stored.license, { allowExpired: true }) : null;
    if (!payload) {
      if (stored) await store.clear();
      setInactive(MESSAGES.needsActivation);
    } else {
      license = stored.license;
      seenAt = Math.max(stored.seenAt || 0, payload.iat * 1000);
      savedSeenAt = seenAt;
      if (clockIsBehind()) {
        setInactive(MESSAGES.clockBehind);
      } else if (payload.exp * 1000 > clock()) {
        setActive(payload);
        recordSeen(clock());
        renew(); // atualiza em segundo plano (plano renovado, bloqueio, limites novos)
      } else {
        await renew();
      }
    }
    renewTimer = timers.setInterval(() => { renew(); }, RENEW_INTERVAL_MS);
    return state;
  }

  function activate(accessToken) {
    return serial(async () => {
      if (typeof accessToken !== 'string' || !accessToken.trim()) throw new Error(MESSAGES.emptyToken);
      if (!publicKey) throw new Error(MESSAGES.misconfigured);
      const res = await client.activate({
        accessToken: accessToken.trim(),
        machineId,
        machineName: device.machineName,
        platform: device.platform,
        appVersion: device.appVersion,
      });
      await acceptFromServer(res.license);
      if (clockIsBehind()) setInactive(MESSAGES.clockBehind);
      return state;
    });
  }

  function deactivate() {
    return serial(async () => {
      if (license) {
        try {
          await client.deactivate({ license, machineId });
        } catch (err) {
          // So apaga aqui se o servidor ja nao reconhece a licenca; senao a vaga ficaria presa la.
          if (!DEFINITIVE_REJECTIONS.has(err.code)) throw new Error(MESSAGES.deactivateFailed);
        }
      }
      await forget(MESSAGES.deactivated);
      return state;
    });
  }

  function isActive() {
    checkExpiry();
    return state.status === 'active';
  }

  function stop() {
    if (expiryTimer) timers.clearTimeout(expiryTimer);
    if (renewTimer) timers.clearInterval(renewTimer);
    expiryTimer = null;
    renewTimer = null;
  }

  return Object.freeze({
    init, activate, renew, deactivate, isActive, stop, getState: () => state,
  });
}

module.exports = { createLicenseManager, DEFINITIVE_REJECTIONS, MESSAGES };
