// GLOBAL STATE
let activeStore = { id: null, name: 'SukranBaxmazli', category: '' };
let activeBranch = { id: null, code: '', manager: '' };

document.addEventListener('DOMContentLoaded', () => {
    loadPage('dashboard');

    const storeToggle = document.getElementById('store-toggle');
    const storePanel = document.getElementById('store-dropdown-panel');

    storeToggle.addEventListener('click', () => {
        storeToggle.classList.toggle('rotate');
        storePanel.classList.toggle('active');
        if(storePanel.classList.contains('active')) fetchStoresAndBranches();
    });

    // Lightbox Logic
    const logoTrigger = document.getElementById('logo-trigger');
    const lightbox = document.getElementById('lightbox');
    const lightboxImg = document.getElementById('lightbox-img');
    const closeBtn = document.querySelector('.close-btn');

    if (logoTrigger) {
        logoTrigger.addEventListener('click', () => {
            lightboxImg.src = logoTrigger.src; 
            lightbox.style.display = 'flex';
            document.body.style.overflow = 'hidden'; 
        });
    }

    if (closeBtn) {
        closeBtn.addEventListener('click', () => {
            lightbox.style.display = 'none';
            document.body.style.overflow = 'auto';
        });
    }
});

// 1. Mağazaları ve Şubeleri Çek
async function fetchStoresAndBranches() {
    try {
        const res = await fetch('http://localhost:3000/api/stores');
        const stores = await res.json();
        
        // Diğer Mağazalar Listesi (Aktif olanı ayır)
        const otherList = document.getElementById('other-stores-list');
        otherList.innerHTML = stores
            .filter(s => s.id !== activeStore.id)
            .map(s => `
                <div class="store-item" onclick="selectStore(${s.id}, '${s.store_name}', '${s.category}')">
                    <i class="fa-solid fa-store"></i> ${s.store_name}
                </div>
            `).join('');

        // Eğer bir mağaza seçiliyse şubelerini getir
        if (activeStore.id) fetchBranches(activeStore.id);
    } catch (err) { console.error("Veri yüklenemedi:", err); }
}

// 2. Şubeleri Getir ve Listele
async function fetchBranches(storeId) {
    try {
        const res = await fetch(`http://localhost:3000/api/branches/${storeId}`);
        const branches = await res.json();
        const branchList = document.getElementById('branch-list-items');

        if (branches.length > 0) {
            branchList.innerHTML = branches.map((b, index) => `
                <div class="branch-item ${activeBranch.id === b.id ? 'selected' : (index === 0 && !activeBranch.id ? 'selected' : '')}" 
                     onclick="setActiveBranch(${b.id}, '${b.branch_code}', '${b.manager_name}', this)">
                    <span><i class="fa-solid fa-location-dot"></i> ${b.branch_code}</span>
                    ${index === 0 ? '<span class="mgr-tag">Yönetici</span>' : ''}
                </div>
            `).join('');

            // İlk açılışta veya mağaza değişiminde ilk şubeyi yönetici seç
            if (!activeBranch.id) {
                setActiveBranch(branches[0].id, branches[0].branch_code, branches[0].manager_name);
            }
        } else {
            branchList.innerHTML = '<div class="store-item" style="opacity:0.5; font-size:0.75rem;">Henüz filial yok.</div>';
        }
    } catch (err) { console.error("Filiallar çekilemedi:", err); }
}

// 3. Mağaza Seçimi
function selectStore(id, name, category) {
    activeStore = { id, name, category };
    activeBranch = { id: null, code: '', manager: '' }; // Şube seçimini sıfırla
    document.getElementById('display-store-name').innerText = name;
    fetchBranches(id);
    fetchStoresAndBranches();
}

// 4. Filial Seçimi
function setActiveBranch(id, code, manager, el = null) {
    activeBranch = { id, code, manager };
    console.log("Aktif Filial:", activeBranch);
    
    if (el) {
        document.querySelectorAll('.branch-item').forEach(item => item.classList.remove('selected'));
        el.classList.add('selected');
    }
}

function loadPage(pageName) {
    const contentArea = document.getElementById('content-area');
    contentArea.innerHTML = `<div style="text-align:center; margin-top:100px;"><i class="fas fa-circle-notch fa-spin fa-3x"></i></div>`;

    fetch(`./pages/${pageName}.html`)
        .then(res => {
            if (!res.ok) throw new Error(`Sayfa bulunamadı: ${pageName}`);
            return res.text();
        })
        .then(html => {
            contentArea.innerHTML = html;
            updateActiveMenu(pageName);
            const scripts = contentArea.querySelectorAll("script");
            scripts.forEach(oldScript => {
                const newScript = document.createElement("script");
                Array.from(oldScript.attributes).forEach(attr => newScript.setAttribute(attr.name, attr.value));
                newScript.appendChild(document.createTextNode(oldScript.innerHTML));
                oldScript.parentNode.replaceChild(newScript, oldScript);
            });
        })
        .catch(err => { contentArea.innerHTML = `<div class="page-card"><h2>Hata</h2><p>${err.message}</p></div>`; });
}

function updateActiveMenu(pageName) {
    document.querySelectorAll('.menu-item').forEach(item => {
        item.classList.remove('active');
        const clickAttr = item.getAttribute('onclick');
        if (clickAttr && clickAttr.includes(pageName)) item.classList.add('active');
    });
}