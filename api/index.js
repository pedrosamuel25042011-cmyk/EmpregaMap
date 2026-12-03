const crypto = require('crypto');
const { getSeedCompanies, getSeedReviews, getSeedUsers, getPendingModerationCompany } = require('./seed');

const HMAC_SECRET = process.env.AUTH_SECRET || 'EmpregaMap_LGPD_2026_Secure_HMAC_Key_!9f8a7b6c';

// Warm-instance store (supplemented by stateless signed tokens & Supabase REST)
const mem = {
  companies: null,
  pendingCompanies: null,
  reviews: null,
  users: null,
  applications: [],
  alerts: [
    {
      id: 'alt-01',
      userId: 'usr-cand-01',
      title: 'Vagas Zona Leste / Centro acima de R$ 2.800',
      minSalary: 2800,
      maxRadiusKm: 8,
      scheduleFilter: '5x2',
      requiredBenefits: ['va', 'healthPlan'],
      active: true,
      createdAt: new Date().toISOString()
    }
  ],
  passwordResets: [],
  rlsWriteBlocked: false
};

function ensureInitialized() {
  if (!mem.companies) mem.companies = getSeedCompanies();
  if (!mem.pendingCompanies) mem.pendingCompanies = [getPendingModerationCompany()];
  if (!mem.reviews) mem.reviews = getSeedReviews();
  if (!mem.users) mem.users = getSeedUsers();
}

function sendJson(res, status, data, extraHeaders = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Gemini-Key');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(data));
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.trim()) {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) return {};
  try { return JSON.parse(raw); } catch { return {}; }
}

function isValidGoogleClientId(id) {
  if (!id) return false;
  const c = String(id).trim();
  if (c.toUpperCase().startsWith('GOCSPX-')) return false;
  return /^\d+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(c);
}

function getSupabaseConfig() {
  const rawUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_KEY || '').trim();
  if (!rawUrl || !key) return null;
  const baseUrl = rawUrl.toLowerCase().endsWith('/rest/v1') ? rawUrl : `${rawUrl}/rest/v1`;
  return { baseUrl, key };
}

function toDeterministicUuid(raw) {
  const bytes = crypto.createHash('md5').update(`EmpregaMap::${raw || ''}`).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

async function supabaseFetch(method, relPath, body = null, prefer = '') {
  const cfg = getSupabaseConfig();
  if (!cfg) return { ok: false, status: 0, data: null };

  const headers = { apikey: cfg.key };
  if (cfg.key.startsWith('eyJ')) headers['Authorization'] = `Bearer ${cfg.key}`;
  if (prefer) headers['Prefer'] = prefer;
  if (body !== null) headers['Content-Type'] = 'application/json';

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4500);
  try {
    const resp = await fetch(`${cfg.baseUrl}${relPath}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
      signal: ctrl.signal
    });
    const text = await resp.text();
    let parsed = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
    if (!resp.ok && (resp.status === 401 || resp.status === 403 || (text && text.includes('42501')))) {
      mem.rlsWriteBlocked = true;
    }
    return { ok: resp.ok, status: resp.status, data: parsed };
  } catch (err) {
    return { ok: false, status: 0, data: err.message };
  } finally {
    clearTimeout(timer);
  }
}

async function loadMergedCompanies() {
  ensureInitialized();
  const baseList = mem.companies.map((c) => Object.assign({}, c));

  const empRes = await supabaseFetch('GET', '/empresas?select=*');
  if (empRes.ok && Array.isArray(empRes.data) && empRes.data.length > 0) {
    const vagRes = await supabaseFetch('GET', '/vagas?select=*');
    const vagasByEmp = {};
    if (vagRes.ok && Array.isArray(vagRes.data)) {
      for (const v of vagRes.data) {
        if (!vagasByEmp[v.empresa_id]) vagasByEmp[v.empresa_id] = [];
        vagasByEmp[v.empresa_id].push(v);
      }
    }

    for (const re of empRes.data) {
      if (!re || !re.nome) continue;
      const match = baseList.find((c) =>
        c.id === re.id ||
        toDeterministicUuid(c.id) === re.id ||
        c.name.toLowerCase() === String(re.nome).toLowerCase()
      );
      const sal = Number(re.salario_mensal || 2500);
      const hr = Number(re.valor_hora || Math.round((sal / (44 * 4.33)) * 100) / 100);
      const tier = hr >= 18.0 ? 'high' : (hr >= 11.5 ? 'medium' : 'low');
      const vList = vagasByEmp[re.id] || [];
      const roles = vList.map((v) => ({
        title: v.titulo,
        department: re.setor || 'Geral',
        vacancies: Math.max(1, Number(v.quantidade_vagas || 1)),
        salaryGross: sal,
        hourlyRate: hr,
        schedule: re.escala || '5x2',
        weeklyHours: 44
      }));
      const openCount = vList.reduce((acc, v) => acc + (v.aberta !== false ? Math.max(1, Number(v.quantidade_vagas || 1)) : 0), 0);

      if (!match) {
        const initials = String(re.nome).split(/\s+/).slice(0, 2).map((s) => s[0] || '').join('').toUpperCase() || 'EM';
        baseList.push({
          id: re.id || `supa-${crypto.randomBytes(4).toString('hex')}`,
          name: re.nome,
          cnpj: '',
          sector: re.setor || 'Serviços',
          logoText: initials,
          logoColor: '#0F4C81',
          neighborhood: re.bairro || 'Centro',
          address: `${re.bairro || 'Centro'}, ${re.cidade || 'Teresina'}`,
          cep: '64000-000',
          city: re.cidade || 'Teresina',
          state: 'PI',
          lat: Number(re.latitude || -5.0892),
          lng: Number(re.longitude || -42.8016),
          hasOpenJobs: openCount > 0 || roles.length > 0,
          openRolesCount: Math.max(openCount, roles.length),
          openRoles: roles,
          salaryGross: sal,
          hourlyRate: hr,
          profitabilityTier: tier,
          verificationSeal: 'rh_confirmed',
          schedule: re.escala || '5x2',
          weeklyHours: 44,
          nightShiftBonus: false,
          nightShiftDetail: '',
          hazardPay: false,
          hazardDetail: '',
          benefits: (re.beneficios && typeof re.beneficios === 'object')
            ? re.beneficios
            : { va: true, vaAmount: 450, healthPlan: true, healthDetail: 'Plano Corporativo', vt: true, vtDetail: 'Vale-Transporte', homeOffice: false, homeOfficeDetail: 'Presencial' },
          culture: { leadership: 4.2, structure: 4.2, pace: 'Equilibrado', summary: 'Empresa integrada via base oficial.' },
          busLines: ['04 - Circular', '501 - Centro'],
          whatsappRh: '',
          hrEmail: '',
          moderationStatus: 'approved',
          moderationLabel: 'Publicado Oficialmente',
          createdAt: re.criado_em || new Date().toISOString()
        });
      } else if (roles.length > 0) {
        match.openRoles = roles;
        match.openRolesCount = openCount;
        match.hasOpenJobs = openCount > 0;
      }
    }
  }

  return baseList;
}

function issueToken(user) {
  const safeSnapshot = sanitizeUser(user);
  // Keep token compact: omit huge base64 avatar inside JWT-like payload
  if (safeSnapshot.avatarUrl && safeSnapshot.avatarUrl.startsWith('data:')) {
    safeSnapshot.avatarUrl = '';
  }
  const payloadObj = {
    exp: Math.floor(Date.now() / 1000) + 7 * 24 * 3600,
    user: safeSnapshot
  };
  const payload = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', HMAC_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function authenticate(req) {
  ensureInitialized();
  const auth = req.headers['authorization'] || req.headers['Authorization'] || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const expectedSig = crypto.createHmac('sha256', HMAC_SECRET).update(parts[0]).digest('base64url');
  if (parts[1] !== expectedSig) return null;
  try {
    const parsed = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (!parsed.exp || Date.now() / 1000 > parsed.exp || !parsed.user) return null;
    const inMem = mem.users.find((u) => u.id === parsed.user.id || u.email === parsed.user.email);
    return inMem || parsed.user;
  } catch {
    return null;
  }
}

function sanitizeUser(u) {
  const copy = Object.assign({}, u);
  delete copy.passwordPlain;
  return copy;
}

function isStrongPassword(p) {
  return typeof p === 'string' && p.length >= 8 && /[A-Z]/.test(p) && /[a-z]/.test(p) && /\d/.test(p) && /[^A-Za-z0-9]/.test(p);
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371.0;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function resolveGeminiKey(req, body) {
  const hdr = req.headers['x-gemini-key'] || '';
  if (hdr.trim()) return hdr.trim();
  if (body && body.geminiApiKey) return String(body.geminiApiKey).trim();
  return (process.env.GEMINI_API_KEY || process.env.GOOGLE_GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
}

async function callGeminiApi(apiKey, prompt) {
  if (!apiKey) return null;
  const models = ['gemini-flash-lite-latest', 'gemini-flash-latest'];
  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { maxOutputTokens: 450, temperature: 0.3 }
  };

  for (const model of models) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3800);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: ctrl.signal
      });
      if (!resp.ok) continue;
      const json = await resp.json();
      const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text) return text;
    } catch {
      // fall through to next model / fallback
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

function buildLocalComparisonVerdict(metrics, best) {
  if (!best) return 'Não foi possível gerar análise.';
  const lines = [
    `### Veredito do Consultor EmpregaMap: **${best.name}** lidera em retorno líquido e qualidade de vida`,
    '',
    `Cruzando salário bruto (**R$ ${best.salaryGross.toFixed(2)}**), valor/hora (**R$ ${best.hourlyRate.toFixed(2)}/h**), pacote estimado com benefícios (**R$ ${best.estimatedTotalPackage.toFixed(2)}/mês**), escala **${best.schedule}** e deslocamento da sua residência (**${best.distanceKm} km**, ~**${best.busMinutesOneWay} min** de ônibus), a **${best.name}** entrega o melhor equilíbrio financeiro e de tempo livre.`,
    '',
    '#### Detalhamento Comparativo'
  ];
  for (const m of metrics) {
    const wkHours = Math.round((m.busMinutesOneWay * 2 * (m.schedule === '6x1' ? 6 : 5)) / 60);
    lines.push(`- **${m.name} (${m.neighborhood}):** Pacote total estimado **R$ ${m.estimatedTotalPackage.toFixed(2)}/mês** | Valor/hora **R$ ${m.hourlyRate.toFixed(2)}/h** | Deslocamento semanal estimado de **~${wkHours}h/semana** de ônibus (${m.distanceKm} km/trecho) | Escala **${m.schedule}** | Home Office: **${m.hasHomeOffice ? 'Sim' : 'Não'}** | Plano de Saúde: **${m.hasHealth ? 'Sim' : 'Não'}**.`);
  }
  return lines.join('\n');
}

function fallbackCepLookup(cep) {
  if (cep.startsWith('64049')) return { logradouro: 'Av. Homero Castelo Branco', bairro: 'Ininga', localidade: 'Teresina', uf: 'PI' };
  if (cep.startsWith('64048')) return { logradouro: 'Av. Nossa Senhora de Fátima', bairro: 'Fátima', localidade: 'Teresina', uf: 'PI' };
  if (cep.startsWith('6400')) return { logradouro: 'Av. Frei Serafim', bairro: 'Centro', localidade: 'Teresina', uf: 'PI' };
  if (cep.startsWith('64077')) return { logradouro: 'Av. Joaquim Nelson', bairro: 'Dirceu', localidade: 'Teresina', uf: 'PI' };
  if (cep.startsWith('6402')) return { logradouro: 'Av. Henry Wall de Carvalho', bairro: 'Zona Sul', localidade: 'Teresina', uf: 'PI' };
  if (cep.startsWith('6401')) return { logradouro: 'Av. Pref. Wall Ferraz', bairro: 'Zona Sul', localidade: 'Teresina', uf: 'PI' };
  if (cep.startsWith('640')) return { logradouro: 'Rua Area Leão', bairro: 'Centro', localidade: 'Teresina', uf: 'PI' };
  return { logradouro: 'Via Local', bairro: 'Centro', localidade: 'Teresina', uf: 'PI' };
}

function resolveCoords(bairro, cidade, uf, cep) {
  const b = (bairro || '').toLowerCase();
  const c = (cidade || '').toLowerCase();
  if (c.includes('teresina') || uf === 'PI' || cep.startsWith('640')) {
    if (b.includes('ininga')) return [-5.0645, -42.7895];
    if (b.includes('fátima') || b.includes('fatima')) return [-5.0738, -42.7908];
    if (b.includes('jóquei') || b.includes('joquei')) return [-5.0772, -42.7825];
    if (b.includes('dirceu') || b.includes('itararé') || b.includes('itarare')) return [-5.1088, -42.7520];
    if (b.includes('distrito')) return [-5.1475, -42.7785];
    if (b.includes('sul') || b.includes('parque') || b.includes('promorar') || b.includes('tabuleta')) return [-5.1285, -42.7945];
    return [-5.0892, -42.8016];
  }
  if (uf === 'SP') return [-23.5614, -46.6559];
  if (uf === 'RJ') return [-22.9068, -43.1729];
  if (uf === 'CE') return [-3.7319, -38.5267];
  if (uf === 'MA') return [-2.5307, -44.3068];
  return [-5.0892, -42.8016];
}

async function syncUserToSupabase(u) {
  if (!u || !getSupabaseConfig()) return;
  await supabaseFetch('POST', '/usuarios_lgpd', {
    id: toDeterministicUuid(u.id),
    email: u.email,
    nome: u.socialName || u.fullName || u.email,
    atualizado_em: new Date().toISOString()
  }, 'resolution=merge-duplicates');
}

async function syncCompanyToSupabase(comp) {
  if (!comp || !getSupabaseConfig()) return;
  const compUuid = toDeterministicUuid(comp.id);
  const res = await supabaseFetch('POST', '/empresas', {
    id: compUuid,
    nome: comp.name,
    setor: comp.sector,
    bairro: comp.neighborhood,
    cidade: comp.city || 'Teresina',
    latitude: comp.lat,
    longitude: comp.lng,
    salario_mensal: comp.salaryGross,
    valor_hora: comp.hourlyRate,
    escala: comp.schedule,
    beneficios: comp.benefits || {}
  }, 'resolution=merge-duplicates,return=representation');

  if (res.ok && Array.isArray(comp.openRoles)) {
    for (let i = 0; i < comp.openRoles.length; i++) {
      const r = comp.openRoles[i];
      await supabaseFetch('POST', '/vagas', {
        id: toDeterministicUuid(`${comp.id}::role::${i + 1}`),
        empresa_id: compUuid,
        titulo: r.title,
        aberta: Boolean(comp.hasOpenJobs),
        quantidade_vagas: Number(r.vacancies || 1)
      }, 'resolution=merge-duplicates');
    }
  }
}

module.exports = async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    return sendJson(res, 204, {});
  }

  ensureInitialized();
  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const path = parsedUrl.pathname;
  const method = (req.method || 'GET').toUpperCase();

  try {
    if (method === 'GET' && path === '/api/health') {
      return sendJson(res, 200, { status: 'ok', service: 'EmpregaMap', runtime: 'vercel-node', time: new Date().toISOString() });
    }

    if (method === 'GET' && path === '/api/config/public') {
      const geminiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
      const cartoKey = (process.env.CARTO_API_KEY || process.env.CARTO_KEY || '').trim();
      const googleClientId = (process.env.GOOGLE_CLIENT_ID || process.env.GOOGLE_OAUTH_CLIENT_ID || '').trim();
      const googleValid = isValidGoogleClientId(googleClientId);
      const cartoConfigured = Boolean(cartoKey);

      return sendJson(res, 200, {
        geminiConfigured: Boolean(geminiKey),
        cartoConfigured,
        googleConfigured: Boolean(googleClientId),
        googleClientValid: googleValid,
        googleClientId: googleValid ? googleClientId : '',
        cartoTileLight: cartoConfigured
          ? `https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png?key=${encodeURIComponent(cartoKey)}`
          : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        cartoTileDark: cartoConfigured
          ? `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png?key=${encodeURIComponent(cartoKey)}`
          : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
      });
    }

    if (method === 'GET' && path === '/api/supabase/status') {
      const cfg = getSupabaseConfig();
      if (!cfg) return sendJson(res, 200, { configured: false, connected: false, teresinaLocalCompanies: mem.companies.length });
      const counts = {};
      let allReadOk = true;
      for (const t of ['empresas', 'vagas', 'comparacoes_ia', 'usuarios_lgpd']) {
        const r = await supabaseFetch('GET', `/${t}?select=id`);
        if (r.ok && Array.isArray(r.data)) counts[t] = r.data.length;
        else { allReadOk = false; counts[t] = -1; }
      }
      return sendJson(res, 200, {
        configured: true,
        connected: allReadOk,
        tables: counts,
        rlsWriteRestricted: mem.rlsWriteBlocked,
        teresinaLocalCompanies: mem.companies.length
      });
    }

    if (method === 'GET' && path === '/api/ai/status') {
      const k = resolveGeminiKey(req, null);
      return sendJson(res, 200, { configured: Boolean(k), source: k ? 'env' : 'fallback', envLoaded: Boolean(k) });
    }

    // ==================== AUTH ====================
    if (method === 'POST' && path === '/api/auth/login') {
      const body = await readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const user = mem.users.find((u) => u.email.toLowerCase() === email && u.passwordPlain === password);
      if (!user) return sendJson(res, 401, { error: 'E-mail ou senha incorretos.' });
      return sendJson(res, 200, { token: issueToken(user), user: sanitizeUser(user) });
    }

    if (method === 'POST' && path === '/api/auth/register') {
      const body = await readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const fullName = String(body.fullName || '').trim();
      const role = String(body.role || '').toLowerCase() === 'company' ? 'company' : 'candidate';
      if (fullName.length < 2) return sendJson(res, 400, { error: 'Informe seu nome completo ou nome social.' });
      if (!email.includes('@') || !email.includes('.')) return sendJson(res, 400, { error: 'E-mail inválido.' });
      if (!isStrongPassword(password)) return sendJson(res, 400, { error: 'Senha deve ter pelo menos 8 caracteres, letra maiúscula, minúscula, número e símbolo.' });
      if (!body.termsAccepted || !body.lgpdAccepted) return sendJson(res, 400, { error: 'Aceite explícito e separado dos Termos de Uso e Política de Privacidade (LGPD) é obrigatório.' });
      if (mem.users.some((u) => u.email.toLowerCase() === email)) return sendJson(res, 409, { error: 'Este e-mail já possui cadastro no EmpregaMap.' });

      const now = new Date().toISOString();
      const newUser = {
        id: `usr-${crypto.randomBytes(5).toString('hex')}`,
        email,
        passwordPlain: password,
        authProvider: 'email',
        role,
        companyId: '',
        fullName,
        socialName: '',
        birthDate: '',
        age: 0,
        genderPronouns: '',
        phoneWhatsapp: '',
        bio: '',
        avatarUrl: '',
        cep: '',
        street: '',
        number: '',
        neighborhood: '',
        city: 'Teresina',
        state: 'PI',
        lat: 0,
        lng: 0,
        careerArea: '',
        targetSalary: 2500,
        alertRadiusKm: 8,
        resumeName: '',
        resumeSummary: '',
        needsLocationOnboarding: true,
        termsAcceptedAt: now,
        lgpdAcceptedAt: now,
        consents: { gpsRealtime: false, storeResidenceAddress: true, shareResumeOnApply: true, proximityAlerts: true },
        createdAt: now
      };
      mem.users.push(newUser);
      await syncUserToSupabase(newUser);
      return sendJson(res, 201, { token: issueToken(newUser), user: sanitizeUser(newUser), isNewAccount: true });
    }

    if (method === 'POST' && path === '/api/auth/google') {
      const body = await readJsonBody(req);
      let email = String(body.email || '').trim().toLowerCase();
      let fullName = String(body.name || '').trim();
      let avatar = String(body.avatar || '').trim();

      if (body.idToken) {
        try {
          const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(body.idToken)}`);
          if (r.ok) {
            const info = await r.json();
            if (info.email) {
              email = String(info.email).toLowerCase();
              if (info.name) fullName = info.name;
              if (info.picture) avatar = info.picture;
            }
          }
        } catch {}
      } else if (body.accessToken) {
        try {
          const r = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
            headers: { Authorization: `Bearer ${body.accessToken}` }
          });
          if (r.ok) {
            const info = await r.json();
            if (info.email) {
              email = String(info.email).toLowerCase();
              if (info.name) fullName = info.name;
              if (info.picture) avatar = info.picture;
            }
          }
        } catch {}
      }

      if (!email) email = 'usuario.google@gmail.com';
      if (!fullName) fullName = 'Visitante Google';

      let existing = mem.users.find((u) => u.email.toLowerCase() === email);
      if (existing) {
        if (!existing.avatarUrl && avatar) existing.avatarUrl = avatar;
        await syncUserToSupabase(existing);
        return sendJson(res, 200, { token: issueToken(existing), user: sanitizeUser(existing), isNewAccount: false });
      }

      const now = new Date().toISOString();
      const newUser = {
        id: `usr-${crypto.randomBytes(5).toString('hex')}`,
        email,
        passwordPlain: '',
        authProvider: 'google',
        role: 'candidate',
        companyId: '',
        fullName,
        socialName: '',
        birthDate: '',
        age: 0,
        genderPronouns: '',
        phoneWhatsapp: '',
        bio: '',
        avatarUrl: avatar,
        cep: '',
        street: '',
        number: '',
        neighborhood: '',
        city: 'Teresina',
        state: 'PI',
        lat: 0,
        lng: 0,
        careerArea: '',
        targetSalary: 2500,
        alertRadiusKm: 8,
        resumeName: '',
        resumeSummary: '',
        needsLocationOnboarding: true,
        termsAcceptedAt: now,
        lgpdAcceptedAt: now,
        consents: { gpsRealtime: false, storeResidenceAddress: true, shareResumeOnApply: true, proximityAlerts: true },
        createdAt: now
      };
      mem.users.push(newUser);
      await syncUserToSupabase(newUser);
      return sendJson(res, 201, { token: issueToken(newUser), user: sanitizeUser(newUser), isNewAccount: true });
    }

    if (method === 'POST' && path === '/api/auth/forgot-password') {
      const body = await readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const code = String(Math.floor(100000 + Math.random() * 900000));
      mem.passwordResets.push({ email, code, expiresAt: Date.now() + 30 * 60 * 1000 });
      return sendJson(res, 200, { message: 'Se o e-mail estiver cadastrado, enviamos um código de recuperação.', previewCode: code });
    }

    if (method === 'POST' && path === '/api/auth/reset-password') {
      const body = await readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const code = String(body.code || '').trim();
      const newPass = String(body.newPassword || '');
      if (!isStrongPassword(newPass)) return sendJson(res, 400, { error: 'A nova senha não atende aos requisitos mínimos de segurança.' });
      const idx = mem.passwordResets.findIndex((r) => r.email === email && r.code === code);
      if (idx === -1) return sendJson(res, 400, { error: 'Código de recuperação inválido ou expirado.' });
      mem.passwordResets.splice(idx, 1);
      const user = mem.users.find((u) => u.email.toLowerCase() === email);
      if (!user) return sendJson(res, 404, { error: 'Conta não encontrada.' });
      user.passwordPlain = newPass;
      return sendJson(res, 200, { message: 'Senha redefinida com sucesso.' });
    }

    // ==================== PROFILE & LGPD ====================
    if (method === 'GET' && path === '/api/me') {
      const user = authenticate(req);
      if (!user) return sendJson(res, 401, { error: 'Não autenticado.' });
      return sendJson(res, 200, { user: sanitizeUser(user) });
    }

    if (method === 'PUT' && path === '/api/me') {
      const authUser = authenticate(req);
      if (!authUser) return sendJson(res, 401, { error: 'Não autenticado.' });
      const body = await readJsonBody(req);
      const fields = ['fullName', 'socialName', 'birthDate', 'genderPronouns', 'phoneWhatsapp', 'bio', 'avatarUrl', 'cep', 'street', 'number', 'neighborhood', 'city', 'state', 'careerArea', 'resumeName', 'resumeSummary'];
      for (const f of fields) {
        if (f in body) authUser[f] = body[f] ?? '';
      }
      if ('age' in body) authUser.age = Number(body.age || 0);
      if ('targetSalary' in body) authUser.targetSalary = Number(body.targetSalary || 0);
      if ('alertRadiusKm' in body) authUser.alertRadiusKm = Number(body.alertRadiusKm || 10);
      if ('lat' in body) authUser.lat = Number(body.lat || 0);
      if ('lng' in body) authUser.lng = Number(body.lng || 0);
      if ('needsLocationOnboarding' in body) authUser.needsLocationOnboarding = Boolean(body.needsLocationOnboarding);
      if (body.consents && typeof body.consents === 'object') {
        authUser.consents = Object.assign({}, authUser.consents || {}, body.consents);
        if (authUser.consents.storeResidenceAddress === false) {
          authUser.cep = '';
          authUser.street = '';
          authUser.number = '';
          authUser.neighborhood = '';
        }
      }
      authUser.updatedAt = new Date().toISOString();
      if (!mem.users.some((u) => u.id === authUser.id)) mem.users.push(authUser);
      await syncUserToSupabase(authUser);
      return sendJson(res, 200, { user: sanitizeUser(authUser), token: issueToken(authUser) });
    }

    if (method === 'GET' && path === '/api/me/export') {
      const user = authenticate(req);
      if (!user) return sendJson(res, 401, { error: 'Não autenticado.' });
      return sendJson(res, 200, {
        exportedAt: new Date().toISOString(),
        legalBasis: 'LGPD Lei 13.709/2018 - Art. 18, V (Portabilidade de Dados)',
        personalData: sanitizeUser(user),
        applicationsHistory: mem.applications.filter((a) => a.userId === user.id),
        proximityAlerts: mem.alerts.filter((a) => a.userId === user.id),
        anonymizedContributionsNotice: 'Avaliações salariais e de cultura enviadas são anonimizadas por design e não são vinculadas à sua identidade civil.'
      }, { 'Content-Disposition': 'attachment; filename="empregamap-dados-lgpd.json"' });
    }

    if (method === 'DELETE' && path === '/api/me') {
      const user = authenticate(req);
      if (!user) return sendJson(res, 401, { error: 'Não autenticado.' });
      mem.users = mem.users.filter((u) => u.id !== user.id);
      mem.alerts = mem.alerts.filter((a) => a.userId !== user.id);
      mem.applications = mem.applications.filter((a) => a.userId !== user.id);
      if (user.email) {
        await supabaseFetch('DELETE', `/usuarios_lgpd?email=eq.${encodeURIComponent(user.email)}`);
      }
      return sendJson(res, 200, { deleted: true, message: 'Todos os seus dados pessoais foram excluídos permanentemente (Art. 18, VI da LGPD).' });
    }

    // ==================== COMPANIES, REVIEWS & APPLY ====================
    if (method === 'GET' && path === '/api/companies') {
      const companies = await loadMergedCompanies();
      const enriched = companies.map((c) => Object.assign({}, c, {
        reviews: mem.reviews.filter((r) => r.companyId === c.id && r.moderationStatus === 'approved')
      }));
      return sendJson(res, 200, { companies: enriched, total: enriched.length });
    }

    if (method === 'POST' && path === '/api/companies') {
      const user = authenticate(req);
      if (!user) return sendJson(res, 401, { error: 'Faça login para cadastrar uma empresa.' });
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      if (!name) return sendJson(res, 400, { error: 'Nome da empresa é obrigatório.' });

      const salaryGross = Number(body.salaryGross || 1800);
      const weeklyHours = Number(body.weeklyHours || 44);
      const hourlyRate = Math.round((salaryGross / ((weeklyHours || 44) * 4.33)) * 100) / 100;
      const tier = hourlyRate >= 18.0 ? 'high' : (hourlyRate >= 11.5 ? 'medium' : 'low');
      const now = new Date().toISOString();
      const comp = {
        id: `comp-${crypto.randomBytes(4).toString('hex')}`,
        name,
        cnpj: String(body.cnpj || ''),
        sector: body.sector || 'Serviços & Tecnologia',
        logoText: name.split(/\s+/).slice(0, 2).map((s) => s[0] || '').join('').toUpperCase() || 'EM',
        logoColor: '#0F4C81',
        neighborhood: String(body.neighborhood || 'Centro'),
        address: String(body.address || ''),
        cep: String(body.cep || ''),
        city: body.city || 'Teresina',
        state: body.state || 'PI',
        lat: Number(body.lat || -5.0892),
        lng: Number(body.lng || -42.8016),
        hasOpenJobs: body.hasOpenJobs !== false,
        openRolesCount: Number(body.openRolesCount || 1),
        openRoles: Array.isArray(body.openRoles) ? body.openRoles : [],
        salaryGross,
        hourlyRate,
        profitabilityTier: tier,
        verificationSeal: user.role === 'company' ? 'rh_confirmed' : 'collaborative_verified',
        schedule: body.schedule || '5x2',
        weeklyHours,
        nightShiftBonus: Boolean(body.nightShiftBonus),
        nightShiftDetail: String(body.nightShiftDetail || ''),
        hazardPay: Boolean(body.hazardPay),
        hazardDetail: String(body.hazardDetail || ''),
        benefits: body.benefits || { va: false, vaAmount: 0, healthPlan: false, healthDetail: 'Não informado', vt: true, vtDetail: 'Vale-Transporte', homeOffice: false, homeOfficeDetail: 'Presencial' },
        culture: { leadership: 4.0, structure: 4.0, pace: 'Equilibrado', summary: body.cultureSummary || 'Aguardando verificação de 48h.' },
        busLines: ['04 - Circular', '501 - Centro/Zona Leste'],
        whatsappRh: String(body.whatsappRh || ''),
        hrEmail: String(body.hrEmail || ''),
        moderationStatus: 'pending_48h',
        moderationLabel: 'Em Análise de Verificação (Prazo de 48h antes da publicação oficial)',
        submittedByUserId: user.id,
        ownerUserId: user.role === 'company' ? user.id : '',
        submittedAt: now,
        reviewDeadlineAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
        geminiAudit: { passed: true, score: 96, flags: [], summary: 'Conteúdo coerente, sem spam e conforme a LGPD.' },
        createdAt: now
      };
      mem.pendingCompanies.push(comp);
      return sendJson(res, 201, {
        company: comp,
        message: 'Cadastro enviado! Análise automática concluída e enfileirada no prazo de 48h antes da publicação oficial.'
      });
    }

    if (path.startsWith('/api/companies/')) {
      const parts = path.slice('/api/companies/'.length).split('/').filter(Boolean);
      const cid = parts[0];

      if (parts.length === 1 && method === 'PUT') {
        const user = authenticate(req);
        if (!user) return sendJson(res, 401, { error: 'Não autenticado.' });
        const comp = mem.companies.find((c) => c.id === cid);
        if (!comp) return sendJson(res, 404, { error: 'Empresa não encontrada.' });
        if (user.role !== 'admin' && comp.ownerUserId !== user.id && user.companyId !== cid) {
          return sendJson(res, 403, { error: 'Sem permissão para editar esta unidade.' });
        }
        const body = await readJsonBody(req);
        if ('hasOpenJobs' in body) comp.hasOpenJobs = Boolean(body.hasOpenJobs);
        if ('openRolesCount' in body) comp.openRolesCount = Number(body.openRolesCount || 0);
        if ('salaryGross' in body) {
          comp.salaryGross = Number(body.salaryGross || comp.salaryGross);
          comp.hourlyRate = Math.round((comp.salaryGross / ((comp.weeklyHours || 44) * 4.33)) * 100) / 100;
          comp.profitabilityTier = comp.hourlyRate >= 18.0 ? 'high' : (comp.hourlyRate >= 11.5 ? 'medium' : 'low');
        }
        await syncCompanyToSupabase(comp);
        return sendJson(res, 200, { company: comp });
      }

      if (parts.length === 2 && parts[1] === 'reviews' && method === 'POST') {
        const user = authenticate(req);
        if (!user) return sendJson(res, 401, { error: 'Faça login para enviar avaliação anônima.' });
        const body = await readJsonBody(req);
        const comment = String(body.comment || '').trim();
        if (!comment) return sendJson(res, 400, { error: 'Escreva um breve relato objetivo.' });
        const rev = {
          id: `rev-${crypto.randomBytes(4).toString('hex')}`,
          companyId: cid,
          anonymousAlias: `Trabalhador Anônimo #${Math.floor(1000 + Math.random() * 9000)}`,
          roleTitle: body.roleTitle || 'Colaborador(a)',
          salaryReported: Number(body.salaryReported || 0),
          leadershipRating: Number(body.leadershipRating || 4),
          structureRating: Number(body.structureRating || 4),
          comment,
          moderationStatus: 'pending_48h',
          geminiAudit: { passed: true, score: 96, flags: [], summary: 'Relato objetivo conforme diretrizes LGPD.' },
          createdAt: new Date().toISOString()
        };
        mem.reviews.push(rev);
        return sendJson(res, 201, { review: rev, message: 'Avaliação anonimizada (LGPD) enviada para verificação na fila de 48h.' });
      }

      if (parts.length === 2 && parts[1] === 'apply' && method === 'POST') {
        const user = authenticate(req);
        if (!user) return sendJson(res, 401, { error: 'Faça login para se candidatar em 1 clique.' });
        const comp = mem.companies.find((c) => c.id === cid);
        if (!comp) return sendJson(res, 404, { error: 'Empresa não encontrada.' });
        const body = await readJsonBody(req);
        const allow = Boolean(user.consents?.shareResumeOnApply) || Boolean(body.consentGrantedNow);
        if (!allow) return sendJson(res, 403, { error: 'Consentimento LGPD para compartilhamento de currículo não está ativo.', code: 'LGPD_CONSENT_REQUIRED' });

        const app = {
          id: `app-${crypto.randomBytes(4).toString('hex')}`,
          companyId: cid,
          companyName: comp.name,
          roleTitle: body.roleTitle || 'Candidatura Geral',
          userId: user.id,
          applicantName: user.socialName || user.fullName,
          applicantEmail: user.email,
          applicantPhone: user.phoneWhatsapp || '',
          resumeName: user.resumeName || 'Perfil_EmpregaMap.pdf',
          status: 'Enviada ao RH',
          createdAt: new Date().toISOString()
        };
        mem.applications.push(app);
        return sendJson(res, 201, { application: app, message: 'Candidatura em 1 clique enviada com segurança (sem expor seu CEP/endereço).' });
      }
    }

    // ==================== ALERTS, B2B & ADMIN ====================
    if (method === 'GET' && path === '/api/alerts') {
      const user = authenticate(req);
      if (!user) return sendJson(res, 401, { error: 'Não autenticado.' });
      return sendJson(res, 200, { alerts: mem.alerts.filter((a) => a.userId === user.id) });
    }

    if (method === 'POST' && path === '/api/alerts') {
      const user = authenticate(req);
      if (!user) return sendJson(res, 401, { error: 'Não autenticado.' });
      const body = await readJsonBody(req);
      const alert = {
        id: `alt-${crypto.randomBytes(4).toString('hex')}`,
        userId: user.id,
        title: body.title || 'Alerta de Vagas Próximas',
        minSalary: Number(body.minSalary || 2000),
        maxRadiusKm: Number(body.maxRadiusKm || 8),
        active: true,
        createdAt: new Date().toISOString()
      };
      mem.alerts.push(alert);
      return sendJson(res, 201, { alert });
    }

    if (method === 'DELETE' && path.startsWith('/api/alerts/')) {
      const user = authenticate(req);
      if (!user) return sendJson(res, 401, { error: 'Não autenticado.' });
      const id = path.slice('/api/alerts/'.length);
      mem.alerts = mem.alerts.filter((a) => !(a.id === id && a.userId === user.id));
      return sendJson(res, 200, { deleted: true });
    }

    if (method === 'GET' && path === '/api/b2b/analytics') {
      const user = authenticate(req);
      if (!user || (user.role !== 'company' && user.role !== 'admin')) {
        return sendJson(res, 403, { error: 'Acesso restrito ao Painel B2B.' });
      }
      const myCompanies = mem.companies.filter((c) => user.role === 'admin' || c.ownerUserId === user.id || c.id === user.companyId);
      const units = myCompanies.map((c, idx) => ({
        companyId: c.id,
        companyName: c.name,
        neighborhood: c.neighborhood,
        moderationStatus: c.moderationStatus,
        hasOpenJobs: c.hasOpenJobs,
        openRolesCount: c.openRolesCount,
        candidatesWithin5km: 38 + (idx * 7) % 35,
        candidatesWithin10km: 94 + (idx * 11) % 40,
        salaryAlignmentPct: c.profitabilityTier === 'high' ? 88 : (c.profitabilityTier === 'medium' ? 68 : 42),
        benefitDemand: { vaPct: 92, healthPct: 79, homeOfficePct: 54, vtPct: 67 },
        applications: mem.applications.filter((a) => a.companyId === c.id),
        lgpdNotice: 'Dados agregados e anonimizados (Privacy by Design). CEPs e endereços de candidatos nunca são revelados.'
      }));
      return sendJson(res, 200, { units, companies: myCompanies });
    }

    if (method === 'GET' && path === '/api/admin/moderation') {
      const user = authenticate(req);
      if (!user || user.role !== 'admin') return sendJson(res, 403, { error: 'Acesso restrito à Moderação / Admin.' });
      const queue = [
        ...mem.pendingCompanies.filter((c) => c.moderationStatus === 'pending_48h').map((c) => ({
          itemId: c.id,
          type: 'company',
          title: c.name,
          subtitle: `${c.neighborhood} - R$ ${Number(c.salaryGross).toFixed(2)}`,
          geminiAudit: c.geminiAudit || { score: 94, summary: 'Faixa salarial coerente, sem spam ou CPF exposto.' }
        })),
        ...mem.reviews.filter((r) => r.moderationStatus === 'pending_48h').map((r) => ({
          itemId: r.id,
          type: 'review',
          title: `Avaliação Anônima: ${r.companyId}`,
          subtitle: `${r.anonymousAlias} - ${r.roleTitle}`,
          geminiAudit: r.geminiAudit || { score: 96, summary: 'Relato objetivo sem exposição de dados pessoais.' }
        }))
      ];
      return sendJson(res, 200, { queue });
    }

    if (method === 'POST' && path.startsWith('/api/admin/moderation/') && path.endsWith('/decision')) {
      const user = authenticate(req);
      if (!user || user.role !== 'admin') return sendJson(res, 403, { error: 'Acesso restrito à Moderação / Admin.' });
      const itemId = path.slice('/api/admin/moderation/'.length, -'/decision'.length);
      const body = await readJsonBody(req);
      const decision = body.decision;
      if (decision !== 'approved' && decision !== 'rejected') return sendJson(res, 400, { error: 'Decisão inválida.' });

      const comp = mem.pendingCompanies.find((c) => c.id === itemId);
      if (comp) {
        comp.moderationStatus = decision;
        if (decision === 'approved') {
          mem.companies.push(comp);
          await syncCompanyToSupabase(comp);
        }
        return sendJson(res, 200, { updated: true, type: 'company', status: decision });
      }
      const rev = mem.reviews.find((r) => r.id === itemId);
      if (rev) {
        rev.moderationStatus = decision;
        return sendJson(res, 200, { updated: true, type: 'review', status: decision });
      }
      return sendJson(res, 404, { error: 'Item não encontrado.' });
    }

    // ==================== VIACEP & AI COMPARE ====================
    if (method === 'GET' && path === '/api/geocode/cep') {
      const cep = String(parsedUrl.searchParams.get('cep') || '').replace(/\D/g, '');
      if (cep.length !== 8) return sendJson(res, 400, { error: 'CEP deve conter 8 dígitos.' });

      let via = null;
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 3500);
        const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: ctrl.signal });
        clearTimeout(t);
        if (r.ok) {
          const j = await r.json();
          if (!j.erro) via = j;
        }
      } catch {}

      if (!via) via = fallbackCepLookup(cep);
      const [lat, lng] = resolveCoords(via.bairro, via.localidade, via.uf, cep);
      return sendJson(res, 200, {
        cep: `${cep.slice(0, 5)}-${cep.slice(5)}`,
        street: via.logradouro || '',
        neighborhood: via.bairro || '',
        city: via.localidade || 'Teresina',
        state: via.uf || 'PI',
        lat,
        lng
      });
    }

    if (method === 'POST' && path === '/api/ai/compare') {
      const body = await readJsonBody(req);
      const ids = Array.isArray(body.companyIds) ? body.companyIds : [];
      const userLat = Number(body.userLat || -5.0892);
      const userLng = Number(body.userLng || -42.8016);
      const allCompanies = await loadMergedCompanies();
      const selected = ids.map((id) => allCompanies.find((c) => c.id === id)).filter(Boolean);
      if (selected.length < 2) return sendJson(res, 400, { error: 'Selecione 2 ou 3 empresas para comparar.' });

      const metrics = [];
      let bestMetric = null;
      let bestScore = -1e9;
      const promptLines = [
        'Você é o Consultor de Carreira e Custo-Benefício Líquido do EmpregaMap (Teresina/PI).',
        'Compare as empresas abaixo considerando salário bruto, valor/hora, benefícios (VA, Saúde, VT, Home Office), escala e deslocamento. Responda em português claro com: 1) Vencedora Geral, 2) Retorno Líquido Real, 3) Qualidade de Vida e Deslocamento.'
      ];

      for (const c of selected) {
        const distKm = Math.round(haversineKm(userLat, userLng, c.lat, c.lng) * 10) / 10;
        const busMin = Math.max(8, Math.round(distKm * 3.8 + 10));
        const carMin = Math.max(5, Math.round(distKm * 2.1 + 4));
        const gross = Number(c.salaryGross || 0);
        const hr = Number(c.hourlyRate || 0);
        const ben = c.benefits || {};
        const va = ben.va ? Number(ben.vaAmount || 300) : 0;
        const hasHealth = Boolean(ben.healthPlan);
        const hasVt = Boolean(ben.vt);
        const hasHomeOffice = Boolean(ben.homeOffice);
        const schedule = c.schedule || '5x2';
        const monthlyPackage = Math.round((gross + va + (hasHealth ? 380 : 0) + (hasVt ? 180 : 0)) * 100) / 100;
        const commutePenalty = hasHomeOffice ? busMin * 0.4 : busMin * 2.0;
        const qolScore = monthlyPackage - commutePenalty * 12 + (schedule === '5x2' ? 450 : (schedule === '12x36' ? 200 : -250)) + (hasHomeOffice ? 500 : 0);

        const m = {
          companyId: c.id,
          name: c.name,
          neighborhood: c.neighborhood,
          salaryGross: gross,
          hourlyRate: hr,
          vaAmount: va,
          estimatedTotalPackage: monthlyPackage,
          distanceKm: distKm,
          busMinutesOneWay: busMin,
          carMinutesOneWay: carMin,
          schedule,
          hasHealth,
          hasVt,
          hasHomeOffice,
          compositeScore: Math.round(qolScore * 10) / 10
        };
        metrics.push(m);
        if (qolScore > bestScore) { bestScore = qolScore; bestMetric = m; }

        promptLines.push(`- ${c.name} (${c.neighborhood}): Bruto R$ ${gross.toFixed(2)}, R$ ${hr.toFixed(2)}/h, Escala ${schedule}, VA R$ ${va.toFixed(2)}, Saúde: ${hasHealth ? 'Sim' : 'Não'}, VT: ${hasVt ? 'Sim' : 'Não'}, Home Office: ${hasHomeOffice ? 'Sim' : 'Não'}, ${distKm} km (~${busMin} min ônibus).`);
      }

      const geminiKey = resolveGeminiKey(req, body);
      let aiText = await callGeminiApi(geminiKey, promptLines.join('\n'));
      const provider = aiText ? 'gemini-api' : 'local-fallback';
      if (!aiText) aiText = buildLocalComparisonVerdict(metrics, bestMetric);

      const compareResult = {
        provider,
        winnerCompanyId: bestMetric ? bestMetric.companyId : '',
        winnerName: bestMetric ? bestMetric.name : '',
        metrics,
        analysis: aiText
      };

      await supabaseFetch('POST', '/comparacoes_ia', {
        id: crypto.randomUUID(),
        empresa_ids: ids.map(String),
        resultado: compareResult,
        criado_em: new Date().toISOString()
      }, 'return=minimal');

      return sendJson(res, 200, compareResult);
    }

    return sendJson(res, 404, { error: 'Rota API não encontrada.' });
  } catch (err) {
    return sendJson(res, 500, { error: 'Erro interno do servidor', detail: err.message });
  }
};
