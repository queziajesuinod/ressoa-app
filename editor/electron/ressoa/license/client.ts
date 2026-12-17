// RESSOA: chamadas ao servidor de licenças (/api/desktop/license/*).
// Erros saem com `code`: o do servidor (token_blocked, device_limit, ...) ou "offline".

const REQUEST_TIMEOUT_MS = 20000;

export class LicenseClientError extends Error {
  readonly code: string;
  readonly status?: number;
  constructor(message: string, code: string, status?: number) {
    super(message);
    this.name = "LicenseClientError";
    this.code = code;
    this.status = status;
  }
}

export interface LicenseResponse {
  license: string;
  expiresAt?: string;
  paidUntil?: string;
}

export interface LicenseClient {
  activate(body: Record<string, unknown>): Promise<LicenseResponse>;
  renew(body: Record<string, unknown>): Promise<LicenseResponse>;
  deactivate(body: Record<string, unknown>): Promise<unknown>;
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export function createLicenseClient({ baseUrl, fetchImpl }: { baseUrl: string; fetchImpl: FetchLike }): LicenseClient {
  async function post(pathname: string, body: Record<string, unknown>, expectLicense: boolean) {
    const url = new URL(pathname, baseUrl).toString();
    let res: Response;
    try {
      res = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new LicenseClientError("Sem conexão com o servidor do Ressoa. Verifique a internet e tente de novo.", "offline");
    }
    let data: Record<string, unknown> | null = null;
    try {
      data = (await res.json()) as Record<string, unknown>;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const message = data && typeof data.error === "string" ? data.error : `O servidor respondeu com erro (${res.status}).`;
      const code = data && typeof data.code === "string" ? data.code : res.status >= 500 ? "server_error" : "http_error";
      throw new LicenseClientError(message, code, res.status);
    }
    if (expectLicense && (!data || typeof data.license !== "string")) {
      throw new LicenseClientError("Resposta inesperada do servidor do Ressoa.", "bad_response", res.status);
    }
    return data;
  }

  const client: LicenseClient = {
    activate: async (body) => (await post("/api/desktop/license/activate", body, true)) as unknown as LicenseResponse,
    renew: async (body) => (await post("/api/desktop/license/renew", body, true)) as unknown as LicenseResponse,
    deactivate: (body) => post("/api/desktop/license/deactivate", body, false),
  };
  return Object.freeze(client);
}
