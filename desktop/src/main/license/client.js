// Chamadas ao servidor de licencas (/api/desktop/license/*).
// Erros saem com `code`: o do servidor (token_blocked, device_limit, ...) ou 'offline'.

const REQUEST_TIMEOUT_MS = 20000;

class LicenseClientError extends Error {
  constructor(message, code, status) {
    super(message);
    this.name = 'LicenseClientError';
    this.code = code;
    this.status = status;
  }
}

/**
 * @param {{ baseUrl: string, fetchImpl: typeof fetch }} deps
 */
function createLicenseClient({ baseUrl, fetchImpl }) {
  async function post(pathname, body) {
    const url = new URL(pathname, baseUrl).toString();
    let res;
    try {
      res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (_) {
      throw new LicenseClientError('Sem conexão com o servidor do Ressoa. Verifique a internet e tente de novo.', 'offline');
    }
    let data = null;
    try {
      data = await res.json();
    } catch (_) {
      data = null;
    }
    if (!res.ok) {
      const message = data && typeof data.error === 'string' ? data.error : `O servidor respondeu com erro (${res.status}).`;
      const code = data && typeof data.code === 'string' ? data.code : (res.status >= 500 ? 'server_error' : 'http_error');
      throw new LicenseClientError(message, code, res.status);
    }
    if (!data || typeof data.license !== 'string') {
      if (data && data.deactivated) return data;
      throw new LicenseClientError('Resposta inesperada do servidor do Ressoa.', 'bad_response', res.status);
    }
    return data;
  }

  return Object.freeze({
    activate: (body) => post('/api/desktop/license/activate', body),
    renew: (body) => post('/api/desktop/license/renew', body),
    deactivate: (body) => post('/api/desktop/license/deactivate', body),
  });
}

module.exports = { createLicenseClient, LicenseClientError };
