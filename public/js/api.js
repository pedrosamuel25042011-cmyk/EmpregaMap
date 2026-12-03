const TOKEN_KEY = 'empregamap_token';
const GEMINI_KEY_STORAGE = 'empregamap_gemini_key';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getGeminiKey() {
  return localStorage.getItem(GEMINI_KEY_STORAGE) || '';
}

export function setGeminiKey(key) {
  if (key && key.trim()) localStorage.setItem(GEMINI_KEY_STORAGE, key.trim());
  else localStorage.removeItem(GEMINI_KEY_STORAGE);
}

export async function apiFetch(path, options = {}) {
  const headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const gKey = getGeminiKey();
  if (gKey) headers['X-Gemini-Key'] = gKey;

  const timeoutMs = options.timeoutMs || 15000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res;
  try {
    res = await fetch(path, Object.assign({}, options, { headers, signal: controller.signal }));
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error('Tempo limite excedido ao aguardar resposta do servidor.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(data.error || `Erro HTTP ${res.status}`);
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data;
}

/**
 * Consulta ViaCEP diretamente no navegador quando disponivel e resolve coordenadas
 * via backend /api/geocode/cep para manter consistencia mesmo offline.
 */
export async function lookupCepAndCoords(rawCep) {
  const digits = String(rawCep || '').replace(/\D/g, '');
  if (digits.length !== 8) throw new Error('Informe um CEP válido com 8 dígitos.');

  let via = null;
  try {
    const resp = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
    if (resp.ok) {
      const json = await resp.json();
      if (!json.erro) via = json;
    }
  } catch {
    // Fallback via backend
  }

  let geo = {};
  try {
    geo = await apiFetch(`/api/geocode/cep?cep=${digits}`);
  } catch {
    geo = { lat: -5.0892, lng: -42.8016 };
  }
  return {
    cep: geo.cep || `${digits.slice(0, 5)}-${digits.slice(5)}`,
    street: (via && via.logradouro) || geo.street || '',
    neighborhood: (via && via.bairro) || geo.neighborhood || '',
    city: (via && via.localidade) || geo.city || 'Teresina',
    state: (via && via.uf) || geo.state || 'PI',
    lat: geo.lat ?? -5.0892,
    lng: geo.lng ?? -42.8016
  };
}
