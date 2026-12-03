import { apiFetch, lookupCepAndCoords, setToken } from './api.js';
import { escapeHtml, formatMoney, formatMoneyExact, maskCep, estimateCommute, tierLabel } from './geo.js';

const modalRoot = () => document.getElementById('modalRoot');

export function closeModal() {
  const root = modalRoot();
  root.classList.add('hidden');
  root.innerHTML = '';
}

function showModal(html, sizeClass = '') {
  const root = modalRoot();
  root.innerHTML = `<div class="modal-card ${sizeClass}">${html}</div>`;
  root.classList.remove('hidden');
  root.onclick = (e) => {
    if (e.target === root) closeModal();
  };
  const closeBtn = root.querySelector('[data-close-modal]');
  if (closeBtn) closeBtn.onclick = closeModal;
}

// ==================== 1. AUTH MODAL ====================

export function openAuthModal(ctx, initialTab = 'login') {
  let tab = initialTab;

  const render = () => {
    showModal(`
      <div class="modal-header">
        <h2>Acesso ao EmpregaMap</h2>
        <button type="button" class="compact-close" data-close-modal aria-label="Fechar">&times;</button>
      </div>
      <div class="modal-body">
        <div class="tabs">
          <button type="button" class="tab-btn ${tab === 'login' ? 'active' : ''}" data-tab="login">Entrar</button>
          <button type="button" class="tab-btn ${tab === 'register' ? 'active' : ''}" data-tab="register">Criar Nova Conta</button>
          <button type="button" class="tab-btn ${tab === 'forgot' ? 'active' : ''}" data-tab="forgot">Recuperar Senha</button>
        </div>

        ${tab === 'login' ? `
          <button type="button" id="googleOauthBtn" class="google-btn">
            <svg width="18" height="18" viewBox="0 0 24 24"><path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-2H12z"/></svg>
            <span>Continuar com o Google</span>
          </button>
          <div class="or-divider">ou entre com seu e-mail</div>
          <form id="loginForm" class="form-grid">
            <div class="field full">
              <label for="loginEmail">E-mail</label>
              <input id="loginEmail" type="email" class="input" required placeholder="seu@email.com" />
            </div>
            <div class="field full">
              <label for="loginPassword">Senha</label>
              <input id="loginPassword" type="password" class="input" required placeholder="••••••••" />
            </div>
            <div class="full" style="display:flex; justify-content:space-between; align-items:center;">
              <button type="button" class="link-inline" id="goForgotLink">Esqueci minha senha</button>
              <button type="submit" class="btn btn-primary btn-md">Entrar na Conta</button>
            </div>
          </form>

          <div class="quick-login-box">
            <h4>Credenciais de Teste Visíveis — Preencher Acesso Rápido</h4>
            <div class="quick-login-list">
              <div class="quick-login-row">
                <div><strong>Empresa / RH:</strong> <span class="tabular-nums">rh@techpiaui.com.br</span> | <span class="tabular-nums">Empresa@2026</span></div>
                <button type="button" class="btn btn-secondary btn-sm quick-fill" data-email="rh@techpiaui.com.br" data-pass="Empresa@2026">Preencher Acesso Rápido</button>
              </div>
              <div class="quick-login-row">
                <div><strong>Candidato:</strong> <span class="tabular-nums">candidato@empregamap.com.br</span> | <span class="tabular-nums">Candidato@2026</span></div>
                <button type="button" class="btn btn-secondary btn-sm quick-fill" data-email="candidato@empregamap.com.br" data-pass="Candidato@2026">Preencher Acesso Rápido</button>
              </div>
              <div class="quick-login-row">
                <div><strong>Moderador / Admin:</strong> <span class="tabular-nums">admin@empregamap.com.br</span> | <span class="tabular-nums">Admin@2026</span></div>
                <button type="button" class="btn btn-secondary btn-sm quick-fill" data-email="admin@empregamap.com.br" data-pass="Admin@2026">Preencher Acesso Rápido</button>
              </div>
            </div>
          </div>
        ` : ''}

        ${tab === 'register' ? `
          <button type="button" id="googleOauthBtn" class="google-btn">
            <svg width="18" height="18" viewBox="0 0 24 24"><path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-2H12z"/></svg>
            <span>Continuar com o Google</span>
          </button>
          <div class="or-divider">ou cadastre-se com e-mail</div>
          <form id="registerForm" class="form-grid">
            <div class="field">
              <label for="regName">Nome Completo / Nome Social *</label>
              <input id="regName" class="input" required placeholder="Ex: Ana Beatriz Silva" />
            </div>
            <div class="field">
              <label for="regRole">Tipo de Perfil *</label>
              <select id="regRole" class="select">
                <option value="candidate">Candidato / Trabalhador</option>
                <option value="company">Empresa / RH (Painel B2B)</option>
              </select>
            </div>
            <div class="field full">
              <label for="regEmail">E-mail *</label>
              <input id="regEmail" type="email" class="input" required placeholder="nome@exemplo.com" />
            </div>
            <div class="field full">
              <label for="regPass">Senha Forte * (mín. 8 caracteres, maiúscula, minúscula, número e símbolo)</label>
              <input id="regPass" type="password" class="input" required placeholder="Ex: MinhaSenha@2026" />
              <small id="passStrengthHint" style="color:var(--text-soft); font-size:11.5px;">Inclua A-Z, a-z, 0-9 e caractere especial.</small>
            </div>
            <div class="field full" style="gap:8px; margin-top:4px;">
              <label class="checkbox-row">
                <input type="checkbox" id="acceptTerms" required />
                <span>Li e aceito os <strong>Termos de Uso</strong> do EmpregaMap (verificação salarial transparente e regras anti-spam).</span>
              </label>
              <label class="checkbox-row">
                <input type="checkbox" id="acceptLgpd" required />
                <span>Li e consinto com a <strong>Política de Privacidade (LGPD — Lei nº 13.709/2018)</strong> para tratamento dos meus dados de conta.</span>
              </label>
            </div>
            <div class="full" style="display:flex; justify-content:flex-end;">
              <button type="submit" class="btn btn-primary btn-md">Criar Conta e Continuar</button>
            </div>
          </form>
        ` : ''}

        ${tab === 'forgot' ? `
          <form id="forgotForm" class="form-grid">
            <div class="field full">
              <label for="forgotEmail">Informe o e-mail da sua conta</label>
              <input id="forgotEmail" type="email" class="input" required placeholder="seu@email.com" />
            </div>
            <div class="full" style="display:flex; justify-content:flex-end;">
              <button type="submit" class="btn btn-secondary btn-md">Gerar Código de Recuperação</button>
            </div>
          </form>
          <div id="resetStepBox" class="hidden" style="margin-top:14px; padding-top:14px; border-top:1px solid var(--border);">
            <form id="resetForm" class="form-grid">
              <div class="field">
                <label for="resetCode">Código Recebido</label>
                <input id="resetCode" class="input tabular-nums" required />
              </div>
              <div class="field">
                <label for="resetNewPass">Nova Senha Forte</label>
                <input id="resetNewPass" type="password" class="input" required />
              </div>
              <div class="full" style="display:flex; justify-content:flex-end;">
                <button type="submit" class="btn btn-primary btn-md">Redefinir Senha</button>
              </div>
            </form>
          </div>
        ` : ''}
      </div>
    `);

    const root = modalRoot();
    root.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.onclick = () => {
        tab = btn.dataset.tab;
        render();
      };
    });

    const goForgot = root.querySelector('#goForgotLink');
    if (goForgot) goForgot.onclick = () => { tab = 'forgot'; render(); };

    root.querySelectorAll('.quick-fill').forEach((btn) => {
      btn.onclick = () => {
        root.querySelector('#loginEmail').value = btn.dataset.email;
        root.querySelector('#loginPassword').value = btn.dataset.pass;
        ctx.toast('Credenciais preenchidas. Clique em "Entrar na Conta".', 'success');
      };
    });

    const gBtn = root.querySelector('#googleOauthBtn');
    if (gBtn) {
      gBtn.onclick = () => openGoogleConsentDialog(ctx);
    }

    const loginForm = root.querySelector('#loginForm');
    if (loginForm) {
      loginForm.onsubmit = async (e) => {
        e.preventDefault();
        try {
          const data = await apiFetch('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({
              email: root.querySelector('#loginEmail').value,
              password: root.querySelector('#loginPassword').value
            })
          });
          setToken(data.token);
          closeModal();
          await ctx.onAuthenticated(data.user, false);
        } catch (err) {
          ctx.toast(err.message, 'error');
        }
      };
    }

    const regPass = root.querySelector('#regPass');
    if (regPass) {
      regPass.oninput = () => {
        const v = regPass.value;
        const ok = v.length >= 8 && /[A-Z]/.test(v) && /[a-z]/.test(v) && /\d/.test(v) && /[^A-Za-z0-9]/.test(v);
        const hint = root.querySelector('#passStrengthHint');
        hint.textContent = ok ? 'Senha forte válida.' : 'Faltam requisitos: A-Z, a-z, 0-9, símbolo e 8+ caracteres.';
        hint.style.color = ok ? 'var(--profit-high)' : 'var(--profit-med)';
      };
    }

    const regForm = root.querySelector('#registerForm');
    if (regForm) {
      regForm.onsubmit = async (e) => {
        e.preventDefault();
        try {
          const data = await apiFetch('/api/auth/register', {
            method: 'POST',
            body: JSON.stringify({
              fullName: root.querySelector('#regName').value,
              role: root.querySelector('#regRole').value,
              email: root.querySelector('#regEmail').value,
              password: root.querySelector('#regPass').value,
              termsAccepted: root.querySelector('#acceptTerms').checked,
              lgpdAccepted: root.querySelector('#acceptLgpd').checked
            })
          });
          setToken(data.token);
          closeModal();
          await ctx.onAuthenticated(data.user, true);
        } catch (err) {
          ctx.toast(err.message, 'error');
        }
      };
    }

    const forgotForm = root.querySelector('#forgotForm');
    if (forgotForm) {
      forgotForm.onsubmit = async (e) => {
        e.preventDefault();
        const email = root.querySelector('#forgotEmail').value;
        try {
          const r = await apiFetch('/api/auth/forgot-password', {
            method: 'POST',
            body: JSON.stringify({ email })
          });
          root.querySelector('#resetStepBox').classList.remove('hidden');
          root.querySelector('#resetCode').value = r.previewCode || '';
          ctx.toast(`Código de recuperação gerado: ${r.previewCode}`, 'success');
        } catch (err) {
          ctx.toast(err.message, 'error');
        }
      };

      const resetForm = root.querySelector('#resetForm');
      resetForm.onsubmit = async (e) => {
        e.preventDefault();
        try {
          await apiFetch('/api/auth/reset-password', {
            method: 'POST',
            body: JSON.stringify({
              email: root.querySelector('#forgotEmail').value,
              code: root.querySelector('#resetCode').value,
              newPassword: root.querySelector('#resetNewPass').value
            })
          });
          ctx.toast('Senha redefinida com sucesso! Faça login.', 'success');
          tab = 'login';
          render();
        } catch (err) {
          ctx.toast(err.message, 'error');
        }
      };
    }
  };

  render();
}

function openGoogleConsentDialog(ctx) {
  const pub = ctx.state.publicConfig || {};
  const gClientId = pub.googleClientValid ? pub.googleClientId : '';
  const hasGis = !!(gClientId && window.google && window.google.accounts && window.google.accounts.oauth2);

  showModal(`
    <div class="modal-header">
      <h2>Entrar com o Google</h2>
      <button type="button" class="compact-close" data-close-modal>&times;</button>
    </div>
    <div class="modal-body">
      ${hasGis ? `
        <div style="margin-bottom:14px;">
          <button type="button" id="gisPopupBtn" class="google-btn">
            <svg width="18" height="18" viewBox="0 0 24 24"><path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-2H12z"/></svg>
            <span>Conectar minha conta Google</span>
          </button>
        </div>
        <div class="or-divider">ou selecione uma conta abaixo</div>
      ` : ''}
      <p style="margin-top:0; color:var(--text-muted);">Escolha ou informe sua conta Google para continuar:</p>
      <div class="quick-login-list" style="margin-bottom:14px;">
        <button type="button" class="quick-login-row google-preset" style="cursor:pointer; text-align:left;"
          data-name="Camila Nogueira" data-email="camila.nogueira@gmail.com"
          data-avatar="https://ui-avatars.com/api/?name=Camila+Nogueira&background=0F4C81&color=fff&size=128">
          <div style="display:flex; align-items:center; gap:10px;">
            <span class="avatar-sm">CN</span>
            <div><strong>Camila Nogueira</strong><br><small>camila.nogueira@gmail.com</small></div>
          </div>
          <span class="btn btn-primary btn-sm">Entrar</span>
        </button>
      </div>
      <form id="customGoogleForm" class="form-grid">
        <div class="field">
          <label for="gName">Nome</label>
          <input id="gName" class="input" value="Pedro Henrique PI" required />
        </div>
        <div class="field">
          <label for="gEmail">E-mail</label>
          <input id="gEmail" type="email" class="input" value="pedro.henrique.pi@gmail.com" required />
        </div>
        <div class="field full">
          <label class="checkbox-row">
            <input type="checkbox" id="gAcceptLgpd" checked required />
            <span>Concordo com os Termos de Uso e Política de Privacidade (LGPD).</span>
          </label>
        </div>
        <div class="full" style="display:flex; justify-content:flex-end; gap:8px;">
          <button type="button" class="btn btn-secondary btn-sm" id="backToAuthBtn">Voltar</button>
          <button type="submit" class="btn btn-primary btn-md">Continuar</button>
        </div>
      </form>
    </div>
  `, 'modal-sm');

  const root = modalRoot();
  root.querySelector('#backToAuthBtn').onclick = () => openAuthModal(ctx, 'login');

  const submitGoogle = async (name, email, avatar, extra = {}) => {
    try {
      const data = await apiFetch('/api/auth/google', {
        method: 'POST',
        body: JSON.stringify(Object.assign({
          name,
          email,
          avatar: avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=0F4C81&color=fff&size=128`,
          termsAccepted: true,
          lgpdAccepted: true
        }, extra))
      });
      setToken(data.token);
      closeModal();
      await ctx.onAuthenticated(data.user, data.isNewAccount || data.user.needsLocationOnboarding);
    } catch (err) {
      ctx.toast(err.message, 'error');
    }
  };

  const gisBtn = root.querySelector('#gisPopupBtn');
  if (gisBtn && hasGis) {
    gisBtn.onclick = () => {
      try {
        const client = window.google.accounts.oauth2.initTokenClient({
          client_id: gClientId,
          scope: 'openid email profile',
          callback: async (resp) => {
            if (resp && resp.access_token) {
              await submitGoogle('', '', '', { accessToken: resp.access_token });
            } else {
              ctx.toast('Login cancelado. Você pode escolher uma conta abaixo.', 'warn');
            }
          },
          error_callback: () => {
            ctx.toast('Escolha uma conta abaixo para continuar.', 'info');
          }
        });
        client.requestAccessToken();
      } catch {
        ctx.toast('Selecione ou informe sua conta abaixo para continuar.', 'info');
      }
    };
  }

  root.querySelectorAll('.google-preset').forEach((btn) => {
    btn.onclick = () => submitGoogle(btn.dataset.name, btn.dataset.email, btn.dataset.avatar);
  });

  root.querySelector('#customGoogleForm').onsubmit = (e) => {
    e.preventDefault();
    submitGoogle(root.querySelector('#gName').value, root.querySelector('#gEmail').value, '');
  };
}

// ==================== 2. MANDATORY LOCATION PERMISSION MODAL ====================

export function openLocationPermissionModal(ctx) {
  showModal(`
    <div class="modal-header">
      <h2>Permissão de Localização (LGPD)</h2>
      <button type="button" class="compact-close" data-close-modal>&times;</button>
    </div>
    <div class="modal-body">
      <div style="display:flex; gap:12px; align-items:flex-start; margin-bottom:14px;">
        <span class="brand-mark" style="width:42px; height:42px; flex-shrink:0;">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
        </span>
        <div>
          <p style="margin:0; font-size:14.5px; font-weight:500;">
            Para calcular a proximidade exata e o tempo de deslocamento até as empresas da sua região, o EmpregaMap precisa acessar sua localização.
          </p>
          <p style="margin:8px 0 0; font-size:12.5px; color:var(--text-soft);">
            Privacidade garantida: seu CEP ou posição GPS nunca são visíveis às empresas — servem apenas para calcular distâncias e rotas no seu mapa.
          </p>
        </div>
      </div>

      <div style="display:flex; flex-direction:column; gap:10px;">
        <button type="button" id="allowGpsBtn" class="btn btn-primary btn-lg">Permitir Localização Atual</button>
        <button type="button" id="manualCepToggleBtn" class="btn btn-secondary btn-md">Informar meu CEP manualmente</button>
      </div>

      <div id="manualCepBox" class="hidden" style="margin-top:14px; padding-top:14px; border-top:1px solid var(--border);">
        <form id="manualCepForm" class="form-grid">
          <div class="field">
            <label for="onboardCep">Digite seu CEP (ex: 64049-510)</label>
            <input id="onboardCep" class="input tabular-nums" maxlength="9" placeholder="00000-000" required />
          </div>
          <div class="field" style="justify-content:flex-end;">
            <label>&nbsp;</label>
            <button type="submit" class="btn btn-primary btn-md">Confirmar CEP no Mapa</button>
          </div>
        </form>
      </div>
    </div>
  `, 'modal-sm');

  const root = modalRoot();
  const cepInput = root.querySelector('#onboardCep');
  cepInput.oninput = () => { cepInput.value = maskCep(cepInput.value); };

  root.querySelector('#manualCepToggleBtn').onclick = () => {
    root.querySelector('#manualCepBox').classList.remove('hidden');
    cepInput.focus();
  };

  root.querySelector('#allowGpsBtn').onclick = () => {
    if (!navigator.geolocation) {
      ctx.toast('Geolocalização não suportada neste navegador. Informe seu CEP manualmente.', 'warn');
      root.querySelector('#manualCepBox').classList.remove('hidden');
      return;
    }
    ctx.toast('Solicitando permissão GPS ao navegador...', 'info');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        await ctx.setBaseLocation({ lat, lng, label: 'Localização GPS Atual', source: 'gps' }, true);
        closeModal();
        ctx.toast('Localização GPS ativada e empresas ordenadas por distância!', 'success');
      },
      () => {
        ctx.toast('Permissão GPS recusada ou indisponível. Informe seu CEP abaixo.', 'warn');
        root.querySelector('#manualCepBox').classList.remove('hidden');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  root.querySelector('#manualCepForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const geo = await lookupCepAndCoords(cepInput.value);
      await ctx.setBaseLocation({
        lat: geo.lat,
        lng: geo.lng,
        cep: geo.cep,
        street: geo.street,
        neighborhood: geo.neighborhood,
        city: geo.city,
        state: geo.state,
        label: `${geo.neighborhood || geo.city} (${geo.cep})`,
        source: 'cep'
      }, false);
      closeModal();
      ctx.toast(`Residência posicionada em ${geo.neighborhood || geo.city} (${geo.cep}).`, 'success');
    } catch (err) {
      ctx.toast(err.message, 'error');
    }
  };
}

// ==================== 3. EDITABLE PROFILE MODAL (VIACEP + PHOTO) ====================

export function openProfileModal(ctx) {
  const user = ctx.state.user;
  if (!user) { openAuthModal(ctx, 'login'); return; }

  let avatarPreview = user.avatarUrl || '';
  let resolvedLat = user.lat || -5.0892;
  let resolvedLng = user.lng || -42.8016;
  let resumeName = user.resumeName || '';

  const initials = (user.fullName || 'EM').split(' ').slice(0, 2).map((s) => s[0] || '').join('').toUpperCase();

  showModal(`
    <div class="modal-header">
      <h2>Meu Perfil &amp; Residência (CEP)</h2>
      <button type="button" class="compact-close" data-close-modal>&times;</button>
    </div>
    <div class="modal-body">
      <div class="profile-photo-row">
        <div class="avatar-lg" id="profAvatarBox">
          ${avatarPreview ? `<img src="${escapeHtml(avatarPreview)}" alt="Foto de Perfil" />` : escapeHtml(initials)}
        </div>
        <div style="flex:1;">
          <strong style="display:block; margin-bottom:4px;">Foto de Perfil</strong>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
              Alterar Foto
              <input type="file" id="profPhotoInput" accept="image/*" style="display:none;" />
            </label>
            <button type="button" id="removePhotoBtn" class="btn btn-ghost btn-sm">Remover Foto</button>
          </div>
        </div>
      </div>

      <form id="profileForm" class="form-grid">
        <div class="field">
          <label for="profFullName">Nome Completo *</label>
          <input id="profFullName" class="input" value="${escapeHtml(user.fullName)}" required />
        </div>
        <div class="field">
          <label for="profSocialName">Nome Social</label>
          <input id="profSocialName" class="input" value="${escapeHtml(user.socialName)}" placeholder="Opcional" />
        </div>
        <div class="field">
          <label for="profBirth">Data de Nascimento</label>
          <input id="profBirth" type="date" class="input tabular-nums" value="${escapeHtml(user.birthDate)}" />
        </div>
        <div class="field">
          <label for="profAge">Idade</label>
          <input id="profAge" type="number" min="14" max="110" class="input tabular-nums" value="${user.age || ''}" />
        </div>
        <div class="field">
          <label for="profGender">Gênero / Pronomes (opcional)</label>
          <input id="profGender" class="input" value="${escapeHtml(user.genderPronouns)}" placeholder="Ex: Ela/Dela, Ele/Dele" />
        </div>
        <div class="field">
          <label for="profPhone">Telefone / WhatsApp</label>
          <input id="profPhone" class="input tabular-nums" value="${escapeHtml(user.phoneWhatsapp)}" placeholder="(86) 99999-0000" />
        </div>
        <div class="field full">
          <label for="profBio">Bio / Resumo Profissional</label>
          <textarea id="profBio" class="textarea">${escapeHtml(user.bio)}</textarea>
        </div>

        <div class="full" style="border-top:1px solid var(--border); padding-top:10px; margin-top:4px;">
          <strong style="font-size:13.5px;">Endereço Base (Integração ViaCEP Automática)</strong>
        </div>

        <div class="field">
          <label for="profCep">CEP (8 dígitos)</label>
          <div style="display:flex; gap:6px;">
            <input id="profCep" class="input tabular-nums" maxlength="9" value="${escapeHtml(user.cep)}" placeholder="64049-510" />
            <button type="button" id="profCepLookupBtn" class="btn btn-secondary btn-sm">Buscar</button>
          </div>
        </div>
        <div class="field">
          <label for="profNumber">Número</label>
          <input id="profNumber" class="input tabular-nums" value="${escapeHtml(user.number)}" placeholder="Ex: 640" />
        </div>
        <div class="field">
          <label for="profStreet">Logradouro</label>
          <input id="profStreet" class="input" value="${escapeHtml(user.street)}" />
        </div>
        <div class="field">
          <label for="profNeighborhood">Bairro</label>
          <input id="profNeighborhood" class="input" value="${escapeHtml(user.neighborhood)}" />
        </div>
        <div class="field">
          <label for="profCity">Cidade</label>
          <input id="profCity" class="input" value="${escapeHtml(user.city || 'Teresina')}" />
        </div>
        <div class="field">
          <label for="profState">UF</label>
          <input id="profState" class="input" maxlength="2" value="${escapeHtml(user.state || 'PI')}" />
        </div>

        <div class="full" style="border-top:1px solid var(--border); padding-top:10px; margin-top:4px;">
          <strong style="font-size:13.5px;">Dados de Carreira &amp; Currículo (1 Clique)</strong>
        </div>

        <div class="field">
          <label for="profArea">Área de Atuação</label>
          <input id="profArea" class="input" value="${escapeHtml(user.careerArea)}" placeholder="Ex: Tecnologia, Logística, Saúde" />
        </div>
        <div class="field">
          <label for="profSalary">Pretensão Salarial (R$)</label>
          <input id="profSalary" type="number" class="input tabular-nums" value="${user.targetSalary || 2500}" />
        </div>
        <div class="field">
          <label for="profRadius">Raio de Interesse para Alertas (km)</label>
          <input id="profRadius" type="number" min="1" max="100" class="input tabular-nums" value="${user.alertRadiusKm || 8}" />
        </div>
        <div class="field">
          <label>Currículo Anexado (<span id="resumeFileLabel">${escapeHtml(resumeName || 'Nenhum arquivo')}</span>)</label>
          <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
            Anexar / Trocar Currículo (PDF/DOC)
            <input type="file" id="profResumeFile" accept=".pdf,.doc,.docx,.txt" style="display:none;" />
          </label>
        </div>
        <div class="field full">
          <label for="profResumeSummary">Resumo Estruturado do Currículo</label>
          <textarea id="profResumeSummary" class="textarea">${escapeHtml(user.resumeSummary)}</textarea>
        </div>

        <div class="full" style="display:flex; justify-content:flex-end; gap:8px; margin-top:6px;">
          <button type="button" class="btn btn-secondary btn-md" data-close-modal>Cancelar</button>
          <button type="submit" class="btn btn-primary btn-md">Salvar Perfil e Atualizar Mapa</button>
        </div>
      </form>
    </div>
  `, 'modal-lg');

  const root = modalRoot();

  const refreshAvatarBox = () => {
    const box = root.querySelector('#profAvatarBox');
    box.innerHTML = avatarPreview ? `<img src="${escapeHtml(avatarPreview)}" alt="Foto" />` : escapeHtml(initials);
  };

  root.querySelector('#profPhotoInput').onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      avatarPreview = reader.result;
      refreshAvatarBox();
    };
    reader.readAsDataURL(file);
  };

  root.querySelector('#removePhotoBtn').onclick = () => {
    avatarPreview = '';
    refreshAvatarBox();
  };

  root.querySelector('#profResumeFile').onchange = (e) => {
    const f = e.target.files[0];
    if (f) {
      resumeName = f.name;
      root.querySelector('#resumeFileLabel').textContent = resumeName;
    }
  };

  root.querySelector('#profBirth').onchange = (e) => {
    if (!e.target.value) return;
    const birth = new Date(e.target.value);
    const today = new Date();
    let age = today.getFullYear() - birth.getFullYear();
    const m = today.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
    if (age > 0) root.querySelector('#profAge').value = age;
  };

  const cepField = root.querySelector('#profCep');
  const doCepLookup = async () => {
    const digits = cepField.value.replace(/\D/g, '');
    if (digits.length !== 8) return;
    try {
      const geo = await lookupCepAndCoords(digits);
      cepField.value = geo.cep;
      root.querySelector('#profStreet').value = geo.street;
      root.querySelector('#profNeighborhood').value = geo.neighborhood;
      root.querySelector('#profCity').value = geo.city;
      root.querySelector('#profState').value = geo.state;
      resolvedLat = geo.lat;
      resolvedLng = geo.lng;
      ctx.toast(`ViaCEP localizado: ${geo.street || geo.neighborhood}, ${geo.city}/${geo.state}`, 'success');
    } catch (err) {
      ctx.toast(err.message, 'error');
    }
  };

  cepField.oninput = () => {
    cepField.value = maskCep(cepField.value);
    if (cepField.value.replace(/\D/g, '').length === 8) doCepLookup();
  };
  root.querySelector('#profCepLookupBtn').onclick = doCepLookup;

  root.querySelector('#profileForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        fullName: root.querySelector('#profFullName').value,
        socialName: root.querySelector('#profSocialName').value,
        birthDate: root.querySelector('#profBirth').value,
        age: Number(root.querySelector('#profAge').value || 0),
        genderPronouns: root.querySelector('#profGender').value,
        phoneWhatsapp: root.querySelector('#profPhone').value,
        bio: root.querySelector('#profBio').value,
        avatarUrl: avatarPreview,
        cep: root.querySelector('#profCep').value,
        street: root.querySelector('#profStreet').value,
        number: root.querySelector('#profNumber').value,
        neighborhood: root.querySelector('#profNeighborhood').value,
        city: root.querySelector('#profCity').value,
        state: root.querySelector('#profState').value,
        lat: resolvedLat,
        lng: resolvedLng,
        careerArea: root.querySelector('#profArea').value,
        targetSalary: Number(root.querySelector('#profSalary').value || 0),
        alertRadiusKm: Number(root.querySelector('#profRadius').value || 8),
        resumeName,
        resumeSummary: root.querySelector('#profResumeSummary').value
      };
      const data = await apiFetch('/api/me', { method: 'PUT', body: JSON.stringify(payload) });
      await ctx.onUserUpdated(data.user);
      closeModal();
      ctx.toast('Perfil salvo e pino de residência atualizado no mapa!', 'success');
    } catch (err) {
      ctx.toast(err.message, 'error');
    }
  };
}

// ==================== 4. LGPD PRIVACY & CONSENT CENTER ====================

export function openLgpdModal(ctx) {
  const user = ctx.state.user;
  const localConsents = JSON.parse(localStorage.getItem('empregamap_cookie_consents') || '{"gpsRealtime":false,"storeResidenceAddress":true,"shareResumeOnApply":true,"proximityAlerts":true}');
  const consents = (user && user.consents) ? user.consents : localConsents;

  showModal(`
    <div class="modal-header">
      <h2>Central de Privacidade &amp; LGPD (Lei nº 13.709/2018)</h2>
      <button type="button" class="compact-close" data-close-modal>&times;</button>
    </div>
    <div class="modal-body">
      <div class="detail-section">
        <h3>1. Central de Consentimento Granular</h3>
        <p style="margin-top:0; font-size:12.5px; color:var(--text-muted);">Ative ou revogue cada finalidade de tratamento a qualquer momento:</p>

        <div class="consent-row">
          <div>
            <strong>Uso de Geolocalização GPS em Tempo Real</strong>
            <small>Permite calcular rotas instantâneas a partir da sua posição atual no navegador.</small>
          </div>
          <label class="switch"><input type="checkbox" id="cGps" ${consents.gpsRealtime ? 'checked' : ''}><span class="slider"></span></label>
        </div>

        <div class="consent-row">
          <div>
            <strong>Armazenamento do CEP e Endereço de Residência</strong>
            <small>Salva seu ponto base no perfil (revogar apaga o endereço salvo). Nunca visível às empresas.</small>
          </div>
          <label class="switch"><input type="checkbox" id="cRes" ${consents.storeResidenceAddress ? 'checked' : ''}><span class="slider"></span></label>
        </div>

        <div class="consent-row">
          <div>
            <strong>Compartilhamento de Currículo ao Candidatar-se</strong>
            <small>Autoriza o envio do currículo cadastrado ao clicar em "Candidatar-se em 1 Clique".</small>
          </div>
          <label class="switch"><input type="checkbox" id="cResume" ${consents.shareResumeOnApply ? 'checked' : ''}><span class="slider"></span></label>
        </div>

        <div class="consent-row">
          <div>
            <strong>Recebimento de Alertas de Vagas Próximas</strong>
            <small>Notifica sobre vagas compatíveis no raio escolhido sem expor seu endereço.</small>
          </div>
          <label class="switch"><input type="checkbox" id="cAlerts" ${consents.proximityAlerts ? 'checked' : ''}><span class="slider"></span></label>
        </div>

        <div style="display:flex; justify-content:flex-end; margin-top:10px;">
          <button type="button" id="saveConsentsBtn" class="btn btn-primary btn-sm">Salvar Preferências LGPD</button>
        </div>
      </div>

      <div class="detail-section">
        <h3>2. Anonimização &amp; Privacy by Design</h3>
        <p style="margin:0; font-size:12.5px; color:var(--text-muted);">
          • <strong>Contribuições Anonimizadas:</strong> Avaliações salariais e de cultura são desvinculadas da sua identidade civil antes de entrar na fila de moderação.<br>
          • <strong>Painel B2B Blindado:</strong> As empresas veem apenas estatísticas agregadas (ex: "38 candidatos moram em até 5 km") e jamais acessam seu CEP ou endereço residencial.
        </p>
      </div>

      <div class="detail-section">
        <h3>3. Direitos do Titular (Art. 18 da LGPD)</h3>
        <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
          <button type="button" id="exportDataBtn" class="btn btn-secondary btn-md" ${!user ? 'disabled title="Faça login para exportar"' : ''}>
            Exportar Meus Dados (.JSON)
          </button>
          <button type="button" id="startDeleteBtn" class="btn btn-danger btn-md" ${!user ? 'disabled title="Faça login para excluir"' : ''}>
            Excluir Minha Conta Definitivamente
          </button>
        </div>

        <div id="deleteConfirmBox" class="hidden" style="margin-top:12px; padding:12px; border:1px solid var(--profit-low); border-radius:8px; background:var(--profit-low-bg);">
          <strong style="color:var(--profit-low);">Confirmação Dupla — Direito ao Esquecimento</strong>
          <p style="margin:4px 0 8px; font-size:12.5px;">Esta ação apaga permanentemente todos os seus dados pessoais, currículo, alertas e candidaturas. Digite <strong>EXCLUIR</strong> para confirmar:</p>
          <div style="display:flex; gap:8px;">
            <input id="deleteConfirmInput" class="input" placeholder="Digite EXCLUIR" />
            <button type="button" id="confirmDeleteBtn" class="btn btn-danger btn-md">Confirmar Exclusão</button>
          </div>
        </div>
      </div>
    </div>
  `);

  const root = modalRoot();

  root.querySelector('#saveConsentsBtn').onclick = async () => {
    const updated = {
      gpsRealtime: root.querySelector('#cGps').checked,
      storeResidenceAddress: root.querySelector('#cRes').checked,
      shareResumeOnApply: root.querySelector('#cResume').checked,
      proximityAlerts: root.querySelector('#cAlerts').checked
    };
    localStorage.setItem('empregamap_cookie_consents', JSON.stringify(updated));
    if (user) {
      try {
        const res = await apiFetch('/api/me', { method: 'PUT', body: JSON.stringify({ consents: updated }) });
        await ctx.onUserUpdated(res.user);
      } catch (err) {
        ctx.toast(err.message, 'error');
        return;
      }
    }
    ctx.toast('Preferências de consentimento LGPD salvas.', 'success');
  };

  const expBtn = root.querySelector('#exportDataBtn');
  if (expBtn && user) {
    expBtn.onclick = async () => {
      try {
        const bundle = await apiFetch('/api/me/export');
        const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'empregamap-dados-lgpd.json';
        a.click();
        URL.revokeObjectURL(url);
        ctx.toast('Arquivo empregamap-dados-lgpd.json baixado com sucesso!', 'success');
      } catch (err) {
        ctx.toast(err.message, 'error');
      }
    };
  }

  const startDel = root.querySelector('#startDeleteBtn');
  if (startDel && user) {
    startDel.onclick = () => root.querySelector('#deleteConfirmBox').classList.remove('hidden');
    root.querySelector('#confirmDeleteBtn').onclick = async () => {
      if (root.querySelector('#deleteConfirmInput').value.trim().toUpperCase() !== 'EXCLUIR') {
        ctx.toast('Digite EXCLUIR exatamente para confirmar a exclusão.', 'warn');
        return;
      }
      try {
        await apiFetch('/api/me', { method: 'DELETE' });
        setToken('');
        closeModal();
        await ctx.onLoggedOut();
        ctx.toast('Conta e dados pessoais excluídos permanentemente (Art. 18 LGPD).', 'success');
      } catch (err) {
        ctx.toast(err.message, 'error');
      }
    };
  }
}

// ==================== 5. STEP 2: FULL COMPANY SHEET ====================

export function openCompanyDetailModal(ctx, company) {
  const base = ctx.state.baseLocation;
  const distKm = company._distanceKm ?? 0;
  const commute = estimateCommute(distKm);
  const b = company.benefits || {};
  const culture = company.culture || {};
  const reviews = company.reviews || [];
  const roles = company.openRoles || [];

  const waMsg = encodeURIComponent(`Olá RH da ${company.name}, vi sua página transparente no EmpregaMap e gostaria de saber mais sobre as oportunidades.`);
  const waUrl = company.whatsappRh ? `https://wa.me/${company.whatsappRh}?text=${waMsg}` : '#';

  showModal(`
    <div class="modal-header">
      <div style="display:flex; align-items:center; gap:12px;">
        <div class="comp-logo" style="background:${escapeHtml(company.logoColor || '#0F4C81')};">${escapeHtml(company.logoText)}</div>
        <div>
          <h2 style="margin:0;">${escapeHtml(company.name)}</h2>
          <small style="color:var(--text-soft);">${escapeHtml(company.sector)} • ${escapeHtml(company.address)} — ${escapeHtml(company.neighborhood)}, ${escapeHtml(company.city)}/${escapeHtml(company.state)}</small>
        </div>
      </div>
      <button type="button" class="compact-close" data-close-modal>&times;</button>
    </div>
    <div class="modal-body">
      <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
        <span class="seal-badge ${company.verificationSeal === 'rh_confirmed' ? 'seal-rh' : 'seal-collab'}">
          ${company.verificationSeal === 'rh_confirmed' ? '✓ Confirmado pelo RH' : '✓ Colaborativo Verificado'}
        </span>
        <span class="salary-badge tier-${company.profitabilityTier} tabular-nums">
          ${formatMoney(company.salaryGross)}/mês • R$ ${Number(company.hourlyRate).toFixed(2).replace('.', ',')}/h (${tierLabel(company.profitabilityTier)})
        </span>
      </div>

      <div class="detail-section">
        <h3>Jornada, Escala &amp; Adicionais</h3>
        <div class="form-grid tabular-nums">
          <div><strong>Escala:</strong> ${escapeHtml(company.schedule)} (${company.weeklyHours}h/semana)</div>
          <div><strong>Status:</strong> ${company.hasOpenJobs ? `${company.openRolesCount} vagas abertas agora` : 'Apenas mapeada (banco de consulta)'}</div>
          <div><strong>Adicional Noturno:</strong> ${company.nightShiftBonus ? `<span style="color:var(--profit-high);">Sim — ${escapeHtml(company.nightShiftDetail)}</span>` : 'Não aplicável'}</div>
          <div><strong>Insalubridade / Periculosidade:</strong> ${company.hazardPay ? `<span style="color:var(--profit-med);">Sim — ${escapeHtml(company.hazardDetail)}</span>` : 'Não aplicável'}</div>
        </div>
      </div>

      <div class="detail-section">
        <h3>Pacote Real de Benefícios</h3>
        <div class="form-grid">
          <div><strong>Vale-Alimentação:</strong> ${b.va ? `Sim (${formatMoney(b.vaAmount)}/mês)` : 'Não'}</div>
          <div><strong>Plano de Saúde:</strong> ${b.healthPlan ? `Sim (${escapeHtml(b.healthDetail)})` : 'Não'}</div>
          <div><strong>Vale-Transporte:</strong> ${b.vt ? `Sim (${escapeHtml(b.vtDetail)})` : 'Não'}</div>
          <div><strong>Flexibilidade / Home Office:</strong> ${b.homeOffice ? `Sim (${escapeHtml(b.homeOfficeDetail)})` : 'Não (Presencial)'}</div>
        </div>
      </div>

      <div class="detail-section">
        <h3>Deslocamento da sua Residência &amp; Linhas de Ônibus</h3>
        <p style="margin:0 0 8px;" class="tabular-nums">
          Distância em linha reta: <strong>${commute.distanceKm} km</strong> •
          A pé: <strong>${commute.walkLabel}</strong> •
          Ônibus: <strong>${commute.busLabel}</strong> •
          Carro/Moto: <strong>${commute.carLabel}</strong>
        </p>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          ${(company.busLines || []).map((line) => `<span class="tag-mini">🚌 ${escapeHtml(line)}</span>`).join('')}
        </div>
      </div>

      ${roles.length > 0 ? `
        <div class="detail-section">
          <h3>Vagas Abertas Nesta Unidade</h3>
          <div style="display:flex; flex-direction:column; gap:8px;">
            ${roles.map((r) => `
              <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:8px 10px; background:var(--surface-subtle); border-radius:6px;">
                <div>
                  <strong>${escapeHtml(r.title)}</strong> <small style="color:var(--text-soft);">(${escapeHtml(r.department)} • ${r.vacancies} vaga(s) • ${escapeHtml(r.schedule)})</small>
                </div>
                <span class="tabular-nums" style="font-weight:700;">${formatMoney(r.salaryGross)} • R$ ${Number(r.hourlyRate).toFixed(2).replace('.', ',')}/h</span>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <div class="detail-section">
        <h3>Ambiente, Cultura &amp; Avaliações Anonimizadas</h3>
        <div style="display:flex; gap:16px; flex-wrap:wrap; margin-bottom:8px;" class="tabular-nums">
          <span>Liderança: <strong>${Number(culture.leadership || 4).toFixed(1)}/5</strong></span>
          <span>Estrutura Física: <strong>${Number(culture.structure || 4).toFixed(1)}/5</strong></span>
          <span>Ritmo: <strong>${escapeHtml(culture.pace || 'Equilibrado')}</strong></span>
        </div>
        <p style="margin:0 0 10px; color:var(--text-muted);">${escapeHtml(culture.summary)}</p>

        ${reviews.length > 0 ? reviews.map((rev) => `
          <div style="padding:9px 10px; border:1px solid var(--border); border-radius:6px; margin-bottom:7px;">
            <div style="display:flex; justify-content:space-between; font-size:12px;">
              <strong>${escapeHtml(rev.anonymousAlias)} • ${escapeHtml(rev.roleTitle)}</strong>
              <span class="tabular-nums">Salário informado: ${formatMoney(rev.salaryReported)}</span>
            </div>
            <p style="margin:4px 0 0; font-size:12.5px; color:var(--text-muted);">${escapeHtml(rev.comment)}</p>
          </div>
        `).join('') : '<small style="color:var(--text-soft);">Nenhuma avaliação pública aprovada ainda.</small>'}

        <details style="margin-top:10px;">
          <summary style="cursor:pointer; font-weight:600; color:var(--accent); font-size:12.5px;">+ Enviar avaliação salarial/cultura anônima (LGPD + Fila 48h)</summary>
          <form id="newReviewForm" class="form-grid" style="margin-top:10px;">
            <div class="field">
              <label>Cargo (sem dados pessoais)</label>
              <input id="revRole" class="input" required placeholder="Ex: Auxiliar Administrativo" />
            </div>
            <div class="field">
              <label>Salário Bruto Real (R$)</label>
              <input id="revSalary" type="number" class="input tabular-nums" required value="${company.salaryGross}" />
            </div>
            <div class="field">
              <label>Nota Liderança (1-5)</label>
              <input id="revLead" type="number" min="1" max="5" step="0.5" class="input tabular-nums" value="4" />
            </div>
            <div class="field">
              <label>Nota Estrutura (1-5)</label>
              <input id="revStruct" type="number" min="1" max="5" step="0.5" class="input tabular-nums" value="4" />
            </div>
            <div class="field full">
              <label>Relato Objetivo (anonimizado automaticamente; não inclua CPF/telefones)</label>
              <textarea id="revComment" class="textarea" required placeholder="Descreva escala, pagamento em dia, ambiente e benefícios reais..."></textarea>
            </div>
            <div class="full" style="display:flex; justify-content:flex-end;">
              <button type="submit" class="btn btn-secondary btn-sm">Enviar para Verificação (Fila 48h)</button>
            </div>
          </form>
        </details>
      </div>
    </div>

    <div class="modal-footer" style="justify-content:space-between; flex-wrap:wrap;">
      <button type="button" id="detailCompareBtn" class="btn ${ctx.isInCompare(company.id) ? 'btn-compare-active' : 'btn-outline-accent'} btn-md">
        ${ctx.isInCompare(company.id) ? '✓ Selecionada p/ Comparar' : '+ Adicionar ao Comparador IA'}
      </button>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <a href="${waUrl}" target="_blank" rel="noopener" class="btn btn-secondary btn-md" style="text-decoration:none;">
          Falar com Central / WhatsApp do RH
        </a>
        <button type="button" id="oneClickApplyBtn" class="btn btn-primary btn-md">
          Candidatar-se em 1 Clique
        </button>
      </div>
    </div>
  `, 'modal-lg');

  const root = modalRoot();

  root.querySelector('#detailCompareBtn').onclick = () => {
    ctx.toggleCompare(company.id);
    const inCmpNow = ctx.isInCompare(company.id);
    const btn = root.querySelector('#detailCompareBtn');
    btn.className = `btn ${inCmpNow ? 'btn-compare-active' : 'btn-outline-accent'} btn-md`;
    btn.textContent = inCmpNow ? '✓ Selecionada p/ Comparar' : '+ Adicionar ao Comparador IA';
  };

  root.querySelector('#oneClickApplyBtn').onclick = async () => {
    if (!ctx.state.user) {
      ctx.toast('Entre na sua conta para se candidatar em 1 clique.', 'warn');
      openAuthModal(ctx, 'login');
      return;
    }
    const roleTitle = roles.length > 0 ? roles[0].title : 'Candidatura Geral';
    try {
      const resp = await apiFetch(`/api/companies/${company.id}/apply`, {
        method: 'POST',
        body: JSON.stringify({ roleTitle })
      });
      ctx.toast(resp.message, 'success');
    } catch (err) {
      if (err.payload && err.payload.code === 'LGPD_CONSENT_REQUIRED') {
        if (confirm('Seu consentimento LGPD para envio de currículo está desativado. Deseja autorizar o envio do currículo apenas para esta candidatura agora?')) {
          const resp = await apiFetch(`/api/companies/${company.id}/apply`, {
            method: 'POST',
            body: JSON.stringify({ roleTitle, consentGrantedNow: true })
          });
          ctx.toast(resp.message, 'success');
        }
      } else {
        ctx.toast(err.message, 'error');
      }
    }
  };

  const revForm = root.querySelector('#newReviewForm');
  if (revForm) {
    revForm.onsubmit = async (e) => {
      e.preventDefault();
      if (!ctx.state.user) {
        openAuthModal(ctx, 'login');
        return;
      }
      try {
        const res = await apiFetch(`/api/companies/${company.id}/reviews`, {
          method: 'POST',
          body: JSON.stringify({
            roleTitle: root.querySelector('#revRole').value,
            salaryReported: Number(root.querySelector('#revSalary').value),
            leadershipRating: Number(root.querySelector('#revLead').value),
            structureRating: Number(root.querySelector('#revStruct').value),
            comment: root.querySelector('#revComment').value
          })
        });
        ctx.toast(res.message, 'success');
        revForm.reset();
      } catch (err) {
        ctx.toast(err.message, 'error');
      }
    };
  }
}

// ==================== 6. GEMINI AI COMPARATOR ====================

export function openAiCompareModal(ctx) {
  const all = ctx.state.companies;
  let selectedIds = [...ctx.state.compareIds];
  if (selectedIds.length < 2 && all.length >= 2) {
    selectedIds = all.slice(0, 2).map((c) => c.id);
    ctx.setCompareIds(selectedIds);
  }
  let isComparing = false;

  const render = () => {
    showModal(`
      <div class="modal-header">
        <h2>Consultor Comparador &amp; Custo-Benefício Líquido</h2>
        <button type="button" class="compact-close" data-close-modal>&times;</button>
      </div>
      <div class="modal-body">
        <div class="detail-section">
          <h3>Selecione 2 ou 3 empresas para comparar lado a lado</h3>
          <div style="display:flex; flex-wrap:wrap; gap:6px; max-height:130px; overflow-y:auto;">
            ${all.map((c) => {
              const active = selectedIds.includes(c.id);
              return `<button type="button" class="chip-filter cmp-pick ${active ? 'active' : ''}" data-id="${c.id}">${escapeHtml(c.name)} (${formatMoney(c.salaryGross)})</button>`;
            }).join('')}
          </div>
          <div style="margin-top:12px; display:flex; justify-content:flex-end;">
            <button type="button" id="runAiCompareBtn" class="btn btn-primary btn-md">Analisar Melhor Retorno Líquido</button>
          </div>
        </div>

        <div id="aiCompareResultArea"></div>
      </div>
    `, 'modal-lg');

    const root = modalRoot();

    const setCompareLoading = (loading) => {
      isComparing = loading;
      const btn = root.querySelector('#runAiCompareBtn');
      if (btn) {
        btn.disabled = loading;
        btn.classList.toggle('is-loading', loading);
        btn.innerHTML = loading
          ? `<span class="btn-spinner"></span><span>Analisando opções...</span>`
          : 'Analisar Melhor Retorno Líquido';
      }
      root.querySelectorAll('.cmp-pick').forEach((chip) => {
        chip.disabled = loading;
      });
    };

    root.querySelectorAll('.cmp-pick').forEach((btn) => {
      btn.onclick = () => {
        if (isComparing) return;
        const id = btn.dataset.id;
        if (selectedIds.includes(id)) {
          selectedIds = selectedIds.filter((x) => x !== id);
        } else if (selectedIds.length < 3) {
          selectedIds.push(id);
        } else {
          ctx.toast('Máximo de 3 empresas na comparação simultânea.', 'warn');
        }
        ctx.setCompareIds(selectedIds);
        render();
      };
    });

    const runCompare = async () => {
      if (isComparing) return;
      const area = root.querySelector('#aiCompareResultArea');
      if (selectedIds.length < 2) {
        ctx.toast('Selecione pelo menos 2 empresas.', 'warn');
        return;
      }

      setCompareLoading(true);
      area.innerHTML = `<p style="color:var(--text-soft);">Calculando retorno líquido, benefícios, escala e tempo de deslocamento...</p>`;
      try {
        const res = await apiFetch('/api/ai/compare', {
          method: 'POST',
          timeoutMs: 9500,
          body: JSON.stringify({
            companyIds: selectedIds,
            userLat: ctx.state.baseLocation.lat,
            userLng: ctx.state.baseLocation.lng
          })
        });

        area.innerHTML = `
          <div style="overflow-x:auto;">
            <table class="compare-table tabular-nums">
              <thead>
                <tr>
                  <th>Empresa</th>
                  <th>Salário Bruto</th>
                  <th>Valor / Hora</th>
                  <th>Pacote Est. (c/ Benefícios)</th>
                  <th>Escala</th>
                  <th>Distância / Ônibus</th>
                  <th>Home Office</th>
                </tr>
              </thead>
              <tbody>
                ${res.metrics.map((m) => `
                  <tr style="${m.companyId === res.winnerCompanyId ? 'background:var(--profit-high-bg);' : ''}">
                    <td><strong>${escapeHtml(m.name)}</strong>${m.companyId === res.winnerCompanyId ? ' ★' : ''}<br><small>${escapeHtml(m.neighborhood)}</small></td>
                    <td>${formatMoneyExact(m.salaryGross)}</td>
                    <td>R$ ${Number(m.hourlyRate).toFixed(2).replace('.', ',')}/h</td>
                    <td><strong>${formatMoneyExact(m.estimatedTotalPackage)}</strong></td>
                    <td>${escapeHtml(m.schedule)}</td>
                    <td>${m.distanceKm} km (~${m.busMinutesOneWay} min)</td>
                    <td>${m.hasHomeOffice ? 'Sim' : 'Não'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div class="ai-verdict-box">
            ${escapeHtml(res.analysis)}
          </div>
        `;
      } catch (err) {
        area.innerHTML = `
          <div class="detail-section" style="border-color:var(--profit-low); background:var(--profit-low-bg);">
            <p style="margin:0 0 8px; color:var(--profit-low); font-weight:600;">Não foi possível concluir a análise agora (${escapeHtml(err.message)}).</p>
            <button type="button" id="retryCompareBtn" class="btn btn-secondary btn-sm">Tentar Novamente</button>
          </div>
        `;
        const retryBtn = area.querySelector('#retryCompareBtn');
        if (retryBtn) retryBtn.onclick = runCompare;
      } finally {
        setCompareLoading(false);
      }
    };

    root.querySelector('#runAiCompareBtn').onclick = runCompare;
    if (selectedIds.length >= 2) runCompare();
  };

  render();
}

// ==================== 7. CREATE NEW COMPANY (GEMINI AUDIT + 48H QUEUE) ====================

export function openNewCompanyModal(ctx) {
  if (!ctx.state.user) {
    ctx.toast('Faça login para cadastrar uma empresa ou vaga.', 'warn');
    openAuthModal(ctx, 'login');
    return;
  }

  let lat = -5.0892;
  let lng = -42.8016;

  showModal(`
    <div class="modal-header">
      <h2>Cadastrar Empresa / Vaga</h2>
      <button type="button" class="compact-close" data-close-modal>&times;</button>
    </div>
    <div class="modal-body">
      <p style="margin-top:0; font-size:12.5px; color:var(--text-muted);">
        Todo cadastro passa por verificação automática de coerência salarial e privacidade (LGPD) no prazo de <strong>48h antes da publicação oficial</strong>.
      </p>
      <form id="newCompForm" class="form-grid">
        <div class="field">
          <label>Nome da Empresa *</label>
          <input id="ncName" class="input" required placeholder="Ex: Piauí Tech Labs" />
        </div>
        <div class="field">
          <label>Setor *</label>
          <input id="ncSector" class="input" required value="Serviços & Tecnologia" />
        </div>
        <div class="field">
          <label>CEP (Autocompleta ViaCEP)</label>
          <input id="ncCep" class="input tabular-nums" maxlength="9" placeholder="64049-650" />
        </div>
        <div class="field">
          <label>Bairro *</label>
          <input id="ncNeighborhood" class="input" required placeholder="Ininga" />
        </div>
        <div class="field full">
          <label>Endereço Completo *</label>
          <input id="ncAddress" class="input" required placeholder="Av. Homero Castelo Branco, 1000" />
        </div>
        <div class="field">
          <label>Salário Bruto (R$) *</label>
          <input id="ncSalary" type="number" class="input tabular-nums" required value="2800" />
        </div>
        <div class="field">
          <label>Carga Semanal (h) &amp; Escala</label>
          <div style="display:flex; gap:6px;">
            <input id="ncHours" type="number" class="input tabular-nums" value="44" style="width:90px;" />
            <select id="ncSchedule" class="select">
              <option value="5x2">5x2</option>
              <option value="6x1">6x1</option>
              <option value="12x36">12x36</option>
              <option value="turno_madrugada">Turno Madrugada</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label>Vale-Alimentação (R$/mês, 0 se não houver)</label>
          <input id="ncVa" type="number" class="input tabular-nums" value="500" />
        </div>
        <div class="field">
          <label>WhatsApp do RH</label>
          <input id="ncWa" class="input tabular-nums" value="5586999001122" />
        </div>
        <div class="field full" style="display:flex; flex-direction:row; gap:16px; flex-wrap:wrap;">
          <label class="checkbox-row"><input type="checkbox" id="ncOpenJobs" checked /> Possui Vagas Abertas Agora</label>
          <label class="checkbox-row"><input type="checkbox" id="ncHealth" checked /> Plano de Saúde</label>
          <label class="checkbox-row"><input type="checkbox" id="ncVt" checked /> Vale-Transporte</label>
          <label class="checkbox-row"><input type="checkbox" id="ncHome" /> Home Office / Híbrido</label>
        </div>
        <div class="field full">
          <label>Resumo de Cultura e Ambiente</label>
          <textarea id="ncSummary" class="textarea" required placeholder="Descreva ambiente, estrutura física e transparência..."></textarea>
        </div>
        <div class="full" style="display:flex; justify-content:flex-end; gap:8px;">
          <button type="button" class="btn btn-secondary btn-md" data-close-modal>Cancelar</button>
          <button type="submit" class="btn btn-primary btn-md">Auditar &amp; Enviar para Fila 48h</button>
        </div>
      </form>
    </div>
  `, 'modal-lg');

  const root = modalRoot();
  const ncCep = root.querySelector('#ncCep');
  ncCep.oninput = async () => {
    ncCep.value = maskCep(ncCep.value);
    if (ncCep.value.replace(/\D/g, '').length === 8) {
      try {
        const g = await lookupCepAndCoords(ncCep.value);
        root.querySelector('#ncNeighborhood').value = g.neighborhood;
        root.querySelector('#ncAddress').value = `${g.street}, s/n`;
        lat = g.lat;
        lng = g.lng;
      } catch {}
    }
  };

  root.querySelector('#newCompForm').onsubmit = async (e) => {
    e.preventDefault();
    const vaVal = Number(root.querySelector('#ncVa').value || 0);
    try {
      const resp = await apiFetch('/api/companies', {
        method: 'POST',
        body: JSON.stringify({
          name: root.querySelector('#ncName').value,
          sector: root.querySelector('#ncSector').value,
          cep: ncCep.value,
          neighborhood: root.querySelector('#ncNeighborhood').value,
          address: root.querySelector('#ncAddress').value,
          lat,
          lng,
          salaryGross: Number(root.querySelector('#ncSalary').value),
          weeklyHours: Number(root.querySelector('#ncHours').value),
          schedule: root.querySelector('#ncSchedule').value,
          hasOpenJobs: root.querySelector('#ncOpenJobs').checked,
          openRolesCount: root.querySelector('#ncOpenJobs').checked ? 2 : 0,
          whatsappRh: root.querySelector('#ncWa').value,
          cultureSummary: root.querySelector('#ncSummary').value,
          benefits: {
            va: vaVal > 0,
            vaAmount: vaVal,
            healthPlan: root.querySelector('#ncHealth').checked,
            healthDetail: root.querySelector('#ncHealth').checked ? 'Plano Corporativo' : 'Não possui',
            vt: root.querySelector('#ncVt').checked,
            vtDetail: root.querySelector('#ncVt').checked ? 'Vale-Transporte' : 'Não',
            homeOffice: root.querySelector('#ncHome').checked,
            homeOfficeDetail: root.querySelector('#ncHome').checked ? 'Híbrido' : 'Presencial'
          }
        })
      });
      closeModal();
      ctx.toast(resp.message, 'success');
    } catch (err) {
      ctx.toast(err.message, 'error');
    }
  };
}

// ==================== 8. B2B COMPANY PANEL (PRIVACY BY DESIGN) ====================

export async function openB2BModal(ctx) {
  showModal(`<div class="modal-header"><h2>Painel B2B &amp; Analytics de Talentos (LGPD)</h2><button type="button" class="compact-close" data-close-modal>&times;</button></div><div class="modal-body"><p>Carregando analytics anonimizados...</p></div>`, 'modal-lg');

  try {
    const data = await apiFetch('/api/b2b/analytics');
    const units = data.units || [];
    const root = modalRoot();
    root.querySelector('.modal-body').innerHTML = `
      <div style="padding:10px 12px; border-radius:8px; background:var(--accent-soft); border:1px solid var(--border); margin-bottom:14px; font-size:12.5px;">
        <strong>Privacy by Design (LGPD):</strong> CEPs e endereços residenciais dos candidatos <u>nunca</u> são exibidos às empresas. Os indicadores abaixo são estritamente agregados e anonimizados.
      </div>
      ${units.length === 0 ? '<p>Nenhuma unidade vinculada a esta conta.</p>' : units.map((u) => `
        <div class="detail-section">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
            <div>
              <h3 style="margin:0;">${escapeHtml(u.companyName)}</h3>
              <small style="color:var(--text-soft);">${escapeHtml(u.neighborhood)} • Status: <strong>${u.moderationStatus === 'approved' ? 'Publicada' : 'Em Análise (Fila 48h)'}</strong></small>
            </div>
            <div style="display:flex; gap:8px; align-items:center;">
              <button type="button" class="btn btn-secondary btn-sm b2b-toggle-jobs" data-cid="${u.companyId}" data-open="${u.hasOpenJobs ? '1' : '0'}">
                ${u.hasOpenJobs ? `Vagas Abertas (${u.openRolesCount}) — Pausar` : 'Reabrir Vagas'}
              </button>
            </div>
          </div>

          <div class="kpi-grid tabular-nums">
            <div class="kpi-card">
              <small>Candidatos num raio de até 5 km</small>
              <strong>${u.candidatesWithin5km} talentos</strong>
            </div>
            <div class="kpi-card">
              <small>Candidatos num raio de até 10 km</small>
              <strong>${u.candidatesWithin10km} talentos</strong>
            </div>
            <div class="kpi-card">
              <small>Aderência Salarial Regional</small>
              <strong>${u.salaryAlignmentPct}% compatível</strong>
            </div>
          </div>

          <div style="font-size:12.5px; color:var(--text-muted); margin-bottom:10px;" class="tabular-nums">
            <strong>Demanda por Benefícios (Raio 10 km):</strong>
            VA: ${u.benefitDemand.vaPct}% • Plano de Saúde: ${u.benefitDemand.healthPct}% • Vale-Transporte: ${u.benefitDemand.vtPct}% • Home Office: ${u.benefitDemand.homeOfficePct}%
          </div>

          <div>
            <strong style="font-size:12.5px;">Candidaturas Recebidas (${u.applications.length})</strong>
            ${u.applications.length === 0 ? '<p style="margin:4px 0 0; font-size:12px; color:var(--text-soft);">Nenhuma candidatura em 1 clique recebida ainda.</p>' : `
              <div style="margin-top:6px; display:flex; flex-direction:column; gap:6px;">
                ${u.applications.map((a) => `
                  <div style="padding:7px 10px; border:1px solid var(--border); border-radius:6px; font-size:12px; display:flex; justify-content:space-between;">
                    <span><strong>${escapeHtml(a.applicantName)}</strong> — ${escapeHtml(a.roleTitle)} (${escapeHtml(a.applicantEmail)})</span>
                    <span>Currículo: ${escapeHtml(a.resumeName)}</span>
                  </div>
                `).join('')}
              </div>
            `}
          </div>
        </div>
      `).join('')}
    `;

    root.querySelectorAll('.b2b-toggle-jobs').forEach((btn) => {
      btn.onclick = async () => {
        const cid = btn.dataset.cid;
        const curOpen = btn.dataset.open === '1';
        await apiFetch(`/api/companies/${cid}`, {
          method: 'PUT',
          body: JSON.stringify({ hasOpenJobs: !curOpen, openRolesCount: !curOpen ? 2 : 0 })
        });
        await ctx.reloadCompanies();
        openB2BModal(ctx);
        ctx.toast('Status de vagas atualizado.', 'success');
      };
    });
  } catch (err) {
    ctx.toast(err.message, 'error');
    closeModal();
  }
}

// ==================== 9. ADMIN 48H MODERATION QUEUE ====================

export async function openAdminModerationModal(ctx) {
  showModal(`<div class="modal-header"><h2>Moderação Fila 48h &amp; Auditoria Gemini</h2><button type="button" class="compact-close" data-close-modal>&times;</button></div><div class="modal-body"><p>Carregando fila...</p></div>`, 'modal-lg');

  try {
    const data = await apiFetch('/api/admin/moderation');
    const queue = data.queue || [];
    const root = modalRoot();
    root.querySelector('.modal-body').innerHTML = queue.length === 0
      ? '<p style="color:var(--text-muted);">Nenhum item pendente na fila de 48h.</p>'
      : queue.map((item) => {
        const audit = item.geminiAudit || {};
        return `
          <div class="detail-section">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">
              <div>
                <span class="tag-mini">${item.type === 'company' ? 'Nova Empresa' : 'Avaliação Anônima'}</span>
                <h3 style="margin:6px 0 2px;">${escapeHtml(item.title)}</h3>
                <small style="color:var(--text-soft);">${escapeHtml(item.subtitle)}</small>
              </div>
              <div style="display:flex; gap:8px;">
                <button type="button" class="btn btn-danger btn-sm mod-act" data-id="${item.itemId}" data-dec="rejected">Reprovar</button>
                <button type="button" class="btn btn-primary btn-sm mod-act" data-id="${item.itemId}" data-dec="approved">Aprovar e Publicar</button>
              </div>
            </div>
            <div style="margin-top:10px; padding:9px 10px; border-radius:6px; background:var(--surface-subtle); font-size:12.5px;">
              <strong>Checagem Gemini (${audit.score || 95}/100):</strong> ${escapeHtml(audit.summary || 'Coerente com diretrizes e LGPD.')}
            </div>
          </div>
        `;
      }).join('');

    root.querySelectorAll('.mod-act').forEach((btn) => {
      btn.onclick = async () => {
        await apiFetch(`/api/admin/moderation/${btn.dataset.id}/decision`, {
          method: 'POST',
          body: JSON.stringify({ decision: btn.dataset.dec })
        });
        await ctx.reloadCompanies();
        openAdminModerationModal(ctx);
        ctx.toast(`Item ${btn.dataset.dec === 'approved' ? 'aprovado e publicado' : 'reprovado'}.`, 'success');
      };
    });
  } catch (err) {
    ctx.toast(err.message, 'error');
    closeModal();
  }
}

// ==================== 10. PROXIMITY ALERTS MODAL ====================

export async function openAlertsModal(ctx) {
  if (!ctx.state.user) {
    ctx.toast('Entre na sua conta para configurar alertas de proximidade.', 'warn');
    openAuthModal(ctx, 'login');
    return;
  }

  const render = async () => {
    const data = await apiFetch('/api/alerts');
    const alerts = data.alerts || [];
    const matchingCompanies = ctx.state.companies.filter((c) => {
      if (!c.hasOpenJobs) return false;
      return alerts.some((al) => (c._distanceKm || 0) <= al.maxRadiusKm && c.salaryGross >= al.minSalary);
    });

    showModal(`
      <div class="modal-header">
        <h2>Alertas de Proximidade (Candidato)</h2>
        <button type="button" class="compact-close" data-close-modal>&times;</button>
      </div>
      <div class="modal-body">
        <div class="detail-section">
          <h3>Criar Novo Alerta de Vaga Próxima</h3>
          <form id="newAlertForm" class="form-grid">
            <div class="field">
              <label>Nome do Alerta</label>
              <input id="alTitle" class="input" required value="Vagas próximas com VA" />
            </div>
            <div class="field">
              <label>Salário Mínimo (R$)</label>
              <input id="alMinSal" type="number" class="input tabular-nums" value="2500" />
            </div>
            <div class="field">
              <label>Raio Máximo da Residência (km)</label>
              <input id="alRadius" type="number" class="input tabular-nums" value="6" />
            </div>
            <div class="field" style="justify-content:flex-end;">
              <label>&nbsp;</label>
              <button type="submit" class="btn btn-primary btn-md">Ativar Alerta</button>
            </div>
          </form>
        </div>

        <div class="detail-section">
          <h3>Meus Alertas Ativos (${alerts.length})</h3>
          ${alerts.length === 0 ? '<p style="color:var(--text-soft); margin:0;">Nenhum alerta criado.</p>' : alerts.map((al) => `
            <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 10px; border:1px solid var(--border); border-radius:6px; margin-bottom:6px;">
              <div class="tabular-nums">
                <strong>${escapeHtml(al.title)}</strong><br>
                <small style="color:var(--text-soft);">Até ${al.maxRadiusKm} km • Mínimo ${formatMoney(al.minSalary)}</small>
              </div>
              <button type="button" class="btn btn-ghost btn-sm del-alert" data-id="${al.id}">Remover</button>
            </div>
          `).join('')}
        </div>

        <div class="detail-section">
          <h3>Vagas Compatíveis Encontradas Agora (${matchingCompanies.length})</h3>
          ${matchingCompanies.length === 0 ? '<p style="color:var(--text-soft); margin:0;">Nenhuma vaga aberta corresponde aos critérios no momento.</p>' : matchingCompanies.map((c) => `
            <div style="padding:8px 10px; background:var(--profit-high-bg); border-radius:6px; margin-bottom:6px; display:flex; justify-content:space-between; align-items:center;">
              <span class="tabular-nums"><strong>${escapeHtml(c.name)}</strong> (${c._distanceKm} km) — ${formatMoney(c.salaryGross)}</span>
              <button type="button" class="btn btn-secondary btn-sm view-matched" data-cid="${c.id}">Ver</button>
            </div>
          `).join('')}
        </div>
      </div>
    `);

    const root = modalRoot();
    root.querySelector('#newAlertForm').onsubmit = async (e) => {
      e.preventDefault();
      await apiFetch('/api/alerts', {
        method: 'POST',
        body: JSON.stringify({
          title: root.querySelector('#alTitle').value,
          minSalary: Number(root.querySelector('#alMinSal').value),
          maxRadiusKm: Number(root.querySelector('#alRadius').value)
        })
      });
      await ctx.refreshAlertsCount();
      render();
    };

    root.querySelectorAll('.del-alert').forEach((btn) => {
      btn.onclick = async () => {
        await apiFetch(`/api/alerts/${btn.dataset.id}`, { method: 'DELETE' });
        await ctx.refreshAlertsCount();
        render();
      };
    });

    root.querySelectorAll('.view-matched').forEach((btn) => {
      btn.onclick = () => {
        closeModal();
        ctx.selectCompany(btn.dataset.cid, true);
      };
    });
  };

  await render();
}
