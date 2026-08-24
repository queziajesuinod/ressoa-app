import { jwtDecode } from 'jwt-decode';
import axios from 'axios';

// Base da API do backend ressoa. Em dev o server (3010) serve API e frontend,
// entao a API fica em /api do mesmo host. REACT_APP_API_URL sobrescreve (ex.: prod).
export const apiBase = () => {
  const env = process.env.REACT_APP_API_URL && process.env.REACT_APP_API_URL.replace(/\/$/, '');
  if (env) return env.endsWith('/api') ? env : `${env}/api`;
  return `${window.location.origin}/api`;
};

// Salva a sessao retornada por /auth/login|signup: { token, user, tenant, role, tenants }
export const persistSession = (data) => {
  if (!data || !data.token) return;
  localStorage.setItem('token', data.token);
  localStorage.setItem('isAuthenticated', 'true');
  if (data.user) localStorage.setItem('user', JSON.stringify(data.user));
  if (data.tenant) localStorage.setItem('tenant', JSON.stringify(data.tenant));
  if (data.role) localStorage.setItem('role', data.role);
};

export const getStoredToken = () => localStorage.getItem('token');

export const isTokenValid = (token) => {
  if (!token) return false;

  try {
    const decoded = jwtDecode(token);
    const now = Date.now() / 1000;
    return Boolean(decoded.exp && decoded.exp > now);
  } catch (err) {
    return false;
  }
};

export const isStoredTokenValid = () => isTokenValid(getStoredToken());

export const handleUnauthorized = () => {
  localStorage.clear();
  window.location.href = '/login';
};

export const fetchWithAuth = async (url, options = {}) => {
  const token = localStorage.getItem('token');
  const headers = {
    'Content-Type': 'application/json',
    ...options.headers,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(url, { ...options, headers });
  if (response.status === 401) {
    handleUnauthorized();
    return;
  }
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Erro desconhecido' }));
    throw new Error(error.erro || error.message || `Erro ${response.status}`);
  }
  if (response.status === 204 || response.status === 205) return null;
  return response.json();
};

// Interceptor global para redirecionar ao login em qualquer resposta 401
axios.interceptors.response.use(
  response => response,
  error => {
    if (error.response && error.response.status === 401) {
      handleUnauthorized();
    }
    return Promise.reject(error);
  }
);
