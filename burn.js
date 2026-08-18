// ── burn.js ──────────────────────────────────────────────────────────

const burnCV   = document.getElementById('burnCanvas');
const bCtx     = burnCV.getContext('2d');
const smokeCV  = document.getElementById('smokeCanvas');
const smCtx    = smokeCV.getContext('2d');
const sparksCV = document.getElementById('sparks');
const sCtx     = sparksCV.getContext('2d');

// Login elemanları
const loginPage  = document.getElementById('loginPage');
const loginScene = document.getElementById('loginScene');
const loginCard  = document.getElementById('loginCard');
const lampLight  = document.getElementById('lampLight');
const lampHint   = document.getElementById('lampHint');

let W, H;
function resize() {
    W = burnCV.width = smokeCV.width = sparksCV.width  = window.innerWidth;
    H = burnCV.height= smokeCV.height= sparksCV.height = window.innerHeight;
    buildPaperSnapshot();
}

// ── Kağıt + yazı snapshot ─────────────────────────────────────────────
let snap = null;

function buildPaperSnapshot() {
    const oc  = document.createElement('canvas');
    oc.width  = window.innerWidth;
    oc.height = window.innerHeight;
    const ctx = oc.getContext('2d');
    const w = oc.width, h = oc.height;

    // Kağıt zemin
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0,   '#fdf6e3');
    bg.addColorStop(0.4, '#f8edcc');
    bg.addColorStop(1,   '#faf2d8');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Vignette
    const vg = ctx.createRadialGradient(w/2, h/2, Math.min(w,h)*0.2, w/2, h/2, Math.max(w,h)*0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(55,25,0,0.18)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);

    // Yatay çizgiler
    ctx.strokeStyle = 'rgba(130,85,15,0.05)';
    ctx.lineWidth = 1;
    for (let y = 28; y < h; y += 29) {
        ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(w,y); ctx.stroke();
    }

    // "Şıkı"
    const fs = Math.min(w * 0.28, h * 0.4, 210);
    ctx.save();
    ctx.font = `900 italic ${fs}px 'Playfair Display', Georgia, serif`;
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor  = 'rgba(0,0,0,0.20)';
    ctx.shadowBlur   = 10;
    ctx.shadowOffsetX = 2; ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#1c0e00';
    ctx.fillText('Şıkı', w/2, h/2);
    ctx.restore();

    snap = ctx.getImageData(0, 0, w, h);
}

// ── Yanma haritası ────────────────────────────────────────────────────
let burnMap  = null;
let workData = null;

function initMaps() {
    burnMap  = new Float32Array(W * H);
    workData = bCtx.createImageData(W, H);
}

// ── Blob'lar ──────────────────────────────────────────────────────────
let blobs = [];
const DURATION = 6000;

function createBlobs() {
    const positions = [
        { x: 0.72, y: 0.08, delay:    0 },
        { x: 0.15, y: 0.62, delay:  600 },
        { x: 0.88, y: 0.55, delay: 1000 },
        { x: 0.40, y: 0.10, delay:  300 },
        { x: 0.55, y: 0.85, delay: 1400 },
        { x: 0.05, y: 0.20, delay:  800 },
    ];
    blobs = positions.map(p => ({
        px:    p.x * W,
        py:    p.y * H,
        delay: p.delay,
        nx:    Math.random() * 300,
        ny:    Math.random() * 300,
        speed: 0.85 + Math.random() * 0.28,
    }));
}

let elapsed = 0;

function updateBurn(dt) {
    elapsed += dt;

    blobs.forEach(blob => {
        const local = elapsed - blob.delay;
        if (local <= 0) return;

        const prog   = Math.min(local / DURATION, 1);
        const eased  = 1 - Math.pow(1 - prog, 1.6);
        const maxR   = Math.min(W, H) * 0.70 * blob.speed;
        const radius = eased * maxR;
        if (radius < 1) return;

        const margin = radius + 55;
        const x0 = Math.max(0, Math.floor(blob.px - margin));
        const x1 = Math.min(W-1, Math.ceil(blob.px + margin));
        const y0 = Math.max(0, Math.floor(blob.py - margin));
        const y1 = Math.min(H-1, Math.ceil(blob.py + margin));

        for (let py = y0; py <= y1; py += 2) {
            for (let px = x0; px <= x1; px += 2) {
                const dx = px - blob.px;
                const dy = py - blob.py;

                // Daha fazla katman = daha ince, daha organik kenar
                const noise =
                    Math.sin(px * 0.052 + blob.nx)        * 18 +
                    Math.cos(py * 0.044 + blob.ny)        * 15 +
                    Math.sin((px + py)  * 0.031)          * 12 +
                    Math.cos((px - py)  * 0.026 + blob.nx)* 9  +
                    Math.sin(px * 0.11  + py * 0.095)     * 6  +
                    Math.cos(px * 0.18  + blob.ny * 0.5)  * 4  +
                    Math.sin(py * 0.22  + blob.nx * 0.3)  * 3;

                const dist = Math.sqrt(dx*dx + dy*dy) + noise;

                if (dist < radius) {
                    // ← daha ince kenar bandı: 10px (eskiden 20px)
                    const edgeW = 10;
                    const v   = Math.min(1, (radius - dist) / edgeW);
                    const idx = py * W + px;
                    if (burnMap[idx] < v) {
                        burnMap[idx] = v;
                        if (px+1 < W) burnMap[idx+1] = Math.max(burnMap[idx+1], v);
                        if (py+1 < H) {
                            burnMap[(py+1)*W+px]   = Math.max(burnMap[(py+1)*W+px], v);
                            if (px+1 < W)
                                burnMap[(py+1)*W+px+1] = Math.max(burnMap[(py+1)*W+px+1], v);
                        }
                    }
                }
            }
        }
    });
}

// ── Canvas çizim ──────────────────────────────────────────────────────
//  v bantları (daha ince, detaylı):
//  0.000 – 0.000  → orijinal kağıt
//  0.000 – 0.080  → beyaz-sarı parlama (en dış kor — çok ince)
//  0.080 – 0.160  → turuncu/kırmızı kor çizgisi
//  0.160 – 0.300  → koyu kahve/yanmış kenar geçişi
//  0.300 – 0.520  → koyu teal-siyah yanmış bölge
//  0.520 – 0.800  → merkez kül → şeffafa
//  0.800 – 1.000  → tam şeffaf

let burnedCount = 0;
let allDone     = false;

function drawBurn() {
    if (!snap || !workData) return;
    if (allDone) { bCtx.clearRect(0,0,W,H); return; }

    const src   = snap.data;
    const dst   = workData.data;
    const total = W * H;
    burnedCount = 0;

    for (let i = 0; i < total; i++) {
        const v  = burnMap[i];
        const pi = i * 4;

        if (v <= 0) {
            dst[pi]   = src[pi];
            dst[pi+1] = src[pi+1];
            dst[pi+2] = src[pi+2];
            dst[pi+3] = src[pi+3];

        } else if (v < 0.08) {
            // En dış — sarı-beyaz parıltı (çok ince bant)
            const t = v / 0.08;
            dst[pi]   = Math.min(255, Math.floor(src[pi]   + (255 - src[pi])   * t * 0.9));
            dst[pi+1] = Math.min(255, Math.floor(src[pi+1] + (230 - src[pi+1]) * t * 0.7));
            dst[pi+2] = Math.min(255, Math.floor(src[pi+2] + (80  - src[pi+2]) * t * 0.4));
            dst[pi+3] = 255;

        } else if (v < 0.16) {
            // Turuncu-kırmızı kor çizgisi
            const t = (v - 0.08) / 0.08;
            dst[pi]   = Math.floor(255 - t * 20);   // ~255→235
            dst[pi+1] = Math.floor(230 * (1-t) + 60 * t); // sarıdan turuncuya
            dst[pi+2] = Math.floor(80  * (1-t));
            dst[pi+3] = 255;

        } else if (v < 0.30) {
            // Turuncu → koyu yanmış kahve-siyah
            const t = (v - 0.16) / 0.14;
            dst[pi]   = Math.floor(235 * (1-t) + 18 * t);
            dst[pi+1] = Math.floor(60  * (1-t) + 38 * t);
            dst[pi+2] = Math.floor(0            + 28 * t);
            dst[pi+3] = 255;

        } else if (v < 0.52) {
            // Koyu teal-siyah (fotoğraftaki karakteristik renk)
            const t = (v - 0.30) / 0.22;
            dst[pi]   = Math.floor(18 * (1-t));
            dst[pi+1] = Math.floor(38 * (1-t) + 22 * (1-t));
            dst[pi+2] = Math.floor(28 * (1-t) + 18 * (1-t));
            dst[pi+3] = 255;

        } else if (v < 0.80) {
            // Kül → şeffafa
            const t = (v - 0.52) / 0.28;
            dst[pi]   = 0;
            dst[pi+1] = Math.floor(18 * (1-t));
            dst[pi+2] = Math.floor(14 * (1-t));
            dst[pi+3] = Math.floor(255 * (1-t));

        } else {
            // Tam şeffaf
            dst[pi] = dst[pi+1] = dst[pi+2] = dst[pi+3] = 0;
            burnedCount++;
        }
    }

    bCtx.putImageData(workData, 0, 0);
    if (burnedCount > total * 0.90) allDone = true;
}

// ── DUMAN SİSTEMİ ─────────────────────────────────────────────────────
// Her duman parçacığı: yavaş yükselen, genişleyen, solar gri bulut

const smokeParticles = [];

function spawnSmoke() {
    if (allDone) return;

    // Yanma kenarında (burnMap 0.05–0.35) duman çıkar
    for (let k = 0; k < 40; k++) {
        const px = Math.floor(Math.random() * W);
        const py = Math.floor(Math.random() * H);
        const v  = burnMap[py * W + px];
        if (v > 0.05 && v < 0.35 && Math.random() < 0.06) {
            smokeParticles.push({
                x:     px + (Math.random()-0.5) * 8,
                y:     py,
                vx:    (Math.random()-0.5) * 0.4,  // çok yavaş yatay
                vy:    -(Math.random() * 0.6 + 0.2), // yavaş yüksel
                life:  1,
                decay: Math.random() * 0.004 + 0.003, // çok yavaş solar
                size:  Math.random() * 22 + 10,       // başlangıç büyüklük
                grow:  Math.random() * 0.12 + 0.06,   // büyüme hızı
                rot:   (Math.random()-0.5) * 0.008,   // hafif dönüş
                angle: Math.random() * Math.PI * 2,
            });
        }
    }
}

function tickAndDrawSmoke() {
    smCtx.clearRect(0, 0, W, H);
    if (!smokeParticles.length) return;

    for (let i = smokeParticles.length - 1; i >= 0; i--) {
        const s = smokeParticles[i];

        // Güncelle
        s.x     += s.vx;
        s.y     += s.vy;
        s.vy    -= 0.003;        // hafif ivme yukarı
        s.vx    += (Math.random()-0.5) * 0.05; // sallanma
        s.life  -= s.decay;
        s.size  += s.grow;
        s.angle += s.rot;

        if (s.life <= 0) { smokeParticles.splice(i, 1); continue; }

        // Çiz — yumuşak gri duman
        const alpha = s.life * 0.18; // çok hafif, yarı saydam
        const r = s.size;

        smCtx.save();
        smCtx.translate(s.x, s.y);
        smCtx.rotate(s.angle);

        const g = smCtx.createRadialGradient(0, 0, 0, 0, 0, r);
        // Gri-koyu duman, ortası biraz daha koyu
        g.addColorStop(0,   `rgba(30,28,25,${alpha * 0.9})`);
        g.addColorStop(0.4, `rgba(45,42,38,${alpha * 0.6})`);
        g.addColorStop(0.75,`rgba(60,56,50,${alpha * 0.25})`);
        g.addColorStop(1,   `rgba(70,65,58,0)`);

        smCtx.beginPath();
        smCtx.ellipse(0, 0, r, r * 0.7, 0, 0, Math.PI * 2);
        smCtx.fillStyle = g;
        smCtx.fill();
        smCtx.restore();
    }
}

// ── Kıvılcımlar ───────────────────────────────────────────────────────
const sparks = [];

function spawnSparks() {
    if (allDone) return;
    for (let k = 0; k < 55; k++) {
        const px = Math.floor(Math.random() * W);
        const py = Math.floor(Math.random() * H);
        const v  = burnMap[py * W + px];
        if (v > 0.02 && v < 0.15 && Math.random() < 0.10) {
            sparks.push({
                x:     px,
                y:     py,
                vx:    (Math.random()-0.5) * 0.9,
                vy:    -(Math.random() * 1.4 + 0.3),
                life:  1,
                decay: Math.random() * 0.018 + 0.014,
                size:  Math.random() * 4 + 1,
                hue:   Math.random() * 35,
            });
        }
    }
}

function tickAndDrawSparks() {
    sCtx.clearRect(0, 0, W, H);
    if (!sparks.length) return;
    sCtx.globalCompositeOperation = 'lighter';

    for (let i = sparks.length-1; i >= 0; i--) {
        const s = sparks[i];
        s.x  += s.vx; s.y += s.vy;
        s.vy -= 0.032; s.vx *= 0.97;
        s.life -= s.decay;
        if (s.life <= 0) { sparks.splice(i, 1); continue; }

        const a = s.life * 0.6;
        const r = Math.max(0.1, s.size * Math.sqrt(s.life));
        const g = sCtx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r);
        g.addColorStop(0,   `hsla(${52+s.hue},100%,96%,${a})`);
        g.addColorStop(0.45,`hsla(${30+s.hue},100%,62%,${a*0.5})`);
        g.addColorStop(1,   `hsla(${s.hue},100%,28%,0)`);
        sCtx.beginPath();
        sCtx.arc(s.x, s.y, r, 0, Math.PI*2);
        sCtx.fillStyle = g;
        sCtx.fill();
    }
    sCtx.globalCompositeOperation = 'source-over';
}

// ── Ana döngü ─────────────────────────────────────────────────────────
let lastTS   = 0;
let started  = false;
let finished = false;

function loop(ts) {
    const dt = Math.min(ts - lastTS, 50);
    lastTS = ts;

    if (started && !allDone) {
        updateBurn(dt);
    }

    drawBurn();
    spawnSmoke();
    tickAndDrawSmoke();
    spawnSparks();
    tickAndDrawSparks();

    if (allDone && !finished) {
        finished = true;
        sCtx.clearRect(0, 0, W, H);
        smCtx.clearRect(0, 0, W, H);
        burnCV.style.transition  = 'opacity 0.5s ease';
        burnCV.style.opacity     = '0';
        smokeCV.style.transition = 'opacity 0.5s ease';
        smokeCV.style.opacity    = '0';
        setTimeout(() => {
            burnCV.style.display  = 'none';
            smokeCV.style.display = 'none';
        }, 500);
    }

    requestAnimationFrame(loop);
}

// ── Başlat ────────────────────────────────────────────────────────────
window.addEventListener('resize', () => {
    resize(); initMaps(); createBlobs();
});

document.fonts.ready.then(() => {
    W = burnCV.width = smokeCV.width = sparksCV.width  = window.innerWidth;
    H = burnCV.height= smokeCV.height= sparksCV.height = window.innerHeight;
    buildPaperSnapshot();
    initMaps();
    createBlobs();

    if (snap) bCtx.putImageData(snap, 0, 0);

    setTimeout(() => {
        started = true;
        requestAnimationFrame(ts => { lastTS = ts; loop(ts); });
    }, 1200);
});

// ── Lamba toggle ──────────────────────────────────────────────────────
let lampOn = false;

function toggleLamp() {
    lampOn = !lampOn;

    const beam      = document.getElementById('lampBeam');
    const shadeGlow = document.getElementById('shadeGlow');
    const bulbGlow  = document.getElementById('bulbGlow');
    const eyeL      = document.getElementById('eyeL');
    const eyeR      = document.getElementById('eyeR');
    const sleepL    = document.getElementById('sleepL');
    const sleepR    = document.getElementById('sleepR');

    if (lampOn) {
        beam.setAttribute('fill', 'rgba(255,210,80,0.13)');
        shadeGlow.setAttribute('fill', 'rgba(255,210,80,0.35)');
        bulbGlow.setAttribute('fill', 'rgba(255,240,120,0.9)');
        eyeL.setAttribute('r', '3.5'); eyeL.setAttribute('fill', '#1a0e04');
        eyeR.setAttribute('r', '3.5'); eyeR.setAttribute('fill', '#1a0e04');
        sleepL.style.display = 'none';
        sleepR.style.display = 'none';
        lampLight.classList.add('on');
        loginCard.classList.add('lit');
        lampHint.textContent = 'Lambayı kapat';
    } else {
        beam.setAttribute('fill', 'rgba(255,210,80,0)');
        shadeGlow.setAttribute('fill', 'rgba(255,200,80,0)');
        bulbGlow.setAttribute('fill', 'rgba(255,230,100,0)');
        eyeL.setAttribute('r', '0'); eyeR.setAttribute('r', '0');
        sleepL.style.display = ''; sleepR.style.display = '';
        lampLight.classList.remove('on');
        loginCard.classList.remove('lit');
        lampHint.textContent = 'Lambayı aç';
    }
}

// ── Login — API bağlantısı ────────────────────────────────────────────
const API = window.location.port === '3000' ? '' : 'http://localhost:3000';

// Giriş durumu: 'normal' | 'otp_wait'
let loginState   = 'normal';
let otpUsername  = '';

async function handleLogin() {
    if (!lampOn) return;

    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value.trim();
    const btn      = document.querySelector('.login-card button');

    // ── OTP DOĞRULAMA ADIMI ───────────────────────────────
    if (loginState === 'otp_wait') {
        if (!password) { showError('Lütfen e-postanıza gelen kodu girin.'); shake(); return; }
        btn.textContent = '⏳ Doğrulanıyor...';
        btn.disabled    = true;
        hideError();
        try {
            const res  = await fetch(`${API}/api/login/verify-otp`, {
                method:  'POST',
                headers: { 'Content-Type': 'application/json' },
                body:    JSON.stringify({ username: otpUsername, code: password })
            });
            const veri = await res.json();
            if (!res.ok) {
                showError(veri.message || 'Kod hatalı veya süresi dolmuş.');
                btn.textContent = 'Kodu Doğrula →';
                btn.disabled = false;
                shake(); return;
            }
            loginSuccess(veri, btn);
        } catch(e) {
            showError('Bağlantı hatası: ' + e.message);
            btn.textContent = 'Kodu Doğrula →';
            btn.disabled = false;
        }
        return;
    }

    // ── NORMAL GİRİŞ ADIMI ───────────────────────────────
    if (!username || !password) {
        showError('Kullanıcı adı ve şifre zorunludur.');
        shake(); return;
    }

    btn.textContent = '⏳ Giriş yapılıyor...';
    btn.disabled    = true;
    hideError();

    try {
        // 1. Önce admin şifre girişi dene
        const res  = await fetch(`${API}/api/login`, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ username, password })
        });
        const veri = await res.json();

        if (res.ok) {
            // Admin/manager → direkt giriş
            loginSuccess(veri, btn);
            return;
        }

        // 2. Şifre yanlış → çalışan OTP akışını dene
        // Kullanıcı var mı kontrol et
        const otpRes = await fetch(`${API}/api/login/request-otp`, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ username })
        });
        const otpData = await otpRes.json();

        if (!otpRes.ok) {
            // Kullanıcı hiç bulunamadı
            showError(veri.message || 'Kullanıcı adı veya şifre hatalı.');
            btn.textContent = 'Giriş Yap';
            btn.disabled    = false;
            shake(); return;
        }

        // OTP gönderildi → UI'ı kodu gir moduna geç
        loginState  = 'otp_wait';
        otpUsername = username;

        const pwInput = document.getElementById('password');
        const unInput = document.getElementById('username');

        pwInput.value       = '';
        pwInput.placeholder = '📧 E-postanıza gelen 6 haneli kod';
        pwInput.type        = 'number';
        pwInput.setAttribute('maxlength','6');
        unInput.disabled    = true;

        btn.textContent      = 'Kodu Doğrula →';
        btn.disabled         = false;
        btn.style.background = 'linear-gradient(135deg,#2a9d8f,#1e7268)';

        // Gizle yerine bilgi göster
        showError('✅ Kod gönderildi: ' + (otpData.email||'e-postanıza') + ' · 2 dakika geçerli');
        document.getElementById('loginError').style.color = 'rgba(46,204,113,0.9)';
        pwInput.focus();

    } catch (err) {
        showError('Bağlantı hatası: ' + err.message);
        btn.textContent = 'Giriş Yap';
        btn.disabled    = false;
    }
}

function loginSuccess(veri, btn) {
    const u = veri.user || veri.kullanici || {};
    localStorage.setItem('siki_token', veri.token);
    localStorage.setItem('siki_user',  JSON.stringify(u));

    btn.textContent      = '✓ Hoş Geldiniz, ' + (u.fullName || u.username || 'Kullanıcı') + '!';
    btn.style.background = 'linear-gradient(135deg,#22a855,#16843a)';
    btn.disabled         = true;

    // Role göre yönlendir
    setTimeout(() => {
        if (u.role === 'admin' || u.role === 'manager') {
            window.location.href = 'admin_pages/dashboard.html';
        } else {
            window.location.href = 'employee_pages/index.html';
        }
    }, 1200);
}

function shake() {
    loginCard.style.animation = 'none';
    loginCard.offsetHeight;
    loginCard.style.animation = 'shake 0.35s ease';
}

function showError(msg) {
    let el = document.getElementById('loginError');
    if (!el) {
        el = document.createElement('p');
        el.id = 'loginError';
        el.style.cssText = `
            color: rgba(255,100,60,0.9);
            font-size: 0.78rem;
            margin-top: -4px;
            margin-bottom: 8px;
            text-align: center;
            min-height: 18px;
            transition: opacity 0.3s;
        `;
        const btn = document.querySelector('.login-card button');
        btn.parentNode.insertBefore(el, btn);
    }
    el.textContent = msg;
    el.style.opacity = '1';
}

function hideError() {
    const el = document.getElementById('loginError');
    if (el) el.style.opacity = '0';
}

// Enter tuşu desteği
document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && lampOn) handleLogin();
});

const st = document.createElement('style');
st.textContent = `@keyframes shake {
    0%,100%{transform:translateX(0)}
    25%{transform:translateX(-7px)}
    75%{transform:translateX(7px)}
}`;
document.head.appendChild(st);