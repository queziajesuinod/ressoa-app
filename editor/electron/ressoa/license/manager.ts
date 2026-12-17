import type { KeyObject } from "node:crypto";
import { verifyLicense, type LicensePayload } from "./verify";
import type { LicenseStore } from "./store";
import type { LicenseClient } from "./client";

// RESSOA: estado da licença. O processo principal consulta isActive() antes de qualquer canal do
// editor; a tela só mostra o estado (nunca decide sozinha).
// Estados: checking -> active | inactive | misconfigured

const RENEW_INTERVAL_MS = 6 * 60 * 60 * 1000;
const MAX_TIMER_MS = 2 ** 31 - 1;
/** Correções pequenas de relógio são toleradas; atraso maior é tratado como manipulação. */
const CLOCK_TOLERANCE_MS = 60 * 60 * 1000;
/** Grava o "maior horário visto" no máximo a cada hora. */
const SEEN_SAVE_STEP_MS = 60 * 60 * 1000;
/** Respostas do servidor que encerram a licença deste computador na hora. */
export const DEFINITIVE_REJECTIONS = new Set(["invalid_license", "license_too_old", "device_revoked", "token_blocked", "plan_expired"]);

export const MESSAGES = Object.freeze({
  misconfigured: "Esta versão do Ressoa está sem a configuração de licença. Baixe o instalador oficial.",
  needsActivation: "Ative o Ressoa com o token de acesso recebido por e-mail.",
  expiredOffline: "A licença deste computador venceu e não consegui falar com o servidor. Conecte à internet e abra o Ressoa de novo.",
  clockBehind: "A data e a hora deste computador estão atrasadas. Acerte o relógio e abra o Ressoa de novo.",
  badServerLicense: "O servidor devolveu uma licença inválida. Tente de novo ou fale com o suporte.",
  emptyToken: "Cole o token de acesso.",
  deactivateFailed: "Não deu para desativar este computador agora. Verifique a internet e tente de novo em alguns minutos.",
  deactivated: "Este computador foi desativado. Para usar de novo, ative com o token de acesso.",
});

export type LicenseState =
  | { status: "checking" }
  | { status: "inactive" | "misconfigured"; message: string }
  | {
      status: "active";
      planCode: string;
      planName: string;
      limits: { devices: number; publishAccounts: number } | null;
      expiresAt: string;
      paidUntil: string | null;
    };

interface Timers {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (id: unknown) => void;
}

export interface LicenseManagerDeps {
  store: LicenseStore;
  client: LicenseClient;
  publicKey: KeyObject | null;
  getMachineId: () => Promise<string>;
  device: { platform: string; machineName: string; appVersion: string };
  clock?: () => number;
  onChange?: (state: LicenseState) => void;
  timers?: Timers;
}

export interface LicenseManager {
  init(): Promise<LicenseState>;
  activate(accessToken: unknown): Promise<LicenseState>;
  renew(): Promise<LicenseState>;
  deactivate(): Promise<LicenseState>;
  isActive(): boolean;
  stop(): void;
  getState(): LicenseState;
  /** Licença + ID da máquina para chamadas autenticadas ao servidor (só no processo principal). */
  credentials(): { license: string; machineId: string } | null;
}

const defaultTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as NodeJS.Timeout),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (id) => clearInterval(id as NodeJS.Timeout),
};

function errorCode(err: unknown): string | undefined {
  return err && typeof err === "object" && "code" in err && typeof (err as { code: unknown }).code === "string"
    ? (err as { code: string }).code
    : undefined;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function createLicenseManager({
  store, client, publicKey, getMachineId, device, clock = Date.now, onChange = () => {}, timers = defaultTimers,
}: LicenseManagerDeps): LicenseManager {
  let state: LicenseState = Object.freeze({ status: "checking" });
  let license: string | null = null;
  let machineId: string | null = null;
  let seenAt = 0;
  let savedSeenAt = 0;
  let expiryTimer: unknown = null;
  let renewTimer: unknown = null;
  let queue: Promise<unknown> = Promise.resolve();

  // Uma operação por vez (ativar, renovar e desativar mexem na mesma licença).
  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  }

  function setState(next: LicenseState) {
    state = Object.freeze(next);
    onChange(state);
  }

  function setInactive(message: string) {
    if (expiryTimer) timers.clearTimeout(expiryTimer);
    expiryTimer = null;
    setState({ status: "inactive", message });
  }

  function setActive(payload: LicensePayload) {
    setState({
      status: "active",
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

  const clockIsBehind = () => clock() < seenAt - CLOCK_TOLERANCE_MS;

  // Avança o "maior horário visto" e grava de vez em quando (sem bloquear quem chamou).
  function recordSeen(time: number) {
    if (time <= seenAt) return;
    seenAt = time;
    if (license && seenAt - savedSeenAt >= SEEN_SAVE_STEP_MS) {
      savedSeenAt = seenAt;
      store.save({ license, seenAt }).catch(() => {});
    }
  }

  function verifyOwn(candidate: unknown, allowExpired: boolean): LicensePayload | null {
    if (!publicKey) return null;
    const result = verifyLicense(candidate, publicKey, { now: clock(), allowExpired });
    return result.ok && result.payload.mid === machineId ? result.payload : null;
  }

  function checkExpiry() {
    if (state.status !== "active") return;
    if (clockIsBehind()) {
      setInactive(MESSAGES.clockBehind);
      return;
    }
    if (Date.parse(state.expiresAt) <= clock()) {
      setInactive(MESSAGES.expiredOffline);
      void renew(); // tenta recuperar se a internet tiver voltado
      return;
    }
    recordSeen(clock());
  }

  async function acceptFromServer(candidate: unknown) {
    const payload = verifyOwn(candidate, false);
    if (!payload) throw new Error(MESSAGES.badServerLicense);
    license = candidate as string;
    seenAt = Math.max(seenAt, clock(), payload.iat * 1000);
    savedSeenAt = seenAt;
    await store.save({ license, seenAt });
    setActive(payload);
  }

  async function forget(message: string) {
    license = null;
    await store.clear();
    setInactive(message);
  }

  function renew(): Promise<LicenseState> {
    return serial(async () => {
      if (!license) return state;
      try {
        const res = await client.renew({ license, machineId, appVersion: device.appVersion });
        await acceptFromServer(res.license);
        if (clockIsBehind()) setInactive(MESSAGES.clockBehind);
      } catch (err) {
        if (DEFINITIVE_REJECTIONS.has(errorCode(err) ?? "")) {
          await forget(errorMessage(err));
        } else if (!verifyOwn(license, false)) {
          setInactive(MESSAGES.expiredOffline); // sem servidor e sem licença válida
        }
        // offline com licença ainda válida: segue ativo até vencer
      }
      return state;
    });
  }

  async function init(): Promise<LicenseState> {
    if (!publicKey) {
      setState({ status: "misconfigured", message: MESSAGES.misconfigured });
      return state;
    }
    machineId = await getMachineId();
    const stored = await store.load();
    const payload = stored ? verifyOwn(stored.license, true) : null;
    if (!stored || !payload) {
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
        void renew(); // atualiza em segundo plano (plano renovado, bloqueio, limites novos)
      } else {
        await renew();
      }
    }
    renewTimer = timers.setInterval(() => { void renew(); }, RENEW_INTERVAL_MS);
    return state;
  }

  function activate(accessToken: unknown): Promise<LicenseState> {
    return serial(async () => {
      if (typeof accessToken !== "string" || !accessToken.trim()) throw new Error(MESSAGES.emptyToken);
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

  function deactivate(): Promise<LicenseState> {
    return serial(async () => {
      if (license) {
        try {
          await client.deactivate({ license, machineId });
        } catch (err) {
          // Só apaga aqui se o servidor já não reconhece a licença; senão a vaga ficaria presa lá.
          if (!DEFINITIVE_REJECTIONS.has(errorCode(err) ?? "")) throw new Error(MESSAGES.deactivateFailed);
        }
      }
      await forget(MESSAGES.deactivated);
      return state;
    });
  }

  function isActive(): boolean {
    checkExpiry();
    return state.status === "active";
  }

  function stop() {
    if (expiryTimer) timers.clearTimeout(expiryTimer);
    if (renewTimer) timers.clearInterval(renewTimer);
    expiryTimer = null;
    renewTimer = null;
  }

  function credentials() {
    return isActive() && license && machineId ? { license, machineId } : null;
  }

  return Object.freeze({ init, activate, renew, deactivate, isActive, stop, getState: () => state, credentials });
}
