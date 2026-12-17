// RESSOA: licença por token no editor (fork do ReaCut).
import { describe, expect, it, afterEach } from "vitest";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { parsePublicKey, verifyLicense } from "../electron/ressoa/license/verify";
import { getMachineId, hashMachineId, parseMacPlatformUuid, parseWindowsMachineGuid } from "../electron/ressoa/license/machineId";
import { createLicenseStore, type LicenseRecord } from "../electron/ressoa/license/store";
import { createLicenseClient } from "../electron/ressoa/license/client";
import { createLicenseManager, MESSAGES, type LicenseState } from "../electron/ressoa/license/manager";

const NOW = Date.UTC(2026, 11, 16, 12, 0, 0);
const DAY = 24 * 3600 * 1000;
const MID = "a".repeat(64);
const keys = generateKeyPairSync("ed25519");
const PUBLIC_PEM = keys.publicKey.export({ type: "spki", format: "pem" }).toString();
const PUBLIC_KEY = parsePublicKey(PUBLIC_PEM)!;

function signPayload(payload: Record<string, unknown>, privateKey = keys.privateKey) {
  const body = Buffer.from(JSON.stringify({ v: 1, ...payload }));
  return `${body.toString("base64url")}.${sign(null, body, privateKey).toString("base64url")}`;
}

function licenseFor({ mid = MID, expMs = NOW + 7 * DAY } = {}) {
  return signPayload({
    lid: "l", tid: "t", mid, plan: "pro", planName: "Pro", lim: { devices: 2, publishAccounts: 3 },
    paidUntil: new Date(NOW + 30 * DAY).toISOString(), iat: NOW / 1000, exp: Math.floor(expMs / 1000),
  });
}

const tmpFile = (name: string) => path.join(mkdtempSync(path.join(os.tmpdir(), "ressoa-lic-")), name);

function memoryStore(initial: string | null = null, seenAt = 0) {
  let value: LicenseRecord | null = initial ? { license: initial, seenAt } : null;
  return {
    load: async () => value,
    save: async (v: LicenseRecord) => { value = v; },
    clear: async () => { value = null; },
    peek: () => value?.license ?? null,
    peekSeenAt: () => value?.seenAt ?? null,
  };
}

const noTimers = { setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {} };
const failWith = (code: string, message = code) => async () => { throw Object.assign(new Error(message), { code }); };
const okLicense = async () => ({ license: licenseFor() });

function managerWith({ store = memoryStore(), client = {}, key = PUBLIC_KEY as typeof PUBLIC_KEY | null, clock = () => NOW }: {
  store?: ReturnType<typeof memoryStore>; client?: Record<string, unknown>; key?: typeof PUBLIC_KEY | null; clock?: () => number;
} = {}) {
  const manager = createLicenseManager({
    store,
    client: client as never,
    publicKey: key,
    getMachineId: async () => MID,
    device: { platform: "win32", machineName: "PC", appVersion: "0.9.1" },
    clock,
    timers: noTimers,
  });
  return { manager, store };
}

describe("verify", () => {
  it("accepts PEM, escaped PEM and base64; rejects garbage and non-Ed25519", () => {
    expect(parsePublicKey(PUBLIC_PEM.replace(/\n/g, "\\n"))).toBeTruthy();
    expect(parsePublicKey(Buffer.from(PUBLIC_PEM).toString("base64"))).toBeTruthy();
    expect(parsePublicKey("lixo")).toBeNull();
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey.export({ type: "spki", format: "pem" }).toString();
    expect(parsePublicKey(rsa)).toBeNull();
  });

  it("checks signature and expiry", () => {
    expect(verifyLicense(licenseFor(), PUBLIC_KEY, { now: NOW }).ok).toBe(true);
    expect(verifyLicense(licenseFor({ expMs: NOW - 1 }), PUBLIC_KEY, { now: NOW })).toEqual({ ok: false, reason: "expired" });
    const other = generateKeyPairSync("ed25519").privateKey;
    expect(verifyLicense(signPayload({ mid: MID, iat: 0, exp: NOW / 1000 + 9 }, other), PUBLIC_KEY, { now: NOW })).toEqual({ ok: false, reason: "bad_signature" });
    for (const bad of [null, "", "x", "a.b.c"]) expect(verifyLicense(bad, PUBLIC_KEY, { now: NOW }).ok).toBe(false);
  });
});

describe("machine id", () => {
  it("parses Windows and macOS ids and hashes them", () => {
    expect(parseWindowsMachineGuid("    MachineGuid    REG_SZ    3f2504e0-4f89-11d3-9a0c-0305e82c3301\r\n")).toBe("3f2504e0-4f89-11d3-9a0c-0305e82c3301");
    expect(parseMacPlatformUuid('"IOPlatformUUID" = "564D1F2B-0B2C-4E9A-9E4D-1A2B3C4D5E6F"')).toBe("564D1F2B-0B2C-4E9A-9E4D-1A2B3C4D5E6F");
    expect(hashMachineId(" ABC ")).toBe(hashMachineId("abc"));
  });

  it("falls back to a persisted random id", async () => {
    const fallbackFile = tmpFile("machine-id");
    const a = await getMachineId({ platform: "unknown-os", fallbackFile });
    expect(a).toMatch(/^[a-f0-9]{64}$/);
    expect(await getMachineId({ platform: "unknown-os", fallbackFile })).toBe(a);
  });
});

describe("store", () => {
  const xorVault = (available = true) => ({
    isEncryptionAvailable: () => available,
    encryptString: (s: string) => Buffer.from([...Buffer.from(s)].map((b) => b ^ 0x5a)),
    decryptString: (b: Buffer) => Buffer.from([...b].map((x) => x ^ 0x5a)).toString(),
  });

  it("saves encrypted, loads, clears and ignores corrupt files", async () => {
    const file = tmpFile("license.dat");
    const store = createLicenseStore({ file, safeStorage: xorVault() });
    await store.save({ license: "LIC.SIG", seenAt: 5 });
    expect(readFileSync(file, "utf8").startsWith("enc1:")).toBe(true);
    expect(readFileSync(file, "utf8")).not.toContain("LIC.SIG");
    expect(await store.load()).toEqual({ license: "LIC.SIG", seenAt: 5 });
    writeFileSync(file, "enc1:@@@");
    expect(await store.load()).toBeNull();
    await store.clear();
    expect(await store.load()).toBeNull();
  });
});

describe("client", () => {
  it("maps server errors and network failures", async () => {
    const blocked = createLicenseClient({
      baseUrl: "http://localhost:3010",
      fetchImpl: async () => new Response(JSON.stringify({ error: "Bloqueado", code: "token_blocked" }), { status: 403 }),
    });
    await expect(blocked.renew({})).rejects.toMatchObject({ code: "token_blocked", message: "Bloqueado" });
    const offline = createLicenseClient({ baseUrl: "http://localhost:3010", fetchImpl: async () => { throw new TypeError("fetch failed"); } });
    await expect(offline.activate({})).rejects.toMatchObject({ code: "offline" });
  });
});

describe("manager", () => {
  it("is misconfigured without public key", async () => {
    const { manager } = managerWith({ key: null });
    expect((await manager.init()).status).toBe("misconfigured");
    await expect(manager.activate("RSSA-0000-0000-0000-0000")).rejects.toThrow(/configuração de licença/);
  });

  it("activates, stores and reports the plan", async () => {
    const sent: unknown[] = [];
    const { manager, store } = managerWith({ client: { activate: async (b: unknown) => { sent.push(b); return { license: licenseFor() }; } } });
    await manager.init();
    const state = (await manager.activate(" RSSA-0000-0000-0000-0000 ")) as Extract<LicenseState, { status: "active" }>;
    expect(state.status).toBe("active");
    expect(state.planName).toBe("Pro");
    expect(store.peek()).toBeTruthy();
    expect(sent[0]).toEqual({ accessToken: "RSSA-0000-0000-0000-0000", machineId: MID, machineName: "PC", platform: "win32", appVersion: "0.9.1" });
  });

  it("rejects a server license for another machine", async () => {
    const { manager, store } = managerWith({ client: { activate: async () => ({ license: licenseFor({ mid: "b".repeat(64) }) }) } });
    await manager.init();
    await expect(manager.activate("RSSA-0000-0000-0000-0000")).rejects.toThrow();
    expect(store.peek()).toBeNull();
  });

  it("stays active offline, drops on block, renews an expired one online", async () => {
    const offline = managerWith({ store: memoryStore(licenseFor()), client: { renew: failWith("offline") } });
    expect((await offline.manager.init()).status).toBe("active");

    const blocked = managerWith({ store: memoryStore(licenseFor()), client: { renew: failWith("token_blocked", "Bloqueado.") } });
    await blocked.manager.init();
    expect(await blocked.manager.renew()).toEqual({ status: "inactive", message: "Bloqueado." });
    expect(blocked.store.peek()).toBeNull();

    const expired = managerWith({ store: memoryStore(licenseFor({ expMs: NOW - DAY })), client: { renew: okLicense } });
    expect((await expired.manager.init()).status).toBe("active");
  });

  it("detects the clock set back (at start and while running)", async () => {
    const behind = managerWith({ store: memoryStore(licenseFor(), NOW + 3 * DAY), client: { renew: failWith("offline") } });
    expect(await behind.manager.init()).toEqual({ status: "inactive", message: MESSAGES.clockBehind });

    let now = NOW;
    const running = managerWith({ store: memoryStore(licenseFor()), client: { renew: failWith("offline") }, clock: () => now });
    await running.manager.init();
    now = NOW + 2 * DAY;
    expect(running.manager.isActive()).toBe(true);
    now = NOW + DAY;
    expect(running.manager.isActive()).toBe(false);
  });

  it("only clears on deactivate when the server confirmed or already rejects", async () => {
    for (const code of ["offline", "rate_limited", "server_error"]) {
      const { manager, store } = managerWith({ store: memoryStore(licenseFor()), client: { renew: okLicense, deactivate: failWith(code) } });
      await manager.init();
      await expect(manager.deactivate()).rejects.toThrow(/Não deu para desativar/);
      expect(store.peek()).toBeTruthy();
    }
    const { manager, store } = managerWith({ store: memoryStore(licenseFor()), client: { renew: okLicense, deactivate: async () => ({ deactivated: true }) } });
    await manager.init();
    expect((await manager.deactivate()).status).toBe("inactive");
    expect(store.peek()).toBeNull();
  });
});

// Ponta a ponta com o serviço de licença REAL do servidor (repositório em memória).
describe("e2e with the server license service", () => {
  const require = createRequire(import.meta.url);
  const { createLicenseService, LicenseError } = require("../../server/licensing/licenseService");
  const { generateAccessToken, hashAccessToken } = require("../../server/licensing/accessToken");
  const { generateSigningKeys, loadSigningKeys } = require("../../server/licensing/license");
  const { readPolicyConfig } = require("../../server/licensing/policy");
  const { createMemoryRepo, PLANS } = require("../../server/test/helpers/memoryRepo");
  const servers: http.Server[] = [];
  afterEach(() => { servers.splice(0).forEach((s) => s.close()); });

  async function setup() {
    const { signingKeyEnv, publicKeyPem } = generateSigningKeys();
    const repo = createMemoryRepo();
    const accessToken: string = generateAccessToken();
    const token = { id: randomUUID(), tokenHash: hashAccessToken(accessToken), planId: PLANS.basico.id, status: "active", paidUntil: new Date(Date.now() + 30 * DAY) };
    repo.tokens.set(token.id, token);
    const service = createLicenseService({ repo, keys: loadSigningKeys(signingKeyEnv), config: readPolicyConfig({}) });
    const routes: Record<string, (b: unknown) => Promise<unknown>> = {
      "/api/desktop/license/activate": (b) => service.activate(b),
      "/api/desktop/license/renew": (b) => service.renew(b),
      "/api/desktop/license/deactivate": (b) => service.deactivate(b),
    };
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", async () => {
        const send = (status: number, body: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
        const route = routes[req.url ?? ""];
        if (!route) return send(404, {});
        try { send(200, await route(JSON.parse(raw || "{}"))); } catch (err) {
          if (err instanceof LicenseError) send((err as { status: number }).status, { error: (err as Error).message, code: (err as { code: string }).code });
          else send(500, { error: "Erro interno." });
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    servers.push(server);
    const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const pc = (machineId: string) => createLicenseManager({
      store: memoryStore(),
      client: createLicenseClient({ baseUrl, fetchImpl: fetch }),
      publicKey: parsePublicKey(publicKeyPem),
      getMachineId: async () => machineId,
      device: { platform: "win32", machineName: "PC teste", appVersion: "0.9.1" },
      timers: noTimers,
    });
    return { token, accessToken, pc };
  }

  it("activates over HTTP, enforces the plan limit and cuts access when blocked", async () => {
    const { token, accessToken, pc } = await setup();
    const a = pc("a".repeat(64));
    await a.init();
    expect((await a.activate(accessToken.toLowerCase())).status).toBe("active");

    const b = pc("b".repeat(64));
    await b.init();
    await expect(b.activate(accessToken)).rejects.toThrow(/permite 1 computador/);

    token.status = "blocked";
    expect((await a.renew()).status).toBe("inactive");
  });
});
