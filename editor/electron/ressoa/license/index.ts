import os from "node:os";
import path from "node:path";
import { app, net, safeStorage } from "electron";
import { apiBaseUrl, licensePublicKeyRaw, localMode } from "../config";
import { parsePublicKey } from "./verify";
import { getMachineId } from "./machineId";
import { createLicenseStore } from "./store";
import { createLicenseClient } from "./client";
import { createLicenseManager, type LicenseManager, type LicenseState } from "./manager";

export type { LicenseState } from "./manager";

// RESSOA: monta o gerenciador de licença com as peças reais do Electron.
// net.fetch usa a pilha de rede do Chromium (respeita proxy do sistema).
export function createAppLicense(onChange: (state: LicenseState) => void): LicenseManager {
  if (localMode()) return createLocalLicense(onChange);
  const userData = app.getPath("userData");
  const baseUrl = apiBaseUrl();
  // Sem URL válida para este build, a licença fica "misconfigured" (publicKey null).
  const publicKey = baseUrl ? parsePublicKey(licensePublicKeyRaw()) : null;

  return createLicenseManager({
    store: createLicenseStore({ file: path.join(userData, "license.dat"), safeStorage }),
    client: createLicenseClient({
      baseUrl: baseUrl || "https://invalid.local",
      fetchImpl: (url, init) => net.fetch(url, init),
    }),
    publicKey,
    getMachineId: () => getMachineId({ fallbackFile: path.join(userData, "machine-id") }),
    device: { platform: process.platform, machineName: os.hostname(), appVersion: app.getVersion() },
    onChange,
  });
}

/** Estado do modo local: sempre ativo, sem token (a assinatura pela web vem depois). */
export const LOCAL_LICENSE_STATE: LicenseState = {
  status: "active", planCode: "local", planName: "Uso local", limits: null, expiresAt: "2099-12-31T00:00:00.000Z", paidUntil: null,
};

/** Licença do modo local: o app abre sem pedir ativação. */
export function createLocalLicense(onChange?: (state: LicenseState) => void): LicenseManager {
  const state = LOCAL_LICENSE_STATE;
  const same = async () => {
    onChange?.(state);
    return state;
  };
  return {
    init: same,
    activate: same,
    renew: same,
    deactivate: same,
    isActive: () => true,
    stop: () => {},
    getState: () => state,
    credentials: () => ({ license: "local", machineId: "local" }),
  };
}
