import { apiFetch, getToken, setToken, lookupCepAndCoords } from './api.js';
import { TERESINA_CENTER, haversineKm, estimateCommute, formatMoney, maskCep, escapeHtml, isInPiauiRegion } from './geo.js';
import { TERESINA_FALLBACK_COMPANIES } from './seed-teresina.js';
import { initMap, setMapTheme, invalidateMapSize, centerMapOn, updateResidenceMarker, renderCompanyMarkers } from './map.js';
import {
  openAuthModal,
  openLocationPermissionModal,
  openProfileModal,
  openLgpdModal,
  openCompanyDetailModal,
  openAiCompareModal,
  openNewCompanyModal,
  openB2BModal,
  openAdminModerationModal,
  openAlertsModal
} from './modals.js';

const state = {
  theme: localStorage.getItem('empregamap_theme') || 'light',
  user: null,
  publicConfig: {},
  companies: [],
  filteredCompanies: [],
  selectedCompanyId: null,
  compareIds: [],
  baseLocation: {
    lat: TERESINA_CENTER.lat,
    lng: TERESINA_CENTER.lng,
    label: 'Centro, Teresina/PI',
    source: 'default'
  },
  filters: {
    status: 'open',
    schedules: new Set(),
    benefits: new Set()
  },
  sidebarCollapsed: false,
  mobileSheetMode: 'half'
};

function toast(msg, type = 'info') {
  const stack = document.getElementById('toastStack');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('empregamap_theme', theme);
  document.getElementById('sunIcon').classList.toggle('hidden', theme === 'light');
  document.getElementById('moonIcon').classList.toggle('hidden', theme === 'dark');
  setMapTheme(theme);
}

function computeDistancesAndFilter() {
  const { lat, lng } = state.baseLocation;
  const enriched = state.companies.map((c) => {
    const dist = haversineKm(lat, lng, c.lat, c.lng);
    return Object.assign({}, c, { _distanceKm: Number(dist.toFixed(1)) });
  });

  enriched.sort((a, b) => {
    if (a._distanceKm !== b._distanceKm) return a._distanceKm - b._distanceKm;
    return (b.hasOpenJobs ? 1 : 0) - (a.hasOpenJobs ? 1 : 0);
  });

  state.companies = enriched;
  state.filteredCompanies = enriched.filter((c) => {
    if (state.filters.status === 'open' && !c.hasOpenJobs) return false;
    if (state.filters.schedules.size > 0 && !state.filters.schedules.has(c.schedule)) return false;
    const b = c.benefits || {};
    for (const ben of state.filters.benefits) {
      if (!b[ben]) return false;
    }
    return true;
  });

  renderSidebarList();
  renderCompanyMarkers(state.filteredCompanies, state.selectedCompanyId, state.baseLocation);
  if (state.selectedCompanyId) {
    const stillVisible = state.filteredCompanies.find((c) => c.id === state.selectedCompanyId);
    if (stillVisible) renderCompactCard(stillVisible);
    else hideCompactCard();
  }
}

function renderSidebarList() {
  const list = document.getElementById('companyList');
  const sub = document.getElementById('panelSubtitle');
  const baseTag = document.getElementById('baseSummaryTag');

  sub.textContent = `${state.filteredCompanies.length} empresas • por proximidade`;
  baseTag.textContent = state.baseLocation.label;

  if (state.filteredCompanies.length === 0) {
    list.innerHTML = `
      <div style="padding:28px 12px; text-align:center; color:var(--text-soft);">
        <p style="margin:0 0 10px;">Nenhuma empresa encontrada com estes filtros.</p>
        <button type="button" id="resetFiltersBtn" class="btn btn-secondary btn-sm">Limpar Filtros</button>
      </div>
    `;
    const rf = document.getElementById('resetFiltersBtn');
    if (rf) {
      rf.onclick = () => {
        state.filters.status = 'all';
        state.filters.schedules.clear();
        state.filters.benefits.clear();
        syncFilterButtons();
        computeDistancesAndFilter();
      };
    }
    return;
  }

  list.innerHTML = state.filteredCompanies.map((c) => {
    const commute = estimateCommute(c._distanceKm);
    const b = c.benefits || {};
    const isSel = c.id === state.selectedCompanyId;
    const hourlyStr = Number(c.hourlyRate || 0).toFixed(2).replace('.', ',');

    // Cards limpos: apenas destaques essenciais na lista lateral
    const highlights = [];
    if (c.hasOpenJobs) highlights.push(`<span class="tag-mini open-status">${c.openRolesCount} vagas</span>`);
    else highlights.push(`<span class="tag-mini">Mapeada</span>`);
    if (b.va) highlights.push(`<span class="tag-mini">VA ${formatMoney(b.vaAmount)}</span>`);
    if (b.healthPlan) highlights.push(`<span class="tag-mini">Saúde</span>`);
    if (b.homeOffice) highlights.push(`<span class="tag-mini yes">Home Office</span>`);

    return `
      <article class="company-card ${isSel ? 'selected' : ''}" data-cid="${c.id}">
        <div class="company-card-top">
          <div class="comp-logo open-detail-trigger" data-cid="${c.id}" style="background:${escapeHtml(c.logoColor || '#0F4C81')};">${escapeHtml(c.logoText)}</div>
          <div class="comp-card-title-wrap">
            <button type="button" class="comp-name-btn open-detail-trigger" data-cid="${c.id}">${escapeHtml(c.name)}</button>
            <div class="comp-meta-line">${escapeHtml(c.neighborhood)} • ${c.verificationSeal === 'rh_confirmed' ? 'RH Confirmado' : 'Colaborativo'}</div>
          </div>
          <div class="salary-badge tier-${c.profitabilityTier} tabular-nums">
            <div>${formatMoney(c.salaryGross)}</div>
            <small>R$ ${hourlyStr}/h</small>
          </div>
        </div>

        <div class="comp-commute-row tabular-nums">
          <span><strong>${commute.distanceKm} km</strong> • 🚌 ${commute.busLabel} • 🚗 ${commute.carLabel}</span>
          <span>Escala ${escapeHtml(c.schedule)}</span>
        </div>

        <div class="comp-tags-row">${highlights.join('')}</div>
      </article>
    `;
  }).join('');

  list.querySelectorAll('.company-card').forEach((card) => {
    card.onclick = (e) => {
      const trigger = e.target.closest('.open-detail-trigger');
      const cid = card.dataset.cid;
      if (trigger) {
        const comp = state.companies.find((x) => x.id === cid);
        if (comp) openCompanyDetailModal(ctx, comp);
      } else {
        selectCompany(cid, true);
      }
    };
  });
}

function renderCompactCard(company) {
  const dock = document.getElementById('compactCardContainer');
  const commute = estimateCommute(company._distanceKm);
  const b = company.benefits || {};
  const hourlyStr = Number(company.hourlyRate || 0).toFixed(2).replace('.', ',');
  const inCmp = state.compareIds.includes(company.id);

  dock.innerHTML = `
    <div class="compact-header">
      <div class="compact-title-group" id="compactOpenDetail" title="Clique para abrir a ficha completa">
        <div class="comp-logo" style="background:${escapeHtml(company.logoColor || '#0F4C81')};">${escapeHtml(company.logoText)}</div>
        <div>
          <strong style="font-size:15px; display:block;">${escapeHtml(company.name)}</strong>
          <small style="color:var(--text-soft);">${escapeHtml(company.neighborhood)} • ${escapeHtml(company.sector)}</small>
        </div>
      </div>
      <button type="button" id="compactCloseBtn" class="compact-close" aria-label="Fechar card">&times;</button>
    </div>

    <div style="margin-top:8px; display:flex; align-items:center; justify-content:space-between; gap:8px;">
      <span class="seal-badge ${company.verificationSeal === 'rh_confirmed' ? 'seal-rh' : 'seal-collab'}">
        ${company.verificationSeal === 'rh_confirmed' ? '✓ Confirmado pelo RH' : '✓ Colaborativo Verificado'}
      </span>
      <span class="tag-mini ${company.hasOpenJobs ? 'open-status' : ''}">
        ${company.hasOpenJobs ? `${company.openRolesCount} vagas abertas` : 'Apenas mapeada'}
      </span>
    </div>

    <div class="compact-metrics-grid tabular-nums">
      <div class="metric-box">
        <small>Salário Bruto &amp; Valor/Hora</small>
        <strong class="tier-${company.profitabilityTier}" style="background:none; padding:0;">${formatMoney(company.salaryGross)} • R$ ${hourlyStr}/h</strong>
      </div>
      <div class="metric-box">
        <small>Trajeto (${commute.distanceKm} km)</small>
        <strong>🚶 ${commute.walkLabel} • 🚌 ${commute.busLabel} • 🚗 ${commute.carLabel}</strong>
      </div>
    </div>

    <div class="comp-tags-row" style="margin-top:10px;">
      <span class="tag-mini ${b.va ? 'yes' : 'no'}">VA: ${b.va ? formatMoney(b.vaAmount) : 'Não'}</span>
      <span class="tag-mini ${b.healthPlan ? 'yes' : 'no'}">Saúde: ${b.healthPlan ? 'Sim' : 'Não'}</span>
      <span class="tag-mini ${b.vt ? 'yes' : 'no'}">VT: ${b.vt ? 'Sim' : 'Não'}</span>
      <span class="tag-mini ${b.homeOffice ? 'yes' : 'no'}">Home Office: ${b.homeOffice ? 'Sim' : 'Não'}</span>
    </div>

    <div class="compact-actions">
      <button type="button" id="compactDetailBtn" class="btn btn-primary btn-sm">Ver Ficha Completa</button>
      <button type="button" id="compactCompareBtn" class="btn ${inCmp ? 'btn-compare-active' : 'btn-outline-accent'} btn-sm">${inCmp ? '✓ Selecionada' : '+ Comparar IA'}</button>
    </div>
  `;

  dock.classList.remove('hidden');

  document.getElementById('compactCloseBtn').onclick = hideCompactCard;
  document.getElementById('compactOpenDetail').onclick = () => openCompanyDetailModal(ctx, company);
  document.getElementById('compactDetailBtn').onclick = () => openCompanyDetailModal(ctx, company);
  document.getElementById('compactCompareBtn').onclick = () => {
    toggleCompare(company.id);
    renderCompactCard(company);
  };
}

function hideCompactCard() {
  state.selectedCompanyId = null;
  document.getElementById('compactCardContainer').classList.add('hidden');
  renderSidebarList();
  renderCompanyMarkers(state.filteredCompanies, null, state.baseLocation);
}

function selectCompany(cid, panToCompany = false) {
  state.selectedCompanyId = cid;
  const comp = state.companies.find((c) => c.id === cid);
  if (!comp) return;
  if (panToCompany) centerMapOn(comp.lat, comp.lng, 14);
  renderSidebarList();
  renderCompanyMarkers(state.filteredCompanies, cid, state.baseLocation);
  renderCompactCard(comp);
}

function syncCompareHeaderBtn() {
  const badge = document.getElementById('compareCountBadge');
  const btn = document.getElementById('openAiCompareBtn');
  if (badge) badge.textContent = `${state.compareIds.length}/3`;
  if (btn) btn.classList.toggle('has-selection', state.compareIds.length >= 2);
}

function toggleCompare(cid) {
  if (state.compareIds.includes(cid)) {
    state.compareIds = state.compareIds.filter((x) => x !== cid);
  } else {
    if (state.compareIds.length >= 3) {
      toast('Máximo de 3 empresas no Comparador IA.', 'warn');
      return;
    }
    state.compareIds.push(cid);
  }
  syncCompareHeaderBtn();
}

function syncFilterButtons() {
  document.querySelectorAll('.seg-btn[data-status]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.status === state.filters.status);
  });
  document.querySelectorAll('.chip-filter[data-schedule]').forEach((btn) => {
    btn.classList.toggle('active', state.filters.schedules.has(btn.dataset.schedule));
  });
  document.querySelectorAll('.chip-filter[data-benefit]').forEach((btn) => {
    btn.classList.toggle('active', state.filters.benefits.has(btn.dataset.benefit));
  });

  const activeCount = state.filters.schedules.size + state.filters.benefits.size;
  const badge = document.getElementById('activeFiltersBadge');
  badge.textContent = activeCount;
  badge.classList.toggle('hidden', activeCount === 0);
}

function renderAuthHeader() {
  const area = document.getElementById('authHeaderArea');
  const u = state.user;
  if (!u) {
    area.innerHTML = `<button type="button" id="openAuthBtn" class="btn btn-primary btn-sm">Entrar</button>`;
    document.getElementById('openAuthBtn').onclick = () => openAuthModal(ctx, 'login');
    return;
  }

  const displayName = u.socialName || u.fullName || u.email;
  const initials = displayName.split(' ').slice(0, 2).map((s) => s[0] || '').join('').toUpperCase();
  const roleLabel = u.role === 'admin' ? 'Moderador / Admin' : (u.role === 'company' ? 'Empresa / RH' : 'Candidato');

  area.innerHTML = `
    <div class="user-menu-wrap">
      <button type="button" id="userMenuBtn" class="user-pill-btn">
        <span class="avatar-sm">${u.avatarUrl ? `<img src="${escapeHtml(u.avatarUrl)}" alt="Avatar" style="width:100%;height:100%;object-fit:cover;">` : escapeHtml(initials)}</span>
        <span class="hide-md">${escapeHtml(displayName.split(' ')[0])}</span>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
      </button>
      <div id="userDropdown" class="user-dropdown hidden">
        <div class="dropdown-head">
          <strong>${escapeHtml(displayName)}</strong>
          <small>${escapeHtml(roleLabel)} • ${escapeHtml(u.email)}</small>
        </div>
        <button type="button" class="dropdown-item" id="menuProfileBtn">Meu Perfil &amp; CEP</button>
        <button type="button" class="dropdown-item" id="menuAlertsBtn">Alertas de Proximidade</button>
        <button type="button" class="dropdown-item" id="menuNewCompBtn">+ Cadastrar Empresa / Vaga</button>
        <button type="button" class="dropdown-item" id="menuLgpdBtn">Privacidade &amp; LGPD</button>
        ${(u.role === 'company' || u.role === 'admin') ? `<button type="button" class="dropdown-item" id="menuB2BBtn">Painel B2B &amp; Analytics</button>` : ''}
        ${u.role === 'admin' ? `<button type="button" class="dropdown-item" id="menuModerationBtn">Fila 48h &amp; Verificação</button>` : ''}
        <button type="button" class="dropdown-item danger" id="menuLogoutBtn">Sair da Conta</button>
      </div>
    </div>
  `;

  const dd = document.getElementById('userDropdown');
  document.getElementById('userMenuBtn').onclick = (e) => {
    e.stopPropagation();
    dd.classList.toggle('hidden');
  };

  document.getElementById('menuProfileBtn').onclick = () => { dd.classList.add('hidden'); openProfileModal(ctx); };
  document.getElementById('menuAlertsBtn').onclick = () => { dd.classList.add('hidden'); openAlertsModal(ctx); };
  document.getElementById('menuNewCompBtn').onclick = () => { dd.classList.add('hidden'); openNewCompanyModal(ctx); };
  document.getElementById('menuLgpdBtn').onclick = () => { dd.classList.add('hidden'); openLgpdModal(ctx); };
  const b2bBtn = document.getElementById('menuB2BBtn');
  if (b2bBtn) b2bBtn.onclick = () => { dd.classList.add('hidden'); openB2BModal(ctx); };
  const modBtn = document.getElementById('menuModerationBtn');
  if (modBtn) modBtn.onclick = () => { dd.classList.add('hidden'); openAdminModerationModal(ctx); };
  document.getElementById('menuLogoutBtn').onclick = async () => {
    setToken('');
    await ctx.onLoggedOut();
    toast('Sessão encerrada.', 'info');
  };
}

async function setBaseLocation(loc, isGps = false) {
  state.baseLocation = loc;
  document.getElementById('baseAddressInput').value = loc.cep ? `${loc.cep} — ${loc.neighborhood || loc.city}` : loc.label;
  updateResidenceMarker(loc);
  centerMapOn(loc.lat, loc.lng, 13);
  document.getElementById('expansionBanner').classList.toggle('hidden', isInPiauiRegion(loc.lat, loc.lng));
  computeDistancesAndFilter();

  if (state.user) {
    try {
      const payload = {
        lat: loc.lat,
        lng: loc.lng,
        needsLocationOnboarding: false
      };
      if (loc.cep) {
        payload.cep = loc.cep;
        payload.street = loc.street || state.user.street;
        payload.neighborhood = loc.neighborhood || state.user.neighborhood;
        payload.city = loc.city || state.user.city;
        payload.state = loc.state || state.user.state;
      }
      if (isGps) {
        payload.consents = Object.assign({}, state.user.consents || {}, { gpsRealtime: true });
      }
      const res = await apiFetch('/api/me', { method: 'PUT', body: JSON.stringify(payload) });
      state.user = res.user;
    } catch {}
  }
}

async function reloadCompanies() {
  try {
    const data = await apiFetch('/api/companies');
    const list = Array.isArray(data && data.companies) ? data.companies : [];
    state.companies = list.length > 0 ? list : TERESINA_FALLBACK_COMPANIES.map((c) => Object.assign({}, c));
  } catch {
    state.companies = TERESINA_FALLBACK_COMPANIES.map((c) => Object.assign({}, c));
  }
  computeDistancesAndFilter();
}

async function refreshAlertsCount() {
  const badge = document.getElementById('alertsCountBadge');
  if (!state.user) {
    badge.classList.add('hidden');
    return;
  }
  try {
    const res = await apiFetch('/api/alerts');
    const count = (res.alerts || []).length;
    badge.classList.toggle('hidden', count === 0);
  } catch {
    badge.classList.add('hidden');
  }
}

const ctx = {
  state,
  toast,
  setBaseLocation,
  reloadCompanies,
  refreshAlertsCount,
  selectCompany,
  toggleCompare,
  isInCompare: (id) => state.compareIds.includes(id),
  setCompareIds: (ids) => {
    state.compareIds = ids;
    syncCompareHeaderBtn();
  },
  onAuthenticated: async (user, triggerLocationOnboarding) => {
    state.user = user;
    renderAuthHeader();
    await refreshAlertsCount();

    if (user.lat && user.lng && (user.lat !== 0 || user.lng !== 0)) {
      await setBaseLocation({
        lat: user.lat,
        lng: user.lng,
        cep: user.cep,
        neighborhood: user.neighborhood,
        city: user.city,
        label: user.cep ? `${user.neighborhood || user.city} (${user.cep})` : 'Minha Residência',
        source: user.cep ? 'cep' : 'gps'
      });
    }

    toast(`Bem-vindo(a), ${user.socialName || user.fullName}!`, 'success');
    if (triggerLocationOnboarding || user.needsLocationOnboarding) {
      openLocationPermissionModal(ctx);
    }
  },
  onUserUpdated: async (user) => {
    state.user = user;
    renderAuthHeader();
    if (user.lat && user.lng && (user.lat !== 0 || user.lng !== 0)) {
      state.baseLocation = {
        lat: user.lat,
        lng: user.lng,
        cep: user.cep,
        neighborhood: user.neighborhood,
        city: user.city,
        label: user.cep ? `${user.neighborhood || user.city} (${user.cep})` : 'Minha Residência',
        source: user.cep ? 'cep' : 'gps'
      };
      updateResidenceMarker(state.baseLocation);
      centerMapOn(state.baseLocation.lat, state.baseLocation.lng, 13);
      computeDistancesAndFilter();
    }
  },
  onLoggedOut: async () => {
    state.user = null;
    renderAuthHeader();
    await refreshAlertsCount();
  }
};

function initCookieBanner() {
  if (localStorage.getItem('empregamap_cookie_decided')) return;
  const banner = document.getElementById('cookieBanner');
  banner.classList.remove('hidden');

  document.getElementById('cookieEssentialBtn').onclick = () => {
    localStorage.setItem('empregamap_cookie_decided', 'essential');
    localStorage.setItem('empregamap_cookie_consents', JSON.stringify({ gpsRealtime: false, storeResidenceAddress: false, shareResumeOnApply: false, proximityAlerts: false }));
    banner.classList.add('hidden');
    toast('Preferência salva: apenas cookies essenciais ativos.', 'info');
  };

  document.getElementById('cookieAcceptAllBtn').onclick = () => {
    localStorage.setItem('empregamap_cookie_decided', 'all');
    localStorage.setItem('empregamap_cookie_consents', JSON.stringify({ gpsRealtime: true, storeResidenceAddress: true, shareResumeOnApply: true, proximityAlerts: true }));
    banner.classList.add('hidden');
  };

  document.getElementById('cookieCustomizeBtn').onclick = () => {
    localStorage.setItem('empregamap_cookie_decided', 'custom');
    banner.classList.add('hidden');
    openLgpdModal(ctx);
  };
}

function bindEvents() {
  document.getElementById('themeToggleBtn').onclick = () => {
    applyTheme(state.theme === 'light' ? 'dark' : 'light');
  };

  document.getElementById('brandHomeBtn').onclick = (e) => {
    e.preventDefault();
    centerMapOn(state.baseLocation.lat, state.baseLocation.lng, 13);
  };

  document.getElementById('toggleSidebarBtn').onclick = () => {
    state.sidebarCollapsed = !state.sidebarCollapsed;
    document.getElementById('sidePanel').classList.toggle('collapsed', state.sidebarCollapsed);
    invalidateMapSize();
  };

  document.getElementById('mobileSheetHandle').onclick = () => {
    const panel = document.getElementById('sidePanel');
    if (state.mobileSheetMode === 'half') state.mobileSheetMode = 'expanded';
    else if (state.mobileSheetMode === 'expanded') state.mobileSheetMode = 'minimized';
    else state.mobileSheetMode = 'half';

    panel.classList.remove('mobile-minimized', 'mobile-expanded');
    if (state.mobileSheetMode === 'minimized') panel.classList.add('mobile-minimized');
    if (state.mobileSheetMode === 'expanded') panel.classList.add('mobile-expanded');
    invalidateMapSize();
  };

  // Filter popover toggle
  const pop = document.getElementById('filterPopover');
  document.getElementById('toggleFiltersBtn').onclick = (e) => {
    e.stopPropagation();
    pop.classList.toggle('hidden');
  };
  pop.onclick = (e) => e.stopPropagation();

  document.addEventListener('click', () => {
    pop.classList.add('hidden');
    const dd = document.getElementById('userDropdown');
    if (dd) dd.classList.add('hidden');
  });

  document.getElementById('clearFiltersBtn').onclick = () => {
    state.filters.schedules.clear();
    state.filters.benefits.clear();
    syncFilterButtons();
    computeDistancesAndFilter();
  };

  const baseInput = document.getElementById('baseAddressInput');
  baseInput.oninput = () => {
    if (/^\d{0,5}-?\d{0,3}$/.test(baseInput.value.trim())) {
      baseInput.value = maskCep(baseInput.value);
    }
  };

  const applyBaseFromInput = async () => {
    const val = baseInput.value.trim();
    const digits = val.replace(/\D/g, '');
    if (digits.length === 8) {
      try {
        const g = await lookupCepAndCoords(digits);
        await setBaseLocation({
          lat: g.lat,
          lng: g.lng,
          cep: g.cep,
          street: g.street,
          neighborhood: g.neighborhood,
          city: g.city,
          state: g.state,
          label: `${g.neighborhood || g.city} (${g.cep})`,
          source: 'cep'
        }, false);
        toast(`Endereço base atualizado: ${g.street || g.neighborhood} — ${g.city}/${g.state}`, 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }

    const low = val.toLowerCase();
    const presets = {
      ininga: { lat: -5.0645, lng: -42.7895, label: 'Ininga, Teresina/PI' },
      fatima: { lat: -5.0738, lng: -42.7908, label: 'Fátima, Teresina/PI' },
      'fátima': { lat: -5.0738, lng: -42.7908, label: 'Fátima, Teresina/PI' },
      joquei: { lat: -5.0772, lng: -42.7825, label: 'Jóquei, Teresina/PI' },
      'jóquei': { lat: -5.0772, lng: -42.7825, label: 'Jóquei, Teresina/PI' },
      dirceu: { lat: -5.1088, lng: -42.7520, label: 'Dirceu, Teresina/PI' },
      centro: { lat: -5.0892, lng: -42.8016, label: 'Centro, Teresina/PI' },
      sul: { lat: -5.1285, lng: -42.7945, label: 'Zona Sul, Teresina/PI' },
      distrito: { lat: -5.1475, lng: -42.7785, label: 'Distrito Industrial, Teresina/PI' }
    };
    const matchKey = Object.keys(presets).find((k) => low.includes(k));
    if (matchKey) {
      const p = presets[matchKey];
      await setBaseLocation({ lat: p.lat, lng: p.lng, label: p.label, source: 'cep' }, false);
      toast(`Ponto base ajustado para ${p.label}`, 'success');
    } else {
      toast('Digite um CEP de 8 dígitos (ex: 64049-510) ou um bairro de Teresina.', 'warn');
    }
  };

  document.getElementById('applyBaseCepBtn').onclick = applyBaseFromInput;
  baseInput.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      applyBaseFromInput();
    }
  };

  document.getElementById('useGpsBtn').onclick = () => {
    if (!navigator.geolocation) {
      toast('GPS não suportado neste navegador.', 'warn');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        await setBaseLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: 'GPS Atual',
          source: 'gps'
        }, true);
        toast('Mapa centralizado na sua localização GPS atual!', 'success');
      },
      () => toast('Não foi possível obter GPS. Informe seu CEP no campo de endereço base.', 'warn'),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  document.querySelectorAll('.seg-btn[data-status]').forEach((btn) => {
    btn.onclick = () => {
      state.filters.status = btn.dataset.status;
      syncFilterButtons();
      computeDistancesAndFilter();
    };
  });

  document.querySelectorAll('.chip-filter[data-schedule]').forEach((btn) => {
    btn.onclick = () => {
      const s = btn.dataset.schedule;
      if (state.filters.schedules.has(s)) state.filters.schedules.delete(s);
      else state.filters.schedules.add(s);
      syncFilterButtons();
      computeDistancesAndFilter();
    };
  });

  document.querySelectorAll('.chip-filter[data-benefit]').forEach((btn) => {
    btn.onclick = () => {
      const b = btn.dataset.benefit;
      if (state.filters.benefits.has(b)) state.filters.benefits.delete(b);
      else state.filters.benefits.add(b);
      syncFilterButtons();
      computeDistancesAndFilter();
    };
  });

  document.getElementById('openAiCompareBtn').onclick = () => openAiCompareModal(ctx);
  document.getElementById('openAlertsBtn').onclick = () => openAlertsModal(ctx);
  document.getElementById('openNewCompanyBtn').onclick = () => {
    pop.classList.add('hidden');
    openNewCompanyModal(ctx);
  };
  document.getElementById('panelLgpdBtn').onclick = () => openLgpdModal(ctx);
}

async function bootstrap() {
  applyTheme(state.theme);
  bindEvents();
  initCookieBanner();

  try {
    state.publicConfig = await apiFetch('/api/config/public');
  } catch {
    state.publicConfig = {};
  }

  const tileUrls = (state.publicConfig.cartoTileLight && state.publicConfig.cartoTileDark)
    ? { light: state.publicConfig.cartoTileLight, dark: state.publicConfig.cartoTileDark }
    : null;

  initMap({
    theme: state.theme,
    tileUrls,
    onSelectCompany: (cid) => selectCompany(cid, false),
    onRegionChange: (outOfRegion) => {
      document.getElementById('expansionBanner').classList.toggle('hidden', !outOfRegion);
    }
  });

  if (getToken()) {
    try {
      const me = await apiFetch('/api/me');
      state.user = me.user;
      if (me.user.lat && me.user.lng && (me.user.lat !== 0 || me.user.lng !== 0)) {
        state.baseLocation = {
          lat: me.user.lat,
          lng: me.user.lng,
          cep: me.user.cep,
          neighborhood: me.user.neighborhood,
          city: me.user.city,
          label: me.user.cep ? `${me.user.neighborhood || me.user.city} (${me.user.cep})` : 'Minha Residência',
          source: me.user.cep ? 'cep' : 'gps'
        };
      }
    } catch {
      setToken('');
    }
  }

  renderAuthHeader();
  updateResidenceMarker(state.baseLocation);
  centerMapOn(state.baseLocation.lat, state.baseLocation.lng, 13);
  await reloadCompanies();
  await refreshAlertsCount();
}

bootstrap();
