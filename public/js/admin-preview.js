import { auth } from './firebase-config.js';
import { authenticatedFetch, logout } from './auth.js';
import { mountPreview } from './preview-simulation.js';

const endpoint = '/api/leadership-preview';
const gate = document.getElementById('preview-gate');
const status = document.getElementById('preview-status');
const retry = document.getElementById('preview-retry');
const signIn = document.getElementById('preview-sign-in');
let owner, request, content, pendingLogout = false;

function clearPreview() {
  request?.abort();
  request = null;
  content?.dispose();
  content = null;
  document.title = 'Prévia administrativa · Conecta';
  gate.hidden = false;
}

async function validate() {
  const uid = auth.currentUser?.uid;
  if (!uid || request || pendingLogout || document.hidden) return;
  const check = new AbortController();
  request = check;
  retry.hidden = true;
  try {
    const response = await authenticatedFetch(content ? `${endpoint}/access` : endpoint, {
      cache: 'no-store', signal: check.signal, redirect: 'error',
    });
    if (!response.ok) throw Object.assign(new Error('Access check failed'), { status: response.status });
    if (!content) {
      const payload = await response.json();
      if (check.signal.aborted || auth.currentUser?.uid !== uid) return;
      content = mountPreview(payload, async () => {
        pendingLogout = true;
        clearPreview();
        status.textContent = 'Encerrando a sessão…';
        try {
          await logout();
        } catch {
          pendingLogout = false;
          status.textContent = 'Não foi possível sair. Volte ao Portal para tentar novamente.';
        }
      });
      gate.hidden = true;
    }
    if (!check.signal.aborted && !document.hidden && auth.currentUser?.uid === uid) {
      content?.show();
      gate.hidden = true;
    }
  } catch (error) {
    if (check.signal.aborted || auth.currentUser?.uid !== uid) return;
    clearPreview();
    const denied = error.status === 403 || error.status === 401;
    status.textContent = denied ? 'Acesso exclusivo para administradores autenticados.'
      : 'Não foi possível verificar o acesso. Tente novamente.';
    retry.hidden = denied;
  } finally {
    if (request === check) request = null;
  }
}

auth.onAuthStateChanged(user => {
  const uid = user?.uid ?? null;
  if (owner === uid) return;
  owner = uid;
  clearPreview();
  signIn.hidden = Boolean(user);
  signIn.href = `/login.html?${new URLSearchParams({ next: `${location.pathname}${location.hash}` })}`;
  if (user) {
    status.textContent = 'Verificando a sessão…';
    void validate();
  } else {
    status.textContent = 'Acesso exclusivo para administradores autenticados.';
  }
});

function conceal() {
  if (!content) return;
  content.hide();
  status.textContent = 'Verificando a sessão…';
  gate.hidden = false;
}

retry.addEventListener('click', validate);
document.addEventListener('visibilitychange', () => document.hidden ? conceal() : void validate());
window.addEventListener('focus', validate);
window.addEventListener('pagehide', () => {
  clearPreview();
  status.textContent = 'Verificando a sessão…';
});
window.addEventListener('pageshow', event => { if (event.persisted) void validate(); });
window.setInterval(() => { if (content) void validate(); }, 60_000);
