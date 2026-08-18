// ── admin.js — Tüm admin sayfaları için ortak JS ─────────────
const API = window.location.port === '3000' ? '' : 'http://localhost:3000';

// ── Token / Auth ──────────────────────────────────────────────
function getToken()    { return localStorage.getItem('siki_token'); }
function getUser()     { try { return JSON.parse(localStorage.getItem('siki_user')); } catch { return {}; } }
function isLoggedIn()  { return !!getToken(); }

function authGuard() {
    if (!isLoggedIn()) { window.location.href = '../index.html'; return false; }
    return true;
}

// ── API Helper ────────────────────────────────────────────────
async function api(method, path, body = null) {
    const opts = {
        method,
        headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + getToken()
        }
    };
    if (body) opts.body = JSON.stringify(body);
    const res  = await fetch(API + path, opts);
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Hata oluştu');
    return data;
}

const get  = (path)       => api('GET',    path);
const post = (path, body) => api('POST',   path, body);
const put  = (path, body) => api('PUT',    path, body);
const del  = (path)       => api('DELETE', path);

// ── Toast ─────────────────────────────────────────────────────
function toast(msg, type = 'info') {
    let c = document.getElementById('toast-container');
    if (!c) {
        c = document.createElement('div');
        c.id = 'toast-container';
        document.body.appendChild(c);
    }
    const icons = { success: '✅', error: '❌', info: 'ℹ️' };
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.innerHTML = `<span>${icons[type]||'•'}</span><span>${msg}</span>`;
    c.appendChild(t);
    setTimeout(() => t.remove(), 3500);
}

// ── Modal ─────────────────────────────────────────────────────
function openModal(id)  {
    const m = document.getElementById(id);
    if (m) { m.classList.add('open'); document.body.style.overflow='hidden'; }
}
function closeModal(id) {
    const m = document.getElementById(id);
    if (m) { m.classList.remove('open'); document.body.style.overflow=''; }
}
// ESC ile kapat
document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
        document.querySelectorAll('.modal-overlay.open').forEach(m => {
            m.classList.remove('open');
        });
        document.body.style.overflow = '';
    }
});

// ── Sidebar nav aktif işaretle ────────────────────────────────
function markActiveNav() {
    const page = location.pathname.split('/').pop();
    document.querySelectorAll('.nav-item').forEach(item => {
        const href = item.getAttribute('href') || item.dataset.page;
        if (href && href.includes(page)) item.classList.add('active');
        else item.classList.remove('active');
    });
}

// ── Kullanıcı bilgisini sidebar'a yaz ────────────────────────
function renderUserCard() {
    const u = getUser();
    const nameEl  = document.getElementById('sidebar-username');
    const roleEl  = document.getElementById('sidebar-role');
    const avatarEl= document.getElementById('sidebar-avatar');
    if (nameEl)   nameEl.textContent  = u?.fullName || u?.username || 'Admin';
    if (roleEl)   roleEl.textContent  = u?.role || 'admin';
    if (avatarEl) avatarEl.textContent= (u?.fullName || u?.username || 'A')[0].toUpperCase();
}

// ── Çıkış ────────────────────────────────────────────────────
function logout() {
    localStorage.removeItem('siki_token');
    localStorage.removeItem('siki_user');
    window.location.href = '../index.html';
}

// ── Sayı formatla ────────────────────────────────────────────
function fmt(n, dec = 2) {
    if (n === null || n === undefined) return '—';
    return Number(n).toLocaleString('tr-TR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
function fmtDate(d) {
    if (!d) return '—';
    return new Date(d).toLocaleDateString('tr-TR', { day:'2-digit', month:'short', year:'numeric' });
}
function fmtDateTime(d) {
    if (!d) return '—';
    return new Date(d).toLocaleString('tr-TR', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' });
}

// ── Birim listesi ─────────────────────────────────────────────
const UNITS = ['adet','kg','g','litre','ml','metre','cm','mm','paket','kutu','koli','çift','düzine','ton','m²'];

function unitOptions(selected = 'adet') {
    return UNITS.map(u => `<option value="${u}" ${u===selected?'selected':''}>${u}</option>`).join('');
}

// ── Başlat ────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    if (!authGuard()) return;
    renderUserCard();
    markActiveNav();
});