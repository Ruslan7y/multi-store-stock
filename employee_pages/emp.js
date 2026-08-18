// ── emp.js ── Çalışan paneli ortak JS ────────────────────────
const API = window.location.port === '3000' ? '' : 'http://localhost:3000';

function getToken() { return localStorage.getItem('siki_token'); }
function getUser()  { try { return JSON.parse(localStorage.getItem('siki_user')||'{}'); } catch { return {}; } }

function authGuard() {
    if (!getToken()) { window.location.href = '../index.html'; return false; }
    return true;
}

// ── API ───────────────────────────────────────────────────────
async function apiFetch(method, path, body) {
    const r = await fetch(API + path, {
        method,
        headers: { 'Content-Type':'application/json', 'Authorization':'Bearer ' + getToken() },
        body: body ? JSON.stringify(body) : undefined
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.message || 'Hata oluştu');
    return d;
}
const get  = p    => apiFetch('GET',  p);
const post = (p,b)=> apiFetch('POST', p, b);
const put  = (p,b)=> apiFetch('PUT',  p, b);

// ── TOAST ─────────────────────────────────────────────────────
function toast(msg, type = 'i') {
    let c = document.getElementById('toasts');
    if (!c) { c = document.createElement('div'); c.id='toasts'; document.body.appendChild(c); }
    const icons = { s:'✅', e:'❌', i:'ℹ️' };
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.innerHTML = `<span>${icons[type]||'ℹ️'}</span><span>${msg}</span>`;
    c.appendChild(t);
    setTimeout(() => t.remove(), 3600);
}

// ── FORMAT ────────────────────────────────────────────────────
function fmt(n, d=2)  { if(n==null) return '—'; return Number(n).toLocaleString('tr-TR',{minimumFractionDigits:d,maximumFractionDigits:d}); }
function fmtDate(d)   { if(!d) return '—'; return new Date(d).toLocaleDateString('tr-TR',{day:'2-digit',month:'short',year:'numeric'}); }
function fmtTime(d)   { if(!d) return '—'; return new Date(d).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'}); }
function fmtDateTime(d){ if(!d) return '—'; return new Date(d).toLocaleString('tr-TR',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}); }

// ── VARDİYA TIMER ─────────────────────────────────────────────
let _shiftStart = null, _shiftInterval = null;
let shiftId = null;

function startTimer(clockIn) {
    _shiftStart = new Date(clockIn);
    clearInterval(_shiftInterval);
    _shiftInterval = setInterval(_tickTimer, 1000);
    _tickTimer();
}
function _tickTimer() {
    if (!_shiftStart) return;
    const s  = Math.floor((Date.now() - _shiftStart) / 1000);
    const h  = String(Math.floor(s/3600)).padStart(2,'0');
    const m  = String(Math.floor((s%3600)/60)).padStart(2,'0');
    const sc = String(s%60).padStart(2,'0');
    const v  = `${h}:${m}:${sc}`;
    ['timerSidebar','timerBig'].forEach(id => { const el=document.getElementById(id); if(el) el.textContent=v; });
}

async function clockOut() {
    if (!confirm('Vardiyayı bitirip çıkış yapmak istiyor musunuz?')) return;
    try {
        await post('/api/shifts/my-clock-out');
        toast('Görüşürüz! 👋 Çıkış kaydedildi.', 's');
        setTimeout(() => {
            localStorage.removeItem('siki_token');
            localStorage.removeItem('siki_user');
            window.location.href = '../index.html';
        }, 1400);
    } catch(e) { toast(e.message, 'e'); }
}

// ── ÇALIŞAN BİLGİSİ ──────────────────────────────────────────
async function loadProfile() {
    try {
        const me = await get('/api/me');

        const name = ((me.first_name||'') + ' ' + (me.last_name||'')).trim() || 'Çalışan';
        const av   = document.getElementById('sAvatar');
        const sn   = document.getElementById('sName');
        const sp   = document.getElementById('sPos');
        const sb   = document.getElementById('sBranch');
        const sm   = document.getElementById('sManager');

        if(av) av.textContent  = name[0].toUpperCase();
        if(sn) sn.textContent  = name;
        if(sp) sp.textContent  = me.position || '';
        if(sb) sb.textContent  = '📍 ' + (me.branch_name||'') + (me.store_name ? ' · ' + me.store_name : '');
        if(sm) sm.textContent  = me.manager_name ? '👤 ' + me.manager_name : '👤 —';

        return me;
    } catch(e) { console.error(e); return {}; }
}

// ── VARDIYA KONTROL ───────────────────────────────────────────
async function checkShift() {
    try {
        const r = await get('/api/shifts/my-shift');
        if (r.shift) { shiftId = r.shift.id; startTimer(r.shift.clock_in); }
    } catch(e) {}
}

// ── INIT ──────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    if (!authGuard()) return;

    // Topbar saati
    function _clockTick() {
        const el = document.getElementById('topClock');
        if (el) el.textContent = new Date().toLocaleTimeString('tr-TR',{weekday:'short',hour:'2-digit',minute:'2-digit',second:'2-digit'});
    }
    setInterval(_clockTick, 1000); _clockTick();
});