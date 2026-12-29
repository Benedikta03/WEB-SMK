/* =========================================================================
   AP Monitoring School — Application Frontend
   Pure vanilla JS, talks to local Node server (server.js).
   ========================================================================= */

'use strict';

/* -------------------------------------------------------------------------
   Global state
   ---------------------------------------------------------------------- */

let currentUser = null;
let stateCache = null;
let pollingTimer = null;
let pollingInterval = 15000;
let offlineDetector = new Map(); // ip -> { wasOnline, count }
let audioCtx = null;
let alarmEnabled = true;

/* -------------------------------------------------------------------------
   DOM refs (cached after init)
   ---------------------------------------------------------------------- */

const els = {
    loginView: null,
    appView: null,
    loginForm: null,
    loginError: null,
    loginUsername: null,
    loginPassword: null,
    loginBtn: null,
    sidebar: null,
    navItems: null,
    view: null,
    pageTitle: null,
    pageSubtitle: null,
    modeBadge: null,
    themeBtn: null,
    roleBadge: null,
    userName: null,
    userRole: null,
    userAvatar: null,
    logoutBtn: null,
    menuBtn: null,
    sidebarBackdrop: null,
    netDot: null,
    netLabel: null,
    netModeLabel: null,
    navApCount: null,
    navInvCount: null,
    navExamDot: null,
    toastHost: null,
    modalHost: null,
    demoCredBtns: null
};

/* -------------------------------------------------------------------------
   Utilities
   ---------------------------------------------------------------------- */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str == null ? '' : String(str);
    return div.innerHTML;
}

function formatTime(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatDate(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatUptime(ms) {
    if (!ms) return '—';
    const sec = Math.floor(ms / 1000);
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return `${d}d ${h.toString().padStart(2, '0')}h`;
}

function rssiToBars(rssi) {
    if (rssi >= -55) return 4;
    if (rssi >= -65) return 3;
    if (rssi >= -75) return 2;
    if (rssi >= -85) return 1;
    return 0;
}

function signalClass(rssi) {
    const bars = rssiToBars(rssi);
    return `signal s${bars}`;
}

function bwBar(rx, tx, max = 100) {
    const total = (rx || 0) + (tx || 0);
    const pct = Math.min(100, (total / max) * 100);
    return `<div class="bw-bar"><span style="width:${pct}%"></span></div>`;
}

function showToast(message, type = 'info', detail = '') {
    const host = els.toastHost;
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `<strong>${escapeHtml(message)}</strong>${detail ? `<span>${escapeHtml(detail)}</span>` : ''}`;
    host.appendChild(toast);
    setTimeout(() => {
        toast.style.animation = 'toastIn 200ms var(--ease) reverse both';
        setTimeout(() => toast.remove(), 200);
    }, 4000);
}

function playAlarm() {
    if (!alarmEnabled) return;
    try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 880;
        gain.gain.value = 0.08;
        osc.connect(gain).connect(audioCtx.destination);
        osc.start();
        setTimeout(() => { osc.frequency.value = 660; }, 150);
        setTimeout(() => { osc.stop(); gain.disconnect(); }, 300);
    } catch (e) {
        console.warn('Audio alarm failed:', e);
    }
}

async function apiFetch(path, options = {}) {
    const res = await fetch(path, {
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
        ...options
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const err = new Error(data.error || `HTTP ${res.status}`);
        err.status = res.status;
        throw err;
    }
    return data;
}

function setLoading(btn, loading, originalText) {
    if (loading) {
        btn.dataset.originalText = btn.textContent;
        btn.disabled = true;
        btn.innerHTML = `<svg class="spinner" viewBox="0 0 24 24" width="16" height="16"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" fill="none" stroke-dasharray="32 32" stroke-linecap="round"><animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="0.8s" repeatCount="indefinite"/></svg> Memproses...`;
    } else {
        btn.disabled = false;
        btn.textContent = btn.dataset.originalText || originalText || 'OK';
    }
}

/* -------------------------------------------------------------------------
   Modal system
   ---------------------------------------------------------------------- */

function openModal(html) {
    els.modalHost.innerHTML = `
        <div class="modal-backdrop" tabindex="-1">
            <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
                ${html}
            </div>
        </div>`;
    const backdrop = els.modalHost.querySelector('.modal-backdrop');
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeModal(); });
    document.addEventListener('keydown', onModalEsc);
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => backdrop.querySelector('.modal-card')?.focus());
}

function closeModal() {
    els.modalHost.innerHTML = '';
    document.removeEventListener('keydown', onModalEsc);
    document.body.style.overflow = '';
}

function onModalEsc(e) {
    if (e.key === 'Escape') closeModal();
}

/* -------------------------------------------------------------------------
   Theme
   ---------------------------------------------------------------------- */

function initTheme() {
    const saved = localStorage.getItem('apTheme') || 'light';
    document.documentElement.dataset.theme = saved;
    updateThemeIcons(saved);
}

function updateThemeIcons(theme) {
    const isDark = theme === 'dark';
    // CSS handles icon visibility via [data-theme] selectors
}

function toggleTheme() {
    const newTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = newTheme;
    localStorage.setItem('apTheme', newTheme);
    updateThemeIcons(newTheme);
}

/* -------------------------------------------------------------------------
   Authentication
   ---------------------------------------------------------------------- */

async function checkSession() {
    try {
        const data = await apiFetch('/api/me');
        if (data.ok && data.user) {
            currentUser = data.user;
            return true;
        }
    } catch (e) {
        // ignore
    }
    currentUser = null;
    return false;
}

async function doLogin(username, password) {
    const data = await apiFetch('/api/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
    });
    currentUser = data.user;
    return data;
}

async function doLogout() {
    try { await apiFetch('/api/logout', { method: 'POST' }); } catch (e) { /* sesi mungkin sudah berakhir */ }
    currentUser = null;
    stopPolling();
    showApp(false);
}

function showApp(loggedIn) {
    els.loginView.hidden = loggedIn;
    els.appView.hidden = !loggedIn;
    if (loggedIn) {
        currentPage = 'dashboard';
        applyRoleUI();
        navigate('dashboard');
        startPolling();
    } else {
        stopPolling();
        stateCache = null;
        currentPage = 'dashboard';
    }
}

const ROLE_LABEL = { admin: 'Admin / Teknisi', tu: 'Staf TU', guru: 'Guru / Pengawas' };
const ROLE_PAGES = { tu: ['dashboard', 'exam', 'inventory', 'topology', 'lab_loans'], guru: ['dashboard', 'exam', 'inventory', 'topology', 'lab_loans', 'violations'] };
function roleLabel(role) { return ROLE_LABEL[role] || ROLE_LABEL.guru; }
function pagesFor(role) { return role === 'admin' ? null : (ROLE_PAGES[role] || ROLE_PAGES.guru); }
function canManageAssets() { return ['admin', 'tu'].includes(currentUser?.role); }

function applyRoleUI() {
    const isAdmin = currentUser?.role === 'admin';
    const rl = roleLabel(currentUser?.role);
    const displayName = currentUser?.name || currentUser?.username || '—';
    if (els.userName) els.userName.textContent = displayName;
    if (els.userRole) els.userRole.textContent = currentUser ? `${currentUser.username || '—'} · ${rl}` : '—';
    if (els.userAvatar) els.userAvatar.textContent = displayName.trim().charAt(0).toUpperCase() || '?';
    els.roleBadge.textContent = rl;
    els.roleBadge.title = currentUser ? `Login sebagai ${displayName} (${currentUser.username})` : '';
    els.roleBadge.style.display = 'inline-flex';

    $$('.nav-item').forEach(item => { item.style.display = ''; });

    // Hide admin-only nav items
    $$('[data-admin="true"]').forEach(el => {
        el.style.display = isAdmin ? 'flex' : 'none';
    });

    // Batasi halaman per role: Staf TU (inventaris + peminjaman lab) & Guru
    const allowed = pagesFor(currentUser?.role);
    if (allowed) {
        $$('.nav-item').forEach(item => {
            if (!allowed.includes(item.dataset.page)) item.style.display = 'none';
        });
    }
}

/* -------------------------------------------------------------------------
   Page routing
   ---------------------------------------------------------------------- */

const PAGE_META = {
    dashboard: ['Dashboard', 'Ringkasan kondisi jaringan lokal sekolah'],
    aps: ['Access Points', 'Kelola AP per lab/gedung'],
    topology: ['Topologi Jaringan', 'Pohon koneksi router, switch/PoE, dan access point'],
    inventory: ['Inventaris Barang', 'Pendataan aset, kondisi, dan peminjaman barang lab'],
    lab_loans: ['Lab & Peminjaman', 'Peminjaman alat praktik dan jadwal pemakaian lab'],
    clients: ['Clients & Bandwidth', 'Pantau client terhubung, sinyal, dan kontrol bandwidth'],
    hotspot: ['Hotspot & Kelas', 'Manajemen jurusan, user WiFi, dan captive portal hotspot'],
    exam: ['Exam & Schedule', 'Kontrol Exam Mode per lab/AP dan jadwal SSID CBT'],
    violations: ['Pelanggaran', 'Akses ke situs terblokir (judi, porn, malware, game, sosmed) per akun hotspot'],
    security: ['Security & Tools', 'Pemindaian keamanan dan utilitas diagnostik jaringan'],
    blockweb: ['Block Web', 'Blokir akses situs web lewat Layer7 firewall MikroTik'],
    logs: ['Logs & Maintenance', 'Audit log aktivitas dan tiket maintenance'],
    settings: ['Settings & Users', 'Konfigurasi router, SNMP, polling, dan manajemen user']
};

let currentPage = 'dashboard';

function navigate(page) {
    if (!currentUser) return;
    const allowed = pagesFor(currentUser.role);
    if (allowed && !allowed.includes(page)) {
        showToast('Akses ditolak', 'error', `Halaman ini tidak terbuka untuk ${roleLabel(currentUser.role)}`);
        return;
    }
    currentPage = page;
    $$('.nav-item').forEach(btn => btn.classList.toggle('active', btn.dataset.page === page));
    const meta = PAGE_META[page] || PAGE_META.dashboard;
    els.pageTitle.textContent = meta[0];
    els.pageSubtitle.textContent = meta[1];
    renderPage(page);
    closeSidebar();
}

function closeSidebar() {
    els.sidebar.classList.remove('open');
    els.sidebarBackdrop.hidden = true;
}

/* -------------------------------------------------------------------------
   Main render dispatch
   ---------------------------------------------------------------------- */

async function renderPage(page, silent = false) {
    if (!silent) els.view.innerHTML = '<div class="empty-state"><div class="spinner"></div><p>Memuat...</p></div>';
    try {
        switch (page) {
            case 'dashboard': await renderDashboard(); break;
            case 'aps': await renderAPs(); break;
            case 'topology': await renderTopology(); break;
            case 'inventory': await renderInventory(); break;
            case 'lab_loans': await renderLabLoans(); break;
            case 'clients': await renderClients(); break;
            case 'hotspot': await renderHotspot(); break;
            case 'exam': await renderExam(); break;
            case 'violations': await renderViolations(); break;
            case 'security': await renderSecurity(); break;
            case 'blockweb': await renderBlockWeb(); break;
            case 'logs': await renderLogs(); break;
            case 'settings': await renderSettings(); break;
            default: await renderDashboard();
        }
    } catch (e) {
        console.error('Render error:', e);
        els.view.innerHTML = `<div class="empty-state"><strong>Gagal memuat</strong><span>${escapeHtml(e.message)}</span></div>`;
    }
}

/* -------------------------------------------------------------------------
   Polling & state sync
   ---------------------------------------------------------------------- */

async function fetchState() {
    const data = await apiFetch('/api/state');
    if (!data.ok) throw new Error(data.error);
    stateCache = data.state;
    return stateCache;
}

function startPolling() {
    stopPolling();
    pollingInterval = (stateCache?.settings?.pollingInterval || 15) * 1000;
    doPoll();
    pollingTimer = setInterval(doPoll, pollingInterval);
}

function stopPolling() {
    if (pollingTimer) clearInterval(pollingTimer);
    pollingTimer = null;
}

async function doPoll() {
    try {
        const oldAps = stateCache?.aps || [];
        const state = await fetchState();
        detectOfflineChanges(oldAps, state.aps);
        updateGlobalUI(state);

        // Jangan timpa form yang sedang diisi atau modal yang terbuka.
        const modalOpen = els.modalHost.children.length > 0;
        const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || '');
        if (mapInteracting) return;
        if (currentPage === 'inventory') return;
        if (currentPage === 'lab_loans') return;
        if (currentPage === 'dashboard') renderDashboardContent(state);
        else if (currentPage === 'topology') { if (!modalOpen && !typing) renderTopologyContent(state); }
        else if (!modalOpen && !typing && !(currentPage === 'aps' && mapMode !== 'view')) await renderPage(currentPage, true);
    } catch (e) {
        console.error('Poll error:', e);
        if (e.status === 401) {
            currentUser = null;
            showApp(false);
            showToast('Sesi berakhir', 'warning', 'Silakan login kembali');
        }
    }
}

function detectOfflineChanges(oldAps, newAps) {
    const oldMap = new Map(oldAps.map(ap => [ap.id, ap]));
    newAps.forEach(ap => {
        const old = oldMap.get(ap.id);
        if (old && old.status === 'online' && ap.status === 'offline') {
            const key = `offline-${ap.id}`;
            const prev = offlineDetector.get(key) || { count: 0 };
            prev.count++;
            prev.name = ap.name;
            prev.ip = ap.ip;
            offlineDetector.set(key, prev);
            if (prev.count === 1) {
                showToast('AP Offline', 'warning', `${ap.name} (${ap.ip}) menjadi offline`);
                playAlarm();
            }
        } else if (old && old.status !== 'online' && ap.status === 'online') {
            offlineDetector.delete(`offline-${ap.id}`);
        }
    });
}

function updateGlobalUI(state) {
    const isLive = state.settings.networkMode === 'live';
    els.modeBadge.textContent = isLive ? 'LIVE' : 'SIM';
    els.modeBadge.className = `badge ${isLive ? 'badge-live' : 'badge-neutral'}`;

    const online = state.aps.filter(a => a.status === 'online').length;
    const total = state.aps.length;
    els.navApCount.textContent = `${online}/${total}`;
    if (els.navInvCount) els.navInvCount.textContent = String((state.inventory || []).length);
    if (els.navBlockCount) els.navBlockCount.textContent = String((state.webBlocks || []).filter(w => w.enabled).length);

    const examActive = state.exam?.active;
    els.navExamDot.hidden = !examActive;

    const netOk = online > 0;
    els.netDot.className = `dot ${netOk ? 'dot-online' : 'dot-offline'}`;
    els.netLabel.textContent = netOk ? 'Terhubung' : 'Terputus';
    els.netModeLabel.textContent = isLive ? 'Mode Live (ICMP/SNMP)' : 'Mode Simulasi';

    alarmEnabled = state.settings.alarmEnabled !== false;
}

/* -------------------------------------------------------------------------
   Dashboard page
   ---------------------------------------------------------------------- */

function switchNamesFrom(aps) {
    return [...new Set((aps || []).map(a => String(a.switchName || '').trim()).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b));
}

function offlineSwitchGroups(aps) {
    const counts = {};
    (aps || []).forEach(a => {
        if (a.status === 'offline' && a.switchName) counts[a.switchName] = (counts[a.switchName] || 0) + 1;
    });
    return Object.entries(counts).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]);
}

function switchAlertHtml(aps) {
    const groups = offlineSwitchGroups(aps);
    if (!groups.length) return '';
    return `<div class="switch-alert" role="alert">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M10.3 3.9L2.5 18a2 2 0 001.7 3h15.6a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"></path><path d="M12 9v4"></path><circle cx="12" cy="17" r=".8" fill="currentColor" stroke="none"></circle></svg>
        <div class="switch-alert-body">${groups.map(([name, n]) => `<div><strong>${n} AP di ${escapeHtml(name)} offline bersamaan</strong><span>Cek switch / PoE.</span></div>`).join('')}</div>
    </div>`;
}

async function renderTopology() {
    const state = await fetchState();
    renderTopologyContent(state);
}

function topoStatus(ap) {
    if (ap.status === 'online') return { key: 'online', label: 'Online' };
    if (ap.status === 'maintenance') return { key: 'maintenance', label: 'Maintenance' };
    return { key: 'offline', label: 'Offline' };
}

function renderTopologyContent(state) {
    const groups = {};
    (state.aps || []).forEach(ap => {
        const key = String(ap.switchName || '').trim() || 'Tanpa Switch';
        (groups[key] = groups[key] || []).push(ap);
    });
    const names = Object.keys(groups).sort((a, b) => a.localeCompare(b));
    if (topoSwitchFilter !== 'all' && !names.includes(topoSwitchFilter)) topoSwitchFilter = 'all';
    const visible = topoSwitchFilter === 'all' ? names : names.filter(n => n === topoSwitchFilter);
    const routerIp = state.settings?.router?.host || state.settings?.gateway || '—';
    const routerMode = state.settings?.router?.api ? String(state.settings.router.api).toUpperCase() : 'ROUTER';

    const branchHtml = visible.map(name => {
        const aps = groups[name].slice().sort((a, b) => String(a.switchPort || '').localeCompare(String(b.switchPort || ''), undefined, { numeric: true }));
        const off = aps.filter(a => a.status === 'offline').length;
        const online = aps.filter(a => a.status === 'online').length;
        const alert = off >= 2 || (aps.length > 0 && off === aps.length);
        return `<div class="topo-branch ${alert ? 'is-alert' : 'is-ok'}">
            <div class="topo-node topo-switch">
                <span class="topo-kicker">Switch / Sumber PoE</span>
                <strong>${escapeHtml(name)}</strong>
                <small>${online}/${aps.length} AP online${alert ? ` · ${off} offline` : ''}</small>
            </div>
            <div class="topo-ap-list">
                ${aps.map(ap => {
                    const st = topoStatus(ap);
                    const clientCount = (state.clients || []).filter(c => c.apId === ap.id).length;
                    return `<button type="button" class="topo-ap ${st.key}" data-topo-ap="${escapeHtml(ap.id)}" aria-label="${escapeHtml(ap.name)} — ${st.label}">
                        <span class="topo-port">${escapeHtml(ap.switchPort || 'Port —')}</span>
                        <strong>${escapeHtml(ap.name)}</strong>
                        <span class="topo-ip mono">${escapeHtml(ap.ip || '—')}</span>
                        <span class="topo-ap-meta"><i class="topo-dot ${st.key}"></i>${st.label} · ${clientCount} client</span>
                    </button>`;
                }).join('')}
            </div>
        </div>`;
    }).join('');

    els.view.innerHTML = `
        <section class="page-section">
            <div class="section-head">
                <div><h1>Topologi Jaringan</h1><p>Pohon koneksi otomatis dari Router Utama ke Switch/PoE lalu Access Point.</p></div>
            </div>
            <div class="topo-toolbar">
                <div class="topo-tools">
                    <label class="switch-filter" for="topoSwitchFilter"><span>Switch</span>
                        <select id="topoSwitchFilter"><option value="all">Semua Switch</option>${names.map(n => `<option value="${escapeHtml(n)}" ${topoSwitchFilter === n ? 'selected' : ''}>${escapeHtml(n)}</option>`).join('')}</select>
                    </label>
                    <div class="topo-toggle" id="topoViewToggle" role="group" aria-label="Orientasi topologi">
                        <button type="button" data-topo-view="vertical" class="${topoOrientation === 'vertical' ? 'active' : ''}">Vertikal</button>
                        <button type="button" data-topo-view="horizontal" class="${topoOrientation === 'horizontal' ? 'active' : ''}">Horizontal</button>
                    </div>
                </div>
                <div class="topo-legend">
                    <span><i class="topo-dot online"></i>Online</span><span><i class="topo-dot offline"></i>Offline</span><span><i class="topo-dot maintenance"></i>Maintenance</span><span><i class="topo-line alert"></i>Gangguan switch</span>
                </div>
            </div>
            <div class="topo-map ${topoOrientation === 'horizontal' ? 'is-horizontal' : ''}" id="topoMap">
                <div class="topo-root-wrap"><div class="topo-node topo-router"><span class="topo-kicker">Level 1 · Gateway</span><strong>Router Utama / MikroTik</strong><span class="topo-ip mono">${escapeHtml(routerIp)}</span><small>${escapeHtml(routerMode)}</small></div></div>
                <div class="topo-trunk"></div>
                <div class="topo-grid">${branchHtml || '<div class="empty-state"><strong>Belum ada AP</strong><span>Tambahkan Access Points untuk membentuk topologi.</span></div>'}</div>
            </div>
        </section>`;

    $('#topoSwitchFilter')?.addEventListener('change', e => {
        topoSwitchFilter = e.target.value;
        renderTopologyContent(state);
    });
    $$('#topoViewToggle button').forEach(btn => btn.addEventListener('click', () => {
        topoOrientation = btn.dataset.topoView === 'horizontal' ? 'horizontal' : 'vertical';
        renderTopologyContent(state);
    }));
    $$('[data-topo-ap]').forEach(btn => btn.addEventListener('click', () => {
        const ap = (state.aps || []).find(a => a.id === btn.dataset.topoAp);
        if (ap) openMapAPDetail(ap);
    }));
}

async function renderDashboard() {
    const state = await fetchState();
    renderDashboardContent(state);
}

function renderDashboardContent(state) {
    const online = state.aps.filter(a => a.status === 'online').length;
    const offline = state.aps.filter(a => a.status === 'offline').length;
    const maint = state.aps.filter(a => a.status === 'maintenance').length;
    const total = state.aps.length;
    const totalClients = state.clients.length;
    const onlineClients = state.clients.filter(c => c.online).length;
    const blockedClients = state.clients.filter(c => c.blocked).length;
    const totalTx = state.clients.reduce((s, c) => s + (c.tx || 0), 0);
    const totalRx = state.clients.reduce((s, c) => s + (c.rx || 0), 0);
    const openTickets = state.tickets.filter(t => t.status !== 'resolved').length;
    const locationSummary = Object.entries(groupAPsByLocation(state.aps))
        .map(([loc, aps]) => ({ loc, total: aps.length, online: aps.filter(a => a.status === 'online').length }))
        .sort((a, b) => a.loc.localeCompare(b.loc));

    const isLive = state.settings.networkMode === 'live';
    const lastScan = state.security.lastScan ? formatDate(state.security.lastScan) : 'Belum pernah';

    els.view.innerHTML = `
        <div class="section-head">
            <div>
                <h2>Dashboard</h2>
                <p>Ringkasan kondisi jaringan lokal sekolah</p>
            </div>
        </div>

        <div class="stats-grid">
            <article class="stat-card stat-success">
                <div class="stat-top"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M5 12.5a10 10 0 0 1 14 0"></path><path d="M8 15.5a6 6 0 0 1 8 0"></path><circle cx="12" cy="19" r="1"></circle></svg>Access Points Online</div>
                <div class="stat-value">${online}</div>
                <div class="stat-foot">${total} total · ${offline} offline · ${maint} maintenance</div>
            </article>
            <article class="stat-card stat-sky">
                <div class="stat-top"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="2.5" y="4" width="19" height="12" rx="2"></rect><path d="M8 20h8M12 16v4"></path></svg>Clients Terhubung</div>
                <div class="stat-value">${onlineClients}</div>
                <div class="stat-foot">${totalClients} total · ${blockedClients} diblokir</div>
            </article>
            <article class="stat-card stat-warning">
                <div class="stat-top"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 3v4M12 17v4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M3 12h4M17 12h4M4.9 19.1l2.8-2.8M16.3 7.7l2.8-2.8"></path></svg>Bandwidth (MB)</div>
                <div class="stat-value">${totalRx.toFixed(1)}↓ / ${totalTx.toFixed(1)}↑</div>
                <div class="stat-foot">Agregat semua client aktif</div>
            </article>
            <article class="stat-card stat-danger">
                <div class="stat-top"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M5 3h14v18H5z"></path><path d="M8 8h8M8 12h8M8 16h5"></path></svg>Tiket Maintenance</div>
                <div class="stat-value">${openTickets}</div>
                <div class="stat-foot">${state.tickets.length} total tiket</div>
            </article>
        </div>

        ${switchAlertHtml(state.aps)}

        <div class="dash-grid">
            <section class="surface" style="flex:1; display:flex; flex-direction:column;">
                <div class="panel-head">
                    <h3>Maps Sekolah (Ringkasan)</h3>
                    <div style="display:flex;align-items:center;gap:8px;">
                        <span class="muted">Klik marker untuk detail</span>
                        <button class="btn btn-secondary btn-sm" id="btnOpenMaps">Buka Maps</button>
                        <button class="btn btn-secondary btn-sm" id="btnToggleFloorPlan">Sembunyikan</button>
                    </div>
                </div>
                <div class="panel-pad" style="flex:1; min-height:320px;">
                    <div id="floorPlanSection" class="ap-map-canvas floor-plan-canvas" data-mode="view">
                        <div class="ap-map-grid" aria-hidden="true"></div>
                        <img class="ap-map-img" id="floorPlanImage" src="Denah.jpg" alt="Denah Sekolah" draggable="false">
                        <div id="apMarkersLayer" class="ap-map-markers"></div>
                    </div>
                </div>
            </section>

            <aside style="display:flex; flex-direction:column; gap:12px;">
                <section class="surface">
                    <div class="panel-head"><h3>Aktivitas Terbaru</h3></div>
                    <div class="panel-pad">
                        <ul class="activity-list" id="activityList">
                            ${state.logs.slice(0, 8).map(log => `
                                <li>
                                    <span class="log-level ${log.level}"></span>
                                    <div class="activity-body">
                                        <strong>${escapeHtml(log.action)}</strong> — ${escapeHtml(log.detail)}
                                        <span>${formatDate(log.ts)} · ${escapeHtml(log.actor)}</span>
                                    </div>
                                </li>
                            `).join('') || '<li class="empty-state"><strong>Belum ada aktivitas</strong></li>'}
                        </ul>
                    </div>
                </section>

                <section class="surface">
                    <div class="panel-head"><h3>Keamanan & Status</h3></div>
                    <div class="panel-pad">
                        <div class="notice">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="10"></circle><path d="M12 8v4M12 16h.01"></path></svg>
                            <div>
                                <strong>Mode Jaringan:</strong> ${isLive ? 'Live (ICMP/SNMP/SSH/API)' : 'Simulasi (data demo)'}
                                <br><small>Polling: ${state.settings.pollingInterval || 15}s · Alarm: ${alarmEnabled ? 'Aktif' : 'Mati'} · Scan keamanan terakhir: ${lastScan}</small>
                            </div>
                        </div>
                        ${state.exam.active ? `
                        <div class="notice warn" style="margin-top:8px;">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><path d="M12 9v4M12 17h.01"></path></svg>
                            <div><strong>Exam Mode AKTIF</strong> — ${state.exam.labs.length ? 'Lab: ' + state.exam.labs.join(', ') : 'Semua lab'} · Dimulai: ${formatDate(state.exam.startedAt)} oleh ${escapeHtml(state.exam.startedBy || '—')}</div>
                        </div>` : ''}
                    </div>
                </section>

                <section class="surface">
                    <div class="panel-head"><h3>AP Butuh Perhatian</h3></div>
                    <div class="panel-pad">
                        <ul class="alert-list">
                            ${state.aps.filter(a => a.status !== 'online').slice(0, 5).map(ap => `
                                <li>
                                    <div class="alert-body">
                                        <strong>${escapeHtml(ap.name)}</strong> — ${ap.status === 'offline' ? 'Offline' : 'Maintenance'}
                                        <span>${escapeHtml(ap.ip)} · ${escapeHtml(ap.location)} · Terakhir: ${formatTime(ap.lastSeen)}</span>
                                    </div>
                                </li>
                            `).join('') || '<li class="empty-state"><strong>Semua AP online</strong></li>'}
                        </ul>
                    </div>
                </section>
            </aside>
        </div>

        ${renderExamScheduleMini(state)}
    `;

    renderFloorPlanMarkers(state);

    $('#btnToggleFloorPlan')?.addEventListener('click', () => {
        const section = $('#floorPlanSection');
        if (!section) return;
        const willHide = section.style.display !== 'none';
        section.style.display = willHide ? 'none' : 'block';
        $('#btnToggleFloorPlan').textContent = willHide ? 'Tampilkan' : 'Sembunyikan';
    });
    $('#btnOpenMaps')?.addEventListener('click', () => navigate('aps'));
}

function mapPinMarkup(ap, clients) {
    const p = apMapCoords(ap);
    const statusText = ap.status === 'online' ? 'Online' : ap.status === 'maintenance' ? 'Maintenance' : 'Offline';
    return `<button type="button" class="map-marker ${ap.status}" style="left:${p.x}%;top:${p.y}%;pointer-events:auto;" data-id="${invAttr(ap.id)}" title="${escapeHtml(ap.name)} · ${escapeHtml(ap.ip)} · ${statusText}${clients ? ` · ${clients} client` : ''}">
        <svg class="m-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12.5a10 10 0 0 1 14 0"></path><path d="M8.5 15.7a5.5 5.5 0 0 1 7 0"></path><circle cx="12" cy="19" r="1.2" fill="currentColor" stroke="none"></circle></svg>
        ${clients ? `<span class="m-count">${clients}</span>` : ''}
        <span class="m-name">${escapeHtml(ap.name)}<em>${statusText}</em></span>
    </button>`;
}

function renderFloorPlanMarkers(state) {
    const layer = $('#apMarkersLayer');
    if (!layer) return;
    const visible = state.aps.filter(ap => mapZone === 'all' || (ap.zone || 'main') === mapZone);
    layer.innerHTML = visible.map(ap => {
        const clients = (state.clients || []).filter(c => c.apId === ap.id && c.online).length;
        return mapPinMarkup(ap, clients);
    }).join('');
    $$('#apMarkersLayer .map-marker').forEach(marker => {
        marker.addEventListener('click', () => {
            const ap = state.aps.find(a => a.id === marker.dataset.id);
            if (ap) openMapAPDetail(ap);
        });
    });
}

function renderExamScheduleMini(state) {
    if (!state.settings.cbtServers?.length) return '';
    return `
        <section class="surface" style="margin-top:12px;">
            <div class="panel-head"><h3>Jadwal CBT / Server Ujian</h3></div>
            <div class="panel-pad">
                <ul class="activity-list">
                    ${state.settings.cbtServers.map(ip => `
                        <li>
                            <span class="log-level info"></span>
                            <div class="activity-body">
                                <strong>Server CBT</strong> — ${escapeHtml(ip)}
                                <span>SSID Siswa: ${escapeHtml(state.settings.ssidStudent)} · SSID Guru: ${escapeHtml(state.settings.ssidStaff)}</span>
                            </div>
                        </li>
                    `).join('')}
                </ul>
            </div>
        </section>
    `;
}

/* -------------------------------------------------------------------------
   Access Points page
   ---------------------------------------------------------------------- */

let apFilter = 'all';
let apLocationFilter = 'all';
let apSearch = '';
let apSwitchFilter = 'all';
let topoSwitchFilter = 'all';
let topoOrientation = 'vertical';

function mapPref(key, fallback) {
    try { const v = localStorage.getItem(key); return v == null ? fallback : v; } catch (e) { return fallback; }
}
let mapVisible = mapPref('apMapVisible', '1') !== '0';
let mapZone = 'all';
let mapMode = 'view'; // view | place | drag
let mapInteracting = false;
const MAP_ZONE_LABELS = { all: 'Semua Area', main: 'Main Building', lab: 'Lab Computer / Building A', library: 'Library / Canteen' };

function clampPct(value) { return Math.max(0, Math.min(100, Number(value) || 0)); }

function apMapCoords(ap) {
    if (Number.isFinite(Number(ap.mapX)) && Number.isFinite(Number(ap.mapY))) {
        return { x: clampPct(ap.mapX), y: clampPct(ap.mapY) };
    }
    if (Number.isFinite(Number(ap.x)) && Number.isFinite(Number(ap.y))) {
        return { x: clampPct(Number(ap.x) * 100), y: clampPct(Number(ap.y) * 100) };
    }
    return { x: 50, y: 50 };
}

function mapPointFromEvent(e, canvas) {
    const rect = canvas.getBoundingClientRect();
    return {
        x: clampPct(((e.clientX - rect.left) / rect.width) * 100),
        y: clampPct(((e.clientY - rect.top) / rect.height) * 100)
    };
}

function zoneFromPoint(x, y) {
    if (y >= 55) return 'main';
    if (x >= 55) return 'library';
    return 'lab';
}

async function renderAPs() {
    const state = await fetchState();
    renderAPsContent(state);
}

function renderAPsContent(state) {
    const isAdmin = currentUser.role === 'admin';
    if (apSwitchFilter !== 'all' && !state.aps.some(a => a.switchName === apSwitchFilter)) apSwitchFilter = 'all';

    els.view.innerHTML = `
        <div class="section-head">
            <div>
                <h2>Access Points</h2>
                <p>Kelola AP per lab/gedung — ${state.aps.length} total</p>
            </div>
            <div class="head-actions">
                ${isAdmin ? `
                <button class="btn btn-primary" id="btnAddAP">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="16" height="16"><path d="M12 5v14M5 12h14"></path></svg>
                    Tambah AP
                </button>
                <button class="btn btn-secondary" id="btnDiscover">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="16" height="16"><circle cx="11" cy="11" r="7"></circle><path d="M21 21l-4.3-4.3"></path></svg>
                    Discover
                </button>
                <button class="btn btn-secondary" id="btnScanAll">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="16" height="16"><path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path></svg>
                    Scan All
                </button>
                <button class="btn btn-secondary" id="btnRebootSel">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="16" height="16"><path d="M21 12a9 9 0 00-9-9 9.75 9.75 0 00-6.74 2.74L3 8"></path><path d="M3 3v5h5"></path><path d="M3 12a9 9 0 009 9 9.75 9.75 0 006.74-2.74L21 16"></path><path d="M16 16h5v5"></path></svg>
                    Reboot Terpilih
                </button>
                ` : ''}
            </div>
        </div>

        <div class="toolbar">
            <div class="search-box">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="11" cy="11" r="7"></circle><path d="M21 21l-4.3-4.3"></path></svg>
                <input type="search" id="apSearch" placeholder="Cari nama, IP, MAC, lokasi..." value="${escapeHtml(apSearch)}">
            </div>
            <div class="filter-row" id="apFilterRow">
                <button class="filter-chip ${apFilter==='all'?'active':''}" data-filter="all">Semua</button>
                <button class="filter-chip ${apFilter==='online'?'active':''}" data-filter="online">Online</button>
                <button class="filter-chip ${apFilter==='offline'?'active':''}" data-filter="offline">Offline</button>
                <button class="filter-chip ${apFilter==='maintenance'?'active':''}" data-filter="maintenance">Maintenance</button>
            </div>
            <label class="switch-filter" for="apSwitchFilter"><span>Switch</span>
                <select id="apSwitchFilter">
                    <option value="all">Semua Switch</option>
                    ${switchNamesFrom(state.aps).map(sw => `<option value="${escapeHtml(sw)}" ${apSwitchFilter === sw ? 'selected' : ''}>${escapeHtml(sw)}</option>`).join('')}
                </select>
            </label>
            <div class="filter-row" id="apLocRow">
                <button class="filter-chip ${apLocationFilter==='all'?'active':''}" data-loc="all">Semua Area</button>
                ${[...new Set(state.aps.map(a => a.location || 'Lainnya'))].map(loc => `<button class="filter-chip ${apLocationFilter===loc?'active':''}" data-loc="${escapeHtml(loc)}">${escapeHtml(loc)}</button>`).join('')}
            </div>
        </div>

        ${switchAlertHtml(state.aps)}

        ${renderAPMapPanel(state, isAdmin)}

        <div class="ap-groups" id="apGroups"></div>
    `;

    paintAPGroups(state, isAdmin);
    bindAPMapEvents(state, isAdmin);

    $('#apSearch')?.addEventListener('input', debounce(e => { apSearch = e.target.value; paintAPGroups(state, isAdmin); }, 150));
    $$('#apFilterRow .filter-chip').forEach(btn => btn.addEventListener('click', () => {
        apFilter = btn.dataset.filter;
        $$('#apFilterRow .filter-chip').forEach(b => b.classList.toggle('active', b === btn));
        paintAPGroups(state, isAdmin);
    }));
    $('#apSwitchFilter')?.addEventListener('change', e => {
        apSwitchFilter = e.target.value;
        paintAPGroups(state, isAdmin);
    });
    $$('#apLocRow .filter-chip').forEach(btn => btn.addEventListener('click', () => {
        apLocationFilter = btn.dataset.loc;
        $$('#apLocRow .filter-chip').forEach(b => b.classList.toggle('active', b === btn));
        paintAPGroups(state, isAdmin);
    }));

    if (isAdmin) {
        $('#btnAddAP')?.addEventListener('click', () => openAddAPModal());
        $('#btnDiscover')?.addEventListener('click', doDiscover);
        $('#btnScanAll')?.addEventListener('click', doScanAll);
        $('#btnRebootSel')?.addEventListener('click', doRebootSelected);
    }
}

function renderAPMapPanel(state, isAdmin) {
    const zones = ['all', 'main', 'lab', 'library'];
    const online = state.aps.filter(a => a.status === 'online').length;
    const hint = mapMode === 'place'
        ? 'Klik area di peta untuk menempatkan AP baru. Tekan ESC untuk batal.'
        : mapMode === 'drag'
            ? 'Tarik marker untuk memindahkan posisi AP. Koordinat tersimpan otomatis.'
            : (isAdmin ? 'Klik marker untuk detail & aksi cepat · aktifkan Mode Atur Posisi untuk drag.' : 'Klik marker untuk melihat detail AP (mode lihat).');

    return `
        <section class="surface ap-map-panel" id="apMapPanel">
            <div class="ap-map-head">
                <div>
                    <h3>Maps / Denah Sekolah</h3>
                    <p>Denah lokal offline · ${online}/${state.aps.length} AP online · latar Denah.jpg</p>
                </div>
                <div class="ap-map-actions">
                    ${isAdmin ? `
                    <button class="btn btn-secondary btn-sm ${mapMode === 'place' ? 'active' : ''}" id="btnPlaceAP">+ Tambah Point di Maps</button>
                    <button class="btn btn-secondary btn-sm ${mapMode === 'drag' ? 'active' : ''}" id="btnDragMode">${mapMode === 'drag' ? 'Keluar Mode Drag' : 'Mode Atur Posisi (Drag)'}</button>` : ''}
                    <button class="btn btn-secondary btn-sm" id="btnToggleMap">${mapVisible ? 'Sembunyikan Maps' : 'Tampilkan Maps'}</button>
                </div>
            </div>
            ${mapVisible ? `
            <div class="ap-map-body">
                <div class="ap-map-toolbar">
                    <div class="filter-row" id="mapZoneRow">
                        ${zones.map(z => `<button class="filter-chip ${mapZone === z ? 'active' : ''}" data-zone="${z}">${MAP_ZONE_LABELS[z]}</button>`).join('')}
                    </div>
                    <div class="ap-map-legend">
                        <span><i class="legend-dot online"></i>Online</span>
                        <span><i class="legend-dot offline"></i>Offline</span>
                        <span><i class="legend-dot maintenance"></i>Maintenance</span>
                    </div>
                </div>
                <div class="ap-map-frame">
                    <div class="ap-map-canvas" id="apMapCanvas" data-mode="${mapMode}">
                        <div class="ap-map-grid" aria-hidden="true"></div>
                        <img class="ap-map-img" id="apMapImage" src="Denah.jpg" alt="Denah sekolah" draggable="false">
                        <div class="ap-map-markers" id="apMapMarkers"></div>
                        <div class="ap-map-coords" id="apMapCoords" hidden></div>
                    </div>
                </div>
                <p class="ap-map-hint ${mapMode !== 'view' ? 'active' : ''}" id="apMapHint">${hint}</p>
            </div>` : ''}
        </section>
    `;
}

function bindAPMapEvents(state, isAdmin) {
    $('#btnToggleMap')?.addEventListener('click', () => {
        mapVisible = !mapVisible;
        try { localStorage.setItem('apMapVisible', mapVisible ? '1' : '0'); } catch (e) {}
        renderAPs();
    });
    $$('#mapZoneRow .filter-chip').forEach(btn => btn.addEventListener('click', () => {
        mapZone = btn.dataset.zone;
        $$('#mapZoneRow .filter-chip').forEach(b => b.classList.toggle('active', b === btn));
        paintMapMarkers(state);
    }));
    if (isAdmin) {
        $('#btnPlaceAP')?.addEventListener('click', () => {
            mapMode = mapMode === 'place' ? 'view' : 'place';
            if (mapMode === 'place') mapVisible = true;
            renderAPs();
        });
        $('#btnDragMode')?.addEventListener('click', () => {
            mapMode = mapMode === 'drag' ? 'view' : 'drag';
            if (mapMode === 'drag') mapVisible = true;
            renderAPs();
        });
        const canvas = $('#apMapCanvas');
        if (canvas && mapMode === 'place') {
            canvas.addEventListener('click', e => {
                if (e.target.closest('.map-marker')) return;
                const p = mapPointFromEvent(e, canvas);
                const zone = mapZone !== 'all' ? mapZone : zoneFromPoint(p.x, p.y);
                openAddAPModal({ mapX: +p.x.toFixed(1), mapY: +p.y.toFixed(1), zone });
            });
        }
    }
    paintMapMarkers(state);
}

function paintMapMarkers(state) {
    const host = $('#apMapMarkers');
    if (!host) return;
    const isAdmin = currentUser?.role === 'admin';
    const visible = state.aps.filter(ap => mapZone === 'all' || (ap.zone || 'main') === mapZone);
    if (!visible.length) {
        host.innerHTML = '<p class="ap-map-empty">Tidak ada AP di area ini.</p>';
        return;
    }
    host.innerHTML = visible.map(ap => {
        const clients = (state.clients || []).filter(c => c.apId === ap.id && c.online).length;
        return mapPinMarkup(ap, clients);
    }).join('');
    host.querySelectorAll('.map-marker').forEach(el => {
        const ap = visible.find(a => a.id === el.dataset.id);
        if (!ap) return;
        el.addEventListener('click', () => {
            if (el.dataset.dragged === '1') { delete el.dataset.dragged; return; }
            openMapAPDetail(ap);
        });
        if (isAdmin && mapMode === 'drag') attachMapMarkerDrag(el, ap);
    });
}

function attachMapMarkerDrag(el, ap) {
    el.addEventListener('pointerdown', ev => {
        if (currentUser?.role !== 'admin' || mapMode !== 'drag') return;
        const canvas = $('#apMapCanvas');
        if (!canvas) return;
        ev.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const start = apMapCoords(ap);
        let x = start.x, y = start.y, moved = false;
        mapInteracting = true;
        el.classList.add('dragging');
        try { el.setPointerCapture(ev.pointerId); } catch (e) {}
        const coord = $('#apMapCoords');
        if (coord) { coord.hidden = false; coord.textContent = `Posisi: ${x.toFixed(1)}% , ${y.toFixed(1)}%`; }

        const move = e => {
            const nx = clampPct(((e.clientX - rect.left) / rect.width) * 100);
            const ny = clampPct(((e.clientY - rect.top) / rect.height) * 100);
            if (Math.abs(nx - start.x) > 0.4 || Math.abs(ny - start.y) > 0.4) moved = true;
            x = nx; y = ny;
            el.style.left = `${x}%`;
            el.style.top = `${y}%`;
            if (coord) coord.textContent = `Posisi: ${x.toFixed(1)}% , ${y.toFixed(1)}%`;
        };
        const cleanup = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', finish);
            el.removeEventListener('pointercancel', cancel);
            el.classList.remove('dragging');
            try { el.releasePointerCapture(ev.pointerId); } catch (e) {}
            mapInteracting = false;
        };
        const finish = async () => {
            cleanup();
            if (!moved) return;
            el.dataset.dragged = '1';
            setTimeout(() => { delete el.dataset.dragged; }, 350);
            await saveAPPosition(ap, x, y);
        };
        const cancel = () => { cleanup(); renderAPs(); };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', finish);
        el.addEventListener('pointercancel', cancel);
    });
}

async function saveAPPosition(ap, x, y) {
    try {
        await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'update_ap_position', payload: { id: ap.id, mapX: +x.toFixed(2), mapY: +y.toFixed(2), zone: ap.zone } }) });
        if (stateCache) {
            const live = stateCache.aps.find(a => a.id === ap.id);
            if (live) {
                live.mapX = +x.toFixed(2);
                live.mapY = +y.toFixed(2);
                live.x = +(x / 100).toFixed(4);
                live.y = +(y / 100).toFixed(4);
                if (ap.zone) live.zone = ap.zone;
            }
        }
        const coord = $('#apMapCoords');
        if (coord) coord.textContent = 'Posisi tersimpan.';
        showToast('Posisi AP berhasil disimpan', 'success', `${ap.name} · ${x.toFixed(1)}%, ${y.toFixed(1)}%`);
    } catch (e) {
        showToast('Gagal menyimpan posisi', 'error', e.message);
        renderAPs();
    }
}

function openMapAPDetail(ap) {
    const isAdmin = currentUser?.role === 'admin';
    const clients = (stateCache?.clients || []).filter(c => c.apId === ap.id);
    const onlineClients = clients.filter(c => c.online).length;
    const p = apMapCoords(ap);
    const statusText = ap.status === 'online' ? 'Online' : ap.status === 'maintenance' ? 'Maintenance' : 'Offline';
    openModal(`
        <div class="modal-head">
            <div><h2 id="modalTitle">${escapeHtml(ap.name)}</h2><p>${escapeHtml(ap.ip)} · ${escapeHtml(ap.location || '—')} · ${MAP_ZONE_LABELS[ap.zone] || 'Main Building'}</p></div>
            <button class="icon-btn" onclick="closeModal()" aria-label="Tutup"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 6L6 18M6 6l12 12"></path></svg></button>
        </div>
        <div class="modal-body">
            <div class="map-detail-grid">
                <div><span>Status</span><strong class="map-status ${ap.status}">${statusText}</strong></div>
                <div><span>Client aktif</span><strong>${onlineClients} / ${clients.length}</strong></div>
                <div><span>Koordinat peta</span><strong class="mono">${p.x.toFixed(1)}% , ${p.y.toFixed(1)}%</strong></div>
                <div><span>Brand</span><strong>${escapeHtml(ap.brand || '—')}</strong></div>
                <div><span>MAC</span><strong class="mono">${escapeHtml(ap.mac || '—')}</strong></div>
                <div><span>Uptime</span><strong>${ap.lastSeen ? formatUptime(Date.now() - ap.lastSeen) : '—'}</strong></div>
                <div><span>Switch / Sumber PoE</span><strong>${escapeHtml(ap.switchName || '—')}</strong></div>
                <div><span>No. Port / PoE</span><strong>${escapeHtml(ap.switchPort || '—')}</strong></div>
            </div>
            ${isAdmin ? `<div class="modal-actions-row">
                <button class="btn btn-secondary" id="mapDetailDiscover">Discover</button>
                <button class="btn btn-secondary" id="mapDetailReboot">Reboot</button>
                <button class="btn btn-primary" id="mapDetailEdit">Edit</button>
            </div>` : '<p class="modal-note">Mode lihat (Guru/Pengawas) — penambahan dan pemindahan titik hanya untuk Admin/Teknisi.</p>'}
        </div>
    `);
    $('#mapDetailDiscover')?.addEventListener('click', () => { closeModal(); doDiscover(); });
    $('#mapDetailReboot')?.addEventListener('click', () => { closeModal(); doRebootAP(ap.id); });
    $('#mapDetailEdit')?.addEventListener('click', () => { const id = ap.id; closeModal(); openEditAPModal(id); });
}

function groupAPsByLocation(aps) {
    const groups = {};
    aps.forEach(ap => {
        const loc = ap.location || 'Lainnya';
        (groups[loc] = groups[loc] || []).push(ap);
    });
    return groups;
}

function paintAPGroups(state, isAdmin) {
    const host = $('#apGroups');
    if (!host) return;
    const filtered = state.aps.filter(ap => {
        if (apFilter !== 'all' && ap.status !== apFilter) return false;
        if (apLocationFilter !== 'all' && (ap.location || 'Lainnya') !== apLocationFilter) return false;
        if (apSwitchFilter !== 'all' && (ap.switchName || '') !== apSwitchFilter) return false;
        if (apSearch) {
            const q = apSearch.toLowerCase();
            const hay = `${ap.name} ${ap.ip} ${ap.mac} ${ap.location} ${ap.type} ${ap.brand} ${ap.switchName || ''} ${ap.switchPort || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });
    host.innerHTML = filtered.length
        ? `<div class="ap-grid">${filtered.map(ap => renderAPTile(ap, isAdmin)).join('')}</div>`
        : '<div class="empty-state"><strong>Tidak ada AP</strong><span>Coba ubah filter atau kata kunci.</span></div>';
    if (isAdmin) bindAPTileActions();
}

function renderAPTile(ap, isAdmin) {
    const statusClass = ap.status || 'offline';
    const statusText = statusClass === 'online' ? 'Online' : statusClass === 'maintenance' ? 'Maintenance' : 'Offline';
    const uptime = ap.lastSeen ? formatUptime(Date.now() - ap.lastSeen) : '—';
    const simBadge = ap.simulated ? '<span class="badge badge-neutral">SIM</span>' : '<span class="badge badge-live">LIVE</span>';
    const wifiIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12.5a10 10 0 0 1 14 0"></path><path d="M8.5 15.7a5.5 5.5 0 0 1 7 0"></path><circle cx="12" cy="19" r="1.2" fill="currentColor" stroke="none"></circle></svg>';

    return `
        <article class="ap-tile ${statusClass}" data-id="${ap.id}" data-ip="${ap.ip}">
            <div class="ap-tile-head">
                <span class="ap-ico" aria-hidden="true">${wifiIcon}</span>
                <div class="ap-title">
                    <h4>${escapeHtml(ap.name)}</h4>
                    <p><span class="ap-loc">${escapeHtml(ap.location)}</span> · ${escapeHtml(ap.type || '—')}</p>
                </div>
                <div class="ap-badges">
                    <span class="ap-status ${statusClass}"><i></i>${statusText}</span>
                    ${simBadge}
                </div>
            </div>
            <dl class="ap-meta">
                <div><dt>IP</dt><dd class="mono">${escapeHtml(ap.ip)}</dd></div>
                <div><dt>MAC</dt><dd class="mono">${escapeHtml(ap.mac)}</dd></div>
                <div><dt>Brand</dt><dd>${escapeHtml(ap.brand || '—')}</dd></div>
                <div><dt>Uptime</dt><dd>${uptime}</dd></div>
            </dl>
            <div class="ap-uplink" title="Uplink: ${escapeHtml(ap.switchName || '—')} · ${escapeHtml(ap.switchPort || '—')}"><span>Uplink</span><strong>${escapeHtml(ap.switchName || '—')}</strong><em>${escapeHtml(ap.switchPort || '—')}</em></div>
            <div class="ap-ports mono"><span>SNMP <b>${ap.snmpPort}</b></span><span>SSH <b>${ap.sshPort}</b></span><span>API <b>${ap.apiPort}</b></span></div>
            <div class="ap-actions">
                ${isAdmin ? `
                <button class="btn btn-secondary btn-sm" data-action="edit" title="Edit"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="14" height="14"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg></button>
                <button class="btn btn-secondary btn-sm" data-action="reboot" title="Reboot"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="14" height="14"><path d="M21 12a9 9 0 00-9-9 9.75 9.75 0 00-6.74 2.74L3 8"></path><path d="M3 3v5h5"></path><path d="M3 12a9 9 0 009 9 9.75 9.75 0 006.74-2.74L21 16"></path><path d="M16 16h5v5"></path></svg></button>
                <button class="btn btn-secondary btn-sm" data-action="delete" title="Hapus"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="14" height="14"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"></path></svg></button>
                ` : ''}
            </div>
        </article>
    `;
}

// Bind tile actions after render
function bindAPTileActions() {
    $$('.ap-tile').forEach(tile => {
        tile.addEventListener('click', e => {
            if (e.target.closest('[data-action]')) return;
            tile.classList.toggle('selected');
        });
    });
    $$('.ap-tile [data-action]').forEach(btn => {
        btn.addEventListener('click', e => {
            const tile = e.target.closest('.ap-tile');
            const id = tile.dataset.id;
            const action = btn.dataset.action;
            if (action === 'edit') openEditAPModal(id);
            else if (action === 'reboot') doRebootAP(id);
            else if (action === 'delete') doDeleteAP(id);
        });
    });
}

async function doDiscover() {
    const btn = $('#btnDiscover');
    setLoading(btn, true);
    try {
        const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'discover', payload: {} }) });
        const found = data.found || [];
        showToast('Discover selesai', 'success', data.message);
        if (!found.length) return;
        openModal(`
            <div class="modal-head">
                <div><h2 id="modalTitle">AP Ditemukan</h2><p>${found.length} kandidat ditemukan. Pilih untuk menambahkan.</p></div>
                <button class="icon-btn" onclick="closeModal()" aria-label="Tutup"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 6L6 18M6 6l12 12"></path></svg></button>
            </div>
            <div class="modal-body">
                <div class="table-wrap">
                    <table class="data-table">
                        <thead><tr><th>Nama</th><th>IP</th><th>MAC</th><th>Lokasi</th><th></th></tr></thead>
                        <tbody>
                        ${found.map((f, i) => `<tr>
                            <td class="strong">${escapeHtml(f.name)}</td>
                            <td class="mono">${escapeHtml(f.ip)}</td>
                            <td class="mono">${escapeHtml(f.mac || '—')}</td>
                            <td>${escapeHtml(f.location || '—')}</td>
                            <td><button class="btn btn-primary btn-sm" data-found="${i}">Tambah</button></td>
                        </tr>`).join('')}
                        </tbody>
                    </table>
                </div>
            </div>
            <div class="modal-foot"><button class="btn btn-secondary" onclick="closeModal()">Tutup</button></div>
        `);
        $$('[data-found]').forEach(b => b.addEventListener('click', () => {
            const f = found[Number(b.dataset.found)];
            closeModal();
            openAddAPModal(f);
        }));
    } catch (e) {
        showToast('Discover gagal', 'error', e.message);
    } finally { setLoading(btn, false); }
}

async function doScanAll() {
    const btn = $('#btnScanAll');
    setLoading(btn, true);
    try {
        const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'scan_aps', payload: {} }) });
        showToast('Scan selesai', 'success', data.message);
        renderAPs();
    } catch (e) {
        showToast('Scan gagal', 'error', e.message);
    } finally { setLoading(btn, false); }
}

async function doRebootSelected() {
    const selected = $$('.ap-tile.selected').map(t => t.dataset.id);
    if (!selected.length) { showToast('Pilih AP terlebih dahulu', 'warning'); return; }
    for (const id of selected) await doRebootAP(id);
    renderAPs();
}

async function doRebootAP(id) {
    try {
        const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'reboot_ap', payload: { id } }) });
        showToast('Reboot dikirim', 'success', data.message);
    } catch (e) { showToast('Reboot gagal', 'error', e.message); }
}

async function doDeleteAP(id) {
    if (!confirm('Hapus AP ini?')) return;
    try {
        const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'delete_ap', payload: { id } }) });
        showToast('AP dihapus', 'success', data.message);
        renderAPs();
    } catch (e) { showToast('Hapus gagal', 'error', e.message); }
}

/* AP Modal: Add */
function openAddAPModal(prefill = {}) {
    const zoneVal = prefill.zone || (mapZone !== 'all' ? mapZone : '');
    openModal(`
        <div class="modal-head">
            <div><h2 id="modalTitle">Tambah Access Point</h2><p>${Number.isFinite(Number(prefill.mapX)) ? `Posisi peta: ${Number(prefill.mapX).toFixed(1)}% , ${Number(prefill.mapY).toFixed(1)}% · ${MAP_ZONE_LABELS[prefill.zone] || 'Area otomatis'}` : 'Isi data AP baru. Posisi denah bisa diatur setelah ditambahkan.'}</p></div>
            <button class="icon-btn" onclick="closeModal()" aria-label="Tutup"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 6L6 18M6 6l12 12"></path></svg></button>
        </div>
        <form class="modal-body" id="addAPForm">
            ${Number.isFinite(Number(prefill.mapX)) ? `<input type="hidden" name="mapX" value="${prefill.mapX}"><input type="hidden" name="mapY" value="${prefill.mapY}">` : ''}
            <div class="form-grid">
                <label class="field-block"><span>Nama AP</span><input name="name" required value="${escapeHtml(prefill.name || '')}" placeholder="Contoh: AP Lab TJKT 1"></label>
                <label class="field-block"><span>IP Address</span><input name="ip" type="text" required value="${escapeHtml(prefill.ip || '')}" placeholder="192.168.10.11"></label>
                <label class="field-block"><span>MAC Address</span><input name="mac" value="${escapeHtml(prefill.mac || '')}" placeholder="AA:BB:CC:10:01:01"></label>
                <label class="field-block"><span>Lokasi / Lab</span><input name="location" required value="${escapeHtml(prefill.location || '')}" placeholder="Lab TJKT"></label>
                <label class="field-block"><span>Switch / Sumber PoE</span><input name="switchName" list="apSwitchList" value="${escapeHtml(prefill.switchName || '')}" placeholder="Switch Lab TJKT"><datalist id="apSwitchList">${switchNamesFrom(stateCache?.aps || []).map(sw => `<option value="${escapeHtml(sw)}"></option>`).join('')}</datalist></label>
                <label class="field-block"><span>No. Port / PoE</span><input name="switchPort" value="${escapeHtml(prefill.switchPort || '')}" placeholder="Port 4 (PoE)"></label>
                <label class="field-block"><span>Area / Zona Peta</span><select name="zone">
                    <option value="">Otomatis dari lokasi</option>
                    ${['main','lab','library'].map(z => `<option value="${z}" ${zoneVal === z ? 'selected' : ''}>${MAP_ZONE_LABELS[z]}</option>`).join('')}
                </select></label>
                ${Number.isFinite(Number(prefill.mapX)) ? `<label class="field-block full"><span>Atau pindahkan AP yang sudah ada</span><select name="existingId">
                    <option value="">— Tambah AP baru —</option>
                    ${(stateCache?.aps || []).map(a => `<option value="${a.id}">${escapeHtml(a.name)} · ${escapeHtml(a.ip)}</option>`).join('')}
                </select></label>` : ''}
                <label class="field-block"><span>Tipe</span><select name="type"><option value="Ceiling">Ceiling</option><option value="Wall">Wall</option><option value="Outdoor">Outdoor</option></select></label>
                <label class="field-block"><span>Merk</span><input name="brand" placeholder="MikroTik cAP ac"></label>
                <label class="field-block"><span>Port SNMP</span><input name="snmpPort" type="number" value="161" min="1" max="65535"></label>
                <label class="field-block"><span>Port SSH</span><input name="sshPort" type="number" value="22" min="1" max="65535"></label>
                <label class="field-block"><span>Port API</span><input name="apiPort" type="number" value="443" min="1" max="65535"></label>
                <label class="field-block full"><span>Catatan</span><textarea name="notes" rows="2" placeholder="Opsional"></textarea></label>
            </div>
            <div class="modal-foot">
                <button type="button" class="btn btn-secondary" onclick="closeModal()">Batal</button>
                <button type="submit" class="btn btn-primary" id="btnAddAPSubmit">Tambah AP</button>
            </div>
        </form>
    `);
    $('#addAPForm').addEventListener('submit', async e => {
        e.preventDefault();
        const btn = $('#btnAddAPSubmit');
        setLoading(btn, true);
        const fd = new FormData(e.target);
        const payload = Object.fromEntries(fd);
        const existingId = payload.existingId;
        delete payload.existingId;
        if (!payload.zone) delete payload.zone;
        payload.snmpPort = Number(payload.snmpPort);
        payload.sshPort = Number(payload.sshPort);
        payload.apiPort = Number(payload.apiPort);
        try {
            if (existingId) {
                const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'update_ap_position', payload: { id: existingId, mapX: Number(payload.mapX), mapY: Number(payload.mapY), zone: payload.zone } }) });
                showToast('Posisi AP tersimpan', 'success', data.message);
                closeModal();
                mapMode = 'view';
                stateCache = null;
                renderAPs();
                return;
            }
            const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'add_ap', payload }) });
            showToast('AP ditambahkan', 'success', data.message);
            closeModal();
            mapMode = 'view';
            stateCache = null;
            renderAPs();
        } catch (err) { showToast('Gagal menambah AP', 'error', err.message); }
        finally { setLoading(btn, false); }
    });
}

/* AP Modal: Edit */
async function openEditAPModal(id) {
    const state = await fetchState();
    const ap = state.aps.find(a => a.id === id);
    if (!ap) return;
    const mapPos = apMapCoords(ap);
    const switchOptions = switchNamesFrom(state.aps);

    openModal(`
        <div class="modal-head">
            <div><h2 id="modalTitle">Edit Access Point</h2><p>${escapeHtml(ap.name)} · ${escapeHtml(ap.ip)}</p></div>
            <button class="icon-btn" onclick="closeModal()" aria-label="Tutup"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 6L6 18M6 6l12 12"></path></svg></button>
        </div>
        <form class="modal-body" id="editAPForm">
            <input type="hidden" name="id" value="${ap.id}">
            <div class="form-grid">
                <label class="field-block"><span>Nama AP</span><input name="name" value="${escapeHtml(ap.name)}" required></label>
                <label class="field-block"><span>IP Address</span><input name="ip" type="text" value="${escapeHtml(ap.ip)}" required></label>
                <label class="field-block"><span>MAC Address</span><input name="mac" value="${escapeHtml(ap.mac)}"></label>
                <label class="field-block"><span>Lokasi / Lab</span><input name="location" value="${escapeHtml(ap.location)}" required></label>
                <label class="field-block"><span>Switch / Sumber PoE</span><input name="switchName" list="apSwitchListEdit" value="${escapeHtml(ap.switchName || '')}" placeholder="Switch Lab TJKT"><datalist id="apSwitchListEdit">${switchOptions.map(sw => `<option value="${escapeHtml(sw)}"></option>`).join('')}</datalist></label>
                <label class="field-block"><span>No. Port / PoE</span><input name="switchPort" value="${escapeHtml(ap.switchPort || '')}" placeholder="Port 4 (PoE)"></label>
                <label class="field-block"><span>Area / Zona Peta</span><select name="zone">
                    <option value="">Ikuti lokasi</option>
                    ${['main','lab','library'].map(z => `<option value="${z}" ${ap.zone === z ? 'selected' : ''}>${MAP_ZONE_LABELS[z]}</option>`).join('')}
                </select></label>
                <label class="field-block"><span>Tipe</span><select name="type"><option value="Ceiling" ${ap.type==='Ceiling'?'selected':''}>Ceiling</option><option value="Wall" ${ap.type==='Wall'?'selected':''}>Wall</option><option value="Outdoor" ${ap.type==='Outdoor'?'selected':''}>Outdoor</option></select></label>
                <label class="field-block"><span>Merk</span><input name="brand" value="${escapeHtml(ap.brand || '')}"></label>
                <label class="field-block"><span>Port SNMP</span><input name="snmpPort" type="number" value="${ap.snmpPort}" min="1" max="65535"></label>
                <label class="field-block"><span>Port SSH</span><input name="sshPort" type="number" value="${ap.sshPort}" min="1" max="65535"></label>
                <label class="field-block"><span>Port API</span><input name="apiPort" type="number" value="${ap.apiPort}" min="1" max="65535"></label>
                <label class="field-block full"><span>Catatan</span><textarea name="notes" rows="2">${escapeHtml(ap.notes || '')}</textarea></label>
            </div>
            <p class="map-coord-note">Koordinat peta: ${mapPos.x.toFixed(1)}% , ${mapPos.y.toFixed(1)}% · ubah lewat Maps → Mode Atur Posisi (Drag).</p>
            <div class="modal-foot">
                <button type="button" class="btn btn-secondary" onclick="closeModal()">Batal</button>
                <button type="submit" class="btn btn-primary" id="btnEditAPSubmit">Simpan</button>
            </div>
        </form>
    `);
    $('#editAPForm').addEventListener('submit', async e => {
        e.preventDefault();
        const btn = $('#btnEditAPSubmit');
        setLoading(btn, true);
        const fd = new FormData(e.target);
        const payload = Object.fromEntries(fd);
        if (!payload.zone) delete payload.zone;
        payload.snmpPort = Number(payload.snmpPort);
        payload.sshPort = Number(payload.sshPort);
        payload.apiPort = Number(payload.apiPort);
        try {
            const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'update_ap', payload }) });
            showToast('AP diperbarui', 'success', data.message);
            closeModal();
            stateCache = null;
            renderAPs();
        } catch (err) { showToast('Gagal memperbarui AP', 'error', err.message); }
        finally { setLoading(btn, false); }
    });
}

/* -------------------------------------------------------------------------
   Clients & Bandwidth page
   ---------------------------------------------------------------------- */

let clientSearch = '';
let clientFilter = 'all';

async function renderClients() {
    const state = await fetchState();
    renderClientsContent(state);
}

function renderClientsContent(state) {
    const isAdmin = currentUser.role === 'admin';

    els.view.innerHTML = `
        <div class="section-head">
            <div>
                <h2>Clients & Bandwidth</h2>
                <p>Pantau client terhubung, sinyal, dan kontrol bandwidth</p>
            </div>
            <div class="head-actions">
                ${isAdmin ? '<button class="btn btn-primary" id="btnAddClient"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="16" height="16"><path d="M12 5v14M5 12h14"></path></svg> Tambah Client / User Bandwidth</button>' : ''}
                ${isAdmin ? '<button class="btn btn-secondary" id="btnExportQueue"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="16" height="16"><path d="M12 3v12M7 10l5 5 5-5M4 21h16"></path></svg> Ekspor Queue</button>' : ''}
                ${isAdmin ? '<button class="btn btn-secondary" id="btnRefreshClients"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="16" height="16"><path d="M23 4v6h-6"></path><path d="M1 20v-6h6"></path><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"></path></svg> Refresh</button>' : ''}
            </div>
        </div>

        <div class="toolbar">
            <div class="search-box" style="max-width:400px;">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="11" cy="11" r="7"></circle><path d="M21 21l-4.3-4.3"></path></svg>
                <input type="search" id="clientSearch" placeholder="Cari hostname, IP, MAC, AP..." value="${escapeHtml(clientSearch)}">
            </div>
            <div class="filter-row">
                <button class="filter-chip ${clientFilter==='all'?'active':''}" data-filter="all">Semua</button>
                <button class="filter-chip ${clientFilter==='online'?'active':''}" data-filter="online">Online</button>
                <button class="filter-chip ${clientFilter==='offline'?'active':''}" data-filter="offline">Offline</button>
                <button class="filter-chip ${clientFilter==='blocked'?'active':''}" data-filter="blocked">Diblokir</button>
                <button class="filter-chip ${clientFilter==='hotspot'?'active':''}" data-filter="hotspot">Hotspot</button>
            </div>
        </div>

        <div class="table-wrap">
            <table class="data-table" id="clientsTable">
                <thead>
                    <tr>
                        <th>Hostname</th>
                        <th>IP</th>
                        <th>MAC</th>
                        <th>AP</th>
                        <th>Sinyal</th>
                        <th>RX (MB)</th>
                        <th>TX (MB)</th>
                        <th>Max Up</th>
                        <th>Max Down</th>
                        <th>Jurusan</th>
                        <th>Sumber</th>
                        <th>Keterangan</th>
                        <th>Status</th>
                        ${isAdmin ? '<th>Aksi</th>' : ''}
                    </tr>
                </thead>
                <tbody id="clientsBody"></tbody>
            </table>
        </div>
    `;

    $('#clientSearch')?.addEventListener('input', debounce(e => { clientSearch = e.target.value; renderClientsTable(state); }, 150));
    $$('.toolbar .filter-chip').forEach(btn => btn.addEventListener('click', () => {
        clientFilter = btn.dataset.filter;
        $$('.toolbar .filter-chip').forEach(b => b.classList.toggle('active', b === btn));
        renderClientsTable(state);
    }));
    $('#btnRefreshClients')?.addEventListener('click', renderClients);
    $('#btnAddClient')?.addEventListener('click', () => openClientModal(null));
    $('#btnExportQueue')?.addEventListener('click', exportQueueRsc);

    renderClientsTable(state);
}

function renderClientsTable(state) {
    const isAdmin = currentUser.role === 'admin';
    const tbody = $('#clientsBody');
    const filtered = state.clients.filter(c => {
        if (clientFilter === 'online' && !c.online) return false;
        if (clientFilter === 'offline' && c.online) return false;
        if (clientFilter === 'blocked' && !c.blocked) return false;
        if (clientFilter === 'hotspot' && c.source !== 'hotspot') return false;
        if (clientSearch) {
            const q = clientSearch.toLowerCase();
            const ap = state.aps.find(a => a.id === c.apId);
            const hay = `${c.hostname} ${c.ip} ${c.mac} ${ap?.name || ''} ${ap?.ip || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    tbody.innerHTML = filtered.map(c => {
        const ap = state.aps.find(a => a.id === c.apId);
        const bars = rssiToBars(c.rssi);
        const signalHtml = `<span class="${signalClass(c.rssi)}"><i></i><i></i><i></i><i></i></span> ${c.rssi} dBm`;
        const statusBadge = c.blocked ? '<span class="badge badge-danger">Diblokir</span>' : (c.online ? '<span class="badge badge-success">Online</span>' : '<span class="badge badge-warning">Offline</span>');
        return `
            <tr class="${c.blocked ? 'row-dim' : ''} ${!c.online ? 'row-dim' : ''}" data-id="${c.id}">
                <td class="strong">${escapeHtml(c.hostname)}</td>
                <td class="mono">${escapeHtml(c.ip)}</td>
                <td class="mono">${escapeHtml(c.mac)}</td>
                <td>${escapeHtml(ap?.name || c.apId || '—')}</td>
                <td>${signalHtml}</td>
                <td class="mono">${(c.rx || 0).toFixed(1)}</td>
                <td class="mono">${(c.tx || 0).toFixed(1)}</td>
                <td class="mono">${c.upMbps ? c.upMbps + ' Mbps' : '∞'}</td>
                <td class="mono">${c.downMbps ? c.downMbps + ' Mbps' : '∞'}</td>
                <td>${c.profileId ? escapeHtml(state.hotspotProfiles?.find(p=>p.id===c.profileId)?.name || c.profileId) : '—'}</td>
                <td>${c.source === 'hotspot' ? '<span class="badge">Hotspot</span>' : '<span class="badge">Manual</span>'}</td>
                <td>${escapeHtml(c.note || '—')}</td>
                <td>${statusBadge}</td>
                ${isAdmin ? `
                <td>
                    <div class="actions-cell">
                        ${c.online && !c.blocked ? `<button class="btn btn-secondary btn-sm" data-action="kick" title="Kick"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="12" height="12"><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h9"></path></svg></button>` : ''}
                        ${!c.blocked ? `<button class="btn btn-secondary btn-sm" data-action="block" title="Blokir"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="12" height="12"><circle cx="12" cy="12" r="10"></circle><path d="M4.9 4.9l14.2 14.2"></path></svg></button>` : `<button class="btn btn-success btn-sm" data-action="unblock" title="Buka Blokir"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="12" height="12"><path d="M9 12l2 2 4-4M21 12c0 4.97-4.03 9-9 9s-9-4.03-9-9 4.03-9 9-9 9 4.03 9 9z"></path></svg></button>`}
                        <button class="btn btn-secondary btn-sm" data-action="edit" title="Edit bandwidth"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="12" height="12"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"></path></svg></button>
                    </div>
                </td>` : ''}
            </tr>
        `;
    }).join('');

    if (isAdmin) {
        $$('#clientsBody [data-action]').forEach(btn => {
            btn.addEventListener('click', e => {
                const row = e.target.closest('tr');
                const id = row.dataset.id;
                const action = btn.dataset.action;
                if (action === 'kick') doKickClient(id);
                else if (action === 'block') doBlockClient(id);
                else if (action === 'unblock') doUnblockClient(id);
                else if (action === 'edit') openClientModal(id);
            });
        });
    }

    if (typeof updateNavHotspotCount === 'function') updateNavHotspotCount(state);
}

async function doKickClient(id) {
    if (!confirm('Putuskan koneksi client ini?')) return;
    try {
        const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'kick_client', payload: { id } }) });
        showToast('Client diputus', 'success', data.message);
        renderClients();
    } catch (e) { showToast('Gagal', 'error', e.message); }
}

async function doBlockClient(id) {
    if (!confirm('Blokir client ini (MAC akan diblokir)?')) return;
    try {
        const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'block_client', payload: { id } }) });
        showToast('Client diblokir', 'success', data.message);
        renderClients();
    } catch (e) { showToast('Gagal', 'error', e.message); }
}

async function doUnblockClient(id) {
    try {
        const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'unblock_client', payload: { id } }) });
        showToast('Client dibuka', 'success', data.message);
        renderClients();
    } catch (e) { showToast('Gagal', 'error', e.message); }
}

function openClientModal(id) {
    const client = id ? stateCache.clients.find(c => c.id === id) : null;
    const isEdit = !!client;
    const aps = stateCache.aps || [];
    const c = client || {};
    openModal(`
        <div class="modal-head"><h2 id="modalTitle">${isEdit ? 'Edit Client / Bandwidth' : 'Tambah Client / User Bandwidth'}</h2><p>${isEdit ? escapeHtml(c.hostname) + ' · ' + escapeHtml(c.ip) : 'Isi data client baru'}</p><button class="icon-btn" onclick="closeModal()" aria-label="Tutup"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 6L6 18M6 6l12 12"></path></svg></button></div>
        ${c.source==='hotspot' ? '<div class="alert-info" style="padding:10px 12px;border-radius:8px;background:rgba(var(--accent-rgb,19,110,255),.08);margin:0 20px">Client dari Hotspot (<b>' + escapeHtml(stateCache.hotspotProfiles?.find(p=>p.id===c.profileId)?.name||'') + '</b>). Perubahan Mbps di sini adalah <b>override</b> — tidak ikut di-sync saat jurusan diubah.</div>' : ''}
        <form class="modal-body" id="clientForm">
            <label class="field-block"><span>Nama Client / User *</span><input name="hostname" value="${escapeHtml(c.hostname || '')}" required maxlength="60" placeholder="mis. PC-TJKT-03"></label>
            <label class="field-block"><span>IP Address *</span><input name="ip" value="${escapeHtml(c.ip || '')}" required pattern="^(\\d{1,3}\\.){3}\\d{1,3}$" placeholder="192.168.20.13"></label>
            <label class="field-block"><span>MAC Address</span><input name="mac" value="${escapeHtml(c.mac || '')}" maxlength="17" placeholder="AA:BB:CC:DD:EE:FF"></label>
            <label class="field-block"><span>AP / Access Point</span><select name="apId"><option value="">— Pilih AP —</option>${aps.map(a => `<option value="${a.id}" ${c.apId === a.id ? 'selected' : ''}>${escapeHtml(a.name + ' (' + a.location + ')')}</option>`).join('')}</select></label>
            <div class="grid-2">
                <label class="field-block"><span>Max Upload (Mbps, 0=∞)</span><input name="upMbps" type="number" value="${c.upMbps ?? 0}" min="0" max="1000" step="1" placeholder="5"></label>
                <label class="field-block"><span>Max Download (Mbps, 0=∞)</span><input name="downMbps" type="number" value="${c.downMbps ?? 0}" min="0" max="1000" step="1" placeholder="10"></label>
            </div>
            <label class="field-block"><span>Status</span><select name="status"><option value="aktif" ${!c.blocked ? 'selected' : ''}>Aktif</option><option value="nonaktif" ${c.blocked ? 'selected' : ''}>Nonaktif</option></select></label>
            <label class="field-block"><span>Keterangan</span><input name="note" value="${escapeHtml(c.note || '')}" maxlength="120" placeholder="opsional"></label>
            ${isEdit ? '<button type="button" class="btn btn-danger" id="btnDelClient" style="margin-bottom:12px">Hapus Client</button>' : ''}
            <div class="modal-foot"><button type="button" class="btn btn-secondary" onclick="closeModal()">Batal</button><button type="submit" class="btn btn-primary">${isEdit ? 'Simpan Perubahan' : 'Tambah'}</button></div>
        </form>
    `);
    $('#btnDelClient')?.addEventListener('click', async () => {
        if (!confirm('Hapus client ini permanen?')) return;
        try {
            const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'delete_client', payload: { id: client.id } }) });
            showToast('Client dihapus', 'success', data.message);
            closeModal(); renderClients();
        } catch (e) { showToast('Gagal', 'error', e.message); }
    });
    $('#clientForm').addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const payload = {
            hostname: fd.get('hostname'), ip: fd.get('ip'), mac: fd.get('mac'),
            apId: fd.get('apId'), upMbps: Number(fd.get('upMbps')), downMbps: Number(fd.get('downMbps')),
            status: fd.get('status'), note: fd.get('note')
        };
        if (isEdit) payload.id = client.id;
        try {
            const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: isEdit ? 'update_client' : 'add_client', payload }) });
            showToast(isEdit ? 'Bandwidth diperbarui' : 'Client ditambahkan', 'success', data.message);
            closeModal(); renderClients();
        } catch (err) { showToast('Gagal', 'error', err.message); }
    });
}

function exportQueueRsc() {
    const lines = stateCache.clients.filter(c => !c.blocked).map(c => {
        const up = c.upMbps > 0 ? c.upMbps + 'M' : '0';
        const down = c.downMbps > 0 ? c.downMbps + 'M' : '0';
        const name = c.hostname.replace(/[^\w.-]/g, '_');
        return '/queue simple add name="' + name + '" target=' + c.ip + ' max-limit=' + up + '/' + down + ' comment="' + (c.note || '') + '"';
    });
    if (!lines.length) { showToast('Tidak ada client', 'error'); return; }
    const rsc = '/log info "Exported from SMK NOC Dashboard"\n' + lines.join('\n') + '\n';
    const blob = new Blob([rsc], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'simple-queue.rsc';
    a.click();
    URL.revokeObjectURL(a.href);
    showToast('Queue diekspor', 'success', lines.length + ' client');
}


/* -------------------------------------------------------------------------
   Hotspot & Kelas page (Jurusan CRUD + User WiFi + Captive Portal)
   ---------------------------------------------------------------------- */

let hotspotTab = 'profiles';

async function renderHotspot() {
    const state = await fetchState();
    stateCache = state;
    renderHotspotContent(state);
}

function renderHotspotContent(state) {
    const isAdmin = currentUser.role === 'admin';
    const profiles = state.hotspotProfiles || [];
    const users = state.hotspotUsers || [];
    const activeProfiles = profiles.filter(p => p.active).length;
    const onlineUsers = users.filter(u => u.sessionId).length;
    const sharedTotal = profiles.reduce((sum, p) => sum + (Number(p.sharedUsers) || 0), 0);
    const hotspotClients = (state.clients || []).filter(c => c.source === 'hotspot' && c.online).length;
    const tabs = [
        ['profiles', 'Jurusan / Class', profiles.length],
        ['users', 'Akun WiFi', users.filter(u => u.profileId && profiles.find(p=>p.id===u.profileId)).length],
        ['portal', 'Captive Portal', '']
    ];
    els.view.innerHTML = `
        <div class="section-head">
            <div>
                <h2>Hotspot & Kelas</h2>
                <p>Manajemen jurusan, akun login WiFi, dan captive portal</p>
            </div>
        </div>
        <div class="inv-kpi">
            <div class="stat-card"><div class="stat-top"><span>Jurusan / Class</span></div><strong class="stat-value">${profiles.length}</strong><span class="stat-foot">${activeProfiles} aktif · ${profiles.length - activeProfiles} nonaktif</span></div>
            <div class="stat-card stat-sky"><div class="stat-top"><span>Akun WiFi</span></div><strong class="stat-value">${users.length}</strong><span class="stat-foot">${onlineUsers} sedang login</span></div>
            <div class="stat-card stat-warning"><div class="stat-top"><span>Kuota Perangkat</span></div><strong class="stat-value">${sharedTotal}</strong><span class="stat-foot">total shared users</span></div>
            <div class="stat-card stat-success"><div class="stat-top"><span>Hotspot Online</span></div><strong class="stat-value">${hotspotClients}</strong><span class="stat-foot">client tercatat aktif</span></div>
        </div>
        <div class="lab-tabs" role="tablist">
            ${tabs.map(t => `<button class="lab-tab ${hotspotTab===t[0]?'active':''}" data-tab="${t[0]}" role="tab" aria-selected="${hotspotTab===t[0]}">${t[1]} ${t[2]!==''?`<span class="lab-tab-count">${t[2]}</span>`:''}</button>`).join('')}
        </div>
        <div id="hotspotBody"></div>
    `;
    $$('.lab-tabs [data-tab]').forEach(btn => btn.addEventListener('click', () => {
        hotspotTab = btn.dataset.tab;
        renderHotspotContent(state);
    }));
    const body = $('#hotspotBody');

    if (hotspotTab === 'profiles') renderProfilesTab(state, body, isAdmin);
    else if (hotspotTab === 'users') renderUsersTab(state, body, isAdmin);
    else renderPortalTab(state, body);
}

/* ---------- Tab 1: Jurusan / Class ---------- */
function renderProfilesTab(state, body, isAdmin) {
    const profiles = state.hotspotProfiles || [];
    const userCount = p => (state.hotspotUsers || []).filter(u => u.profileId === p.id).length;
    body.innerHTML = `
        <section class="surface">
            <div class="section-head">
                <div><h2>Jurusan / Class Hotspot</h2><p>Kecepatan bandwidth default per jurusan — otomatis sync ke client hotspot</p></div>
                ${isAdmin ? '<button class="btn btn-primary" id="btnAddProfile"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="16" height="16"><path d="M12 5v14M5 12h14"></path></svg> Tambah Jurusan</button>' : ''}
            </div>
            <div class="table-wrap">
                <table class="data-table">
                    <thead><tr><th>Jurusan</th><th>Prefix</th><th>Max Up</th><th>Max Down</th><th>Shared Users</th><th>Akun</th><th>Status</th>${isAdmin?'<th>Aksi</th>':''}</tr></thead>
                    <tbody>
                        ${profiles.map(p => `
                        <tr>
                            <td>${escapeHtml(p.name)}<div class="sub">${escapeHtml(p.note||'')}</div></td>
                            <td class="mono">${escapeHtml(p.prefix||'—')}</td>
                            <td class="mono">${p.upMbps} Mbps</td>
                            <td class="mono">${p.downMbps} Mbps</td>
                            <td class="mono">${p.sharedUsers}</td>
                            <td>${userCount(p)}</td>
                            <td>${p.active?'<span class="badge badge-success">Aktif</span>':'<span class="badge badge-danger">Nonaktif</span>'}</td>
                            ${isAdmin?`<td><div class="actions-cell">
                                <button class="btn btn-secondary btn-sm" data-prof-edit="${p.id}" title="Edit"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="14" height="14"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"></path></svg></button>
                                <button class="btn btn-secondary btn-sm" data-prof-gen="${p.id}" title="Generate User"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="14" height="14"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"></path><path d="M14 2v6h6"></path></svg></button>
                                <button class="btn btn-secondary btn-sm" data-prof-del="${p.id}" title="Hapus"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="14" height="14"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"></path></svg></button>
                            </div></td>`:''}
                        </tr>`).join('') || '<tr><td colspan="9" class="empty">Belum ada jurusan.</td></tr>'}
                    </tbody>
                </table>
            </div>
        </section>
    `;
    if (isAdmin) {
        $('#btnAddProfile')?.addEventListener('click', () => openProfileModal(null));
        $$('[data-prof-edit]').forEach(b => b.addEventListener('click', () => { const p = state.hotspotProfiles.find(x=>x.id===b.dataset.profEdit); openProfileModal(p); }));
        $$('[data-prof-gen]').forEach(b => b.addEventListener('click', () => openGenerateModal(state.hotspotProfiles.find(x=>x.id===b.dataset.profGen))));
        $$('[data-prof-del]').forEach(b => b.addEventListener('click', async () => {
            const p = state.hotspotProfiles.find(x=>x.id===b.dataset.profDel);
            try {
                const data = await apiFetch('/api/action', {method:'POST', body:JSON.stringify({action:'delete_profile', payload:{id:p.id}})});
                showToast('Jurusan dihapus','success',data.message); renderHotspot();
            } catch(e){showToast('Gagal','error',e.message);}
        }));
    }
    updateNavHotspotCount(state);
}

function openProfileModal(p) {
    const isEdit = !!p;
    openModal(`
        <div class="modal-head"><h2 id="modalTitle">${isEdit?'Edit Jurusan':'Tambah Jurusan'}</h2><p>${isEdit?escapeHtml(p.name):'Buat class/jurusan hotspot'}</p><button class="icon-btn" onclick="closeModal()" aria-label="Tutup"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 6L6 18M6 6l12 12"></path></svg></button></div>
        <form class="modal-body" id="profileForm">
            <label class="field-block"><span>Nama Jurusan / Class *</span><input name="name" value="${escapeHtml(p?.name||'')}" required maxlength="60" placeholder="mis. XII TKJ 1"></label>
            <label class="field-block"><span>Kode / Prefix</span><input name="prefix" value="${escapeHtml(p?.prefix||'')}" maxlength="10" placeholder="TKJ"></label>
            <div class="grid-2">
                <label class="field-block"><span>Max Upload (Mbps)</span><input name="upMbps" type="number" value="${p?.upMbps??5}" min="0" max="1000" step="1"></label>
                <label class="field-block"><span>Max Download (Mbps)</span><input name="downMbps" type="number" value="${p?.downMbps??10}" min="0" max="1000" step="1"></label>
            </div>
            <label class="field-block"><span>Kuota Perangkat (Shared Users)</span><input name="sharedUsers" type="number" value="${p?.sharedUsers??30}" min="1" max="999" step="1"></label>
            <label class="field-block"><span>Status</span><select name="active"><option value="true" ${p?.active!==false?'selected':''}>Aktif</option><option value="false" ${p?.active===false?'selected':''}>Nonaktif</option></select></label>
            <label class="field-block"><span>Keterangan</span><input name="note" value="${escapeHtml(p?.note||'')}" maxlength="120" placeholder="opsional"></label>
            <div class="modal-foot"><button type="button" class="btn btn-secondary" onclick="closeModal()">Batal</button><button type="submit" class="btn btn-primary">${isEdit?'Simpan':'Tambah'}</button></div>
        </form>
    `);
    $('#profileForm').addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const payload = { name:fd.get('name'), prefix:fd.get('prefix'), upMbps:Number(fd.get('upMbps')), downMbps:Number(fd.get('downMbps')), sharedUsers:Number(fd.get('sharedUsers')), active:fd.get('active')==='true', note:fd.get('note') };
        if (isEdit) payload.id = p.id;
        try {
            const data = await apiFetch('/api/action', {method:'POST', body:JSON.stringify({action:isEdit?'update_profile':'add_profile', payload})});
            showToast(isEdit?'Jurusan diperbarui':'Jurusan ditambahkan','success',data.message); closeModal(); renderHotspot();
        } catch(err){showToast('Gagal','error',err.message);}
    });
}

function openGenerateModal(prof) {
    openModal(`
        <div class="modal-head"><h2 id="modalTitle">Generate Akun WiFi</h2><p>${escapeHtml(prof.name)}</p><button class="icon-btn" onclick="closeModal()" aria-label="Tutup"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 6L6 18M6 6l12 12"></path></svg></button></div>
        <form class="modal-body" id="genForm">
            <div class="grid-2">
                <label class="field-block"><span>Jumlah User</span><input name="count" type="number" value="30" min="1" max="200"></label>
                <label class="field-block"><span>Nomor Awal</span><input name="startNum" type="number" value="1" min="1"></label>
            </div>
            <label class="field-block"><span>Prefix Username</span><input name="prefix" value="${escapeHtml(prof.prefix||prof.name).toLowerCase()}" maxlength="10"></label>
            <label class="field-block"><span>Password Default</span><input name="password" value="12345" maxlength="30"></label>
            <p class="hint">Akan membuat user ${escapeHtml((prof.prefix||prof.name).toLowerCase())}001, ${escapeHtml((prof.prefix||prof.name).toLowerCase())}002, ... dengan bandwidth ${prof.upMbps}/${prof.downMbps} Mbps.</p>
            <div class="modal-foot"><button type="button" class="btn btn-secondary" onclick="closeModal()">Batal</button><button type="submit" class="btn btn-primary">Generate</button></div>
        </form>
    `);
    $('#genForm').addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
            const data = await apiFetch('/api/action', {method:'POST', body:JSON.stringify({action:'generate_hotspot_users', payload:{profileId:prof.id, count:Number(fd.get('count')), startNum:Number(fd.get('startNum')), prefix:fd.get('prefix'), password:fd.get('password')}})});
            showToast('User dibuat','success',data.message); closeModal(); renderHotspot();
        } catch(err){showToast('Gagal','error',err.message);}
    });
}

/* ---------- Tab 2: Akun WiFi ---------- */
function renderUsersTab(state, body, isAdmin) {
    const profiles = state.hotspotProfiles || [];
    const users = state.hotspotUsers || [];
    const pname = id => profiles.find(p=>p.id===id)?.name || '—';
    const prof = id => profiles.find(p=>p.id===id);
    body.innerHTML = `
        <section class="surface">
            <div class="section-head">
                <div><h2>Akun Login WiFi</h2><p>User/login captive portal per jurusan</p></div>
                ${isAdmin ? '<button class="btn btn-primary" id="btnAddUser"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="16" height="16"><path d="M12 5v14M5 12h14"></path></svg> Tambah User</button>' : ''}
            </div>
            <div class="table-wrap">
                <table class="data-table">
                    <thead><tr><th>Username</th><th>Nama Lengkap</th><th>NIS</th><th>Jurusan</th><th>Bandwidth</th><th>Status Login</th><th>Aktif</th>${isAdmin?'<th>Aksi</th>':''}</tr></thead>
                    <tbody>
                        ${users.map(u=>{ const pr=prof(u.profileId); return `
                        <tr>
                            <td class="mono">${escapeHtml(u.username)}</td>
                            <td>${escapeHtml(u.fullName||'—')}</td>
                            <td class="mono">${escapeHtml(u.nis||'—')}</td>
                            <td>${escapeHtml(pname(u.profileId))}</td>
                            <td class="mono">${pr?`${pr.upMbps}/${pr.downMbps} Mbps`:'—'}</td>
                            <td>${u.sessionId?'<span class="badge badge-success">Online</span>':'<span class="badge">Offline</span>'}</td>
                            <td>${u.active?'Aktif':'<span class="badge badge-danger">Nonaktif</span>'}</td>
                            ${isAdmin?`<td><div class="actions-cell">
                                <button class="btn btn-secondary btn-sm" data-user-edit="${u.id}" title="Edit"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="14" height="14"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"></path></svg></button>
                                ${u.sessionId?`<button class="btn btn-secondary btn-sm" data-user-logout="${u.id}" title="Logout"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="14" height="14"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"></path><path d="M16 17l5-5-5-5"></path><path d="M21 12H9"></path></svg></button>`:''}
                                <button class="btn btn-secondary btn-sm" data-user-del="${u.id}" title="Hapus"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="14" height="14"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"></path></svg></button>
                            </div></td>`:''}
                        </tr>`;}).join('') || '<tr><td colspan="9" class="empty">Belum ada user.</td></tr>'}
                    </tbody>
                </table>
            </div>
        </section>
    `;
    if (isAdmin) {
        $('#btnAddUser')?.addEventListener('click', () => openUserModal(null));
        $$('[data-user-edit]').forEach(b => b.addEventListener('click', () => { const u=state.hotspotUsers.find(x=>x.id===b.dataset.userEdit); openUserModal(u); }));
        $$('[data-user-logout]').forEach(b => b.addEventListener('click', async () => {
            try { const data=await apiFetch('/api/action',{method:'POST',body:JSON.stringify({action:'hotspot_logout',payload:{userId:b.dataset.userLogout}})}); showToast('Logout','success',data.message); renderHotspot(); }
            catch(e){showToast('Gagal','error',e.message);}
        }));
        $$('[data-user-del]').forEach(b => b.addEventListener('click', async () => {
            if(!confirm('Hapus user ini?')) return;
            try { const data=await apiFetch('/api/action',{method:'POST',body:JSON.stringify({action:'delete_hotspot_user',payload:{id:b.dataset.userDel}})}); showToast('User dihapus','success',data.message); renderHotspot(); }
            catch(e){showToast('Gagal','error',e.message);}
        }));
    }
}

function openUserModal(u) {
    const isEdit = !!u;
    const profiles = (stateCache.hotspotProfiles||[]);
    openModal(`
        <div class="modal-head"><h2 id="modalTitle">${isEdit?'Edit User WiFi':'Tambah User WiFi'}</h2><button class="icon-btn" onclick="closeModal()" aria-label="Tutup"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 6L6 18M6 6l12 12"></path></svg></button></div>
        <form class="modal-body" id="userForm">
            <div class="grid-2">
                <label class="field-block"><span>Username *</span><input name="username" value="${escapeHtml(u?.username||'')}" required maxlength="30"></label>
                <label class="field-block"><span>Password *</span><input name="password" value="${isEdit?'':'12345'}" ${isEdit?'placeholder="Isi untuk ganti"':''} maxlength="30"></label>
            </div>
            <div class="grid-2">
                <label class="field-block"><span>Nama Lengkap</span><input name="fullName" value="${escapeHtml(u?.fullName||'')}" maxlength="60"></label>
                <label class="field-block"><span>NIS</span><input name="nis" value="${escapeHtml(u?.nis||'')}" maxlength="20"></label>
            </div>
            <label class="field-block"><span>Jurusan *</span><select name="profileId">${profiles.map(p=>`<option value="${p.id}" ${u?.profileId===p.id?'selected':''}>${escapeHtml(p.name)} (${p.upMbps}/${p.downMbps} Mbps)</option>`).join('')}</select></label>
            <label class="field-block"><span>Status</span><select name="active"><option value="true" ${u?.active!==false?'selected':''}>Aktif</option><option value="false" ${u?.active===false?'selected':''}>Nonaktif</option></select></label>
            <div class="modal-foot"><button type="button" class="btn btn-secondary" onclick="closeModal()">Batal</button><button type="submit" class="btn btn-primary">${isEdit?'Simpan':'Tambah'}</button></div>
        </form>
    `);
    $('#userForm').addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const payload = { username:fd.get('username'), password:fd.get('password'), fullName:fd.get('fullName'), nis:fd.get('nis'), profileId:fd.get('profileId'), active:fd.get('active')==='true' };
        if (isEdit) payload.id = u.id;
        try {
            const data = await apiFetch('/api/action', {method:'POST', body:JSON.stringify({action:isEdit?'update_hotspot_user':'add_hotspot_user', payload})});
            showToast(isEdit?'User diperbarui':'User ditambahkan','success',data.message); closeModal(); renderHotspot();
        } catch(err){showToast('Gagal','error',err.message);}
    });
}

/* ---------- Tab 3: Captive Portal (simulasi login) ---------- */
function renderPortalTab(state, body) {
    const profiles = (state.hotspotProfiles||[]).filter(p=>p.active);
    body.innerHTML = `
        <section class="surface" style="max-width:420px;margin:0 auto">
            <div class="portal-hero" style="text-align:center;margin-bottom:16px">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="48" height="48" style="margin:0 auto"><path d="M5 12.55a11 11 0 0 1 14 0"></path><path d="M1.42 9a16 16 0 0 1 21.16 0"></path><path d="M8.53 16.11a6 6 0 0 1 6.95 0"></path><line x1="12" y1="20" x2="12.01" y2="20"></line></svg>
                <h2>SMK-SISWA Hotspot</h2>
                <p class="hint">Simulasi captive portal. Pilih jurusan, login, sistem mencatat ke Clients & Bandwidth.</p>
            </div>
            <form class="modal-body" id="portalForm">
                <label class="field-block"><span>Jurusan / Class</span><select name="profileId"><option value="">— Pilih Jurusan —</option>${profiles.map(p=>`<option value="${p.id}">${escapeHtml(p.name)} · ${p.upMbps}/${p.downMbps} Mbps</option>`).join('')}</select></label>
                <label class="field-block"><span>Username</span><input name="username" required placeholder="mis. tkj001"></label>
                <label class="field-block"><span>Password</span><input name="password" type="password" required placeholder="••••••"></label>
                <p class="hint">Daftar akun tersedia di tab "Akun WiFi". Atau coba: <b>siswa001</b> (TJKT), <b>siswa002</b> (RPL), <b>guru01</b> (Guru/Staf) — password <b>12345</b>.</p>
                <div class="modal-foot"><button type="submit" class="btn btn-primary" style="width:100%">Login WiFi</button></div>
            </form>
        </section>
    `;
    $('#portalForm').addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const profileId = fd.get('profileId');
        if (!profileId) { showToast('Pilih jurusan','error'); return; }
        try {
            const data = await apiFetch('/api/action', {method:'POST', body:JSON.stringify({action:'hotspot_login', payload:{ username:fd.get('username'), password:fd.get('password') }})});
            showToast('Login berhasil','success',data.message);
            closeModal();
            renderPortalTab(stateCache); // re-render
            if (data.client) {
                // jump to Clients page to show the new entry
                setTimeout(()=> navigate('clients'), 1200);
            }
        } catch(err){ showToast('Login gagal','error',err.message); }
    });
}

function updateNavHotspotCount(state) {
    const online = (state.clients||[]).filter(c=>c.source==='hotspot'&&c.online).length;
    const el = $('#navHotspotCount');
    if (el) { el.textContent = online; el.hidden = online===0; }
}

/* -------------------------------------------------------------------------
   Exam & Schedule page
   ---------------------------------------------------------------------- */

async function renderExam() {
    const state = await fetchState();
    renderExamContent(state);
}

function renderExamContent(state) {
    const isAdmin = currentUser.role === 'admin';
    const labs = [...new Set(state.aps.map(a => a.location).filter(Boolean))].sort();

    els.view.innerHTML = `
        <div class="section-head">
            <div>
                <h2>Exam & Schedule</h2>
                <p>Kontrol Exam Mode per lab/AP dan jadwal SSID CBT</p>
            </div>
        </div>

        <section class="surface">
            <div class="exam-hero">
                <div>
                    <h2>${state.exam.active ? 'Exam Mode Aktif' : 'Exam Mode Nonaktif'}</h2>
                    <p>${state.exam.active ? `Lab: ${state.exam.labs.join(', ') || 'Semua'} · Dimulai ${formatDate(state.exam.startedAt)} oleh ${escapeHtml(state.exam.startedBy || '—')}` : 'Aktifkan untuk membatasi akses jaringan hanya ke server CBT selama ujian.'}</p>
                </div>
                <div class="exam-state">
                    <div class="dot ${state.exam.active ? 'dot-online' : 'dot-offline'}"></div>
                    <div><strong>${state.exam.active ? 'AKTIF' : 'NONAKTIF'}</strong><span>${state.exam.active ? 'Ujian berlangsung' : 'Jaringan normal'}</span></div>
                    ${isAdmin ? `<button class="btn ${state.exam.active ? 'btn-secondary' : 'btn-primary'}" id="btnToggleExam">${state.exam.active ? 'Matikan Exam Mode' : 'Aktifkan Exam Mode'}</button>` : ''}
                </div>
            </div>

            ${isAdmin && labs.length ? `
            <div class="panel-pad">
                <h3 style="font-size:0.8rem; margin-bottom:8px;">Pilih Lab/AP untuk Exam Mode</h3>
                <div class="exam-grid" id="examLabsGrid">
                    ${labs.map(lab => {
                        const apsInLab = state.aps.filter(a => a.location === lab);
                        const selected = state.exam.labs.includes(lab);
                        return `
                            <label class="exam-lab ${selected ? 'selected' : ''}" data-lab="${escapeHtml(lab)}">
                                <input type="checkbox" ${selected ? 'checked' : ''} ${!state.exam.active ? '' : 'disabled'}>
                                <div>
                                    <label>${escapeHtml(lab)}</label>
                                    <small>${apsInLab.length} AP · ${apsInLab.filter(a => a.status === 'online').length} online</small>
                                </div>
                            </label>
                        `;
                    }).join('')}
                </div>
            </div>` : ''}
        </section>

        ${isAdmin ? renderExamSchedule(state) : ''}
    `;

    if (isAdmin) {
        $('#btnToggleExam')?.addEventListener('click', toggleExamMode);
        $$('#examLabsGrid .exam-lab').forEach(el => {
            const cb = el.querySelector('input');
            cb.addEventListener('change', () => el.classList.toggle('selected', cb.checked));
            el.addEventListener('click', e => {
                if (e.target.type === 'checkbox') return;
                cb.checked = !cb.checked;
                cb.dispatchEvent(new Event('change'));
            });
        });
        $('#btnSaveExamSettings')?.addEventListener('click', saveExamSettings);
    }
}

function renderExamSchedule(state) {
    return `
        <section class="surface" style="margin-top:12px;">
            <div class="panel-head"><h3>Konfigurasi SSID & Server CBT</h3></div>
            <div class="panel-pad">
                <div class="form-grid">
                    <label class="field-block"><span>SSID Siswa</span><input id="ssidStudent" value="${escapeHtml(state.settings.ssidStudent)}" ${currentUser.role !== 'admin' ? 'disabled' : ''}></label>
                    <label class="field-block"><span>SSID Guru/Staff</span><input id="ssidStaff" value="${escapeHtml(state.settings.ssidStaff)}" ${currentUser.role !== 'admin' ? 'disabled' : ''}></label>
                    <label class="field-block full"><span>Server CBT (IP, koma)</span><input id="cbtServers" value="${escapeHtml(state.settings.cbtServers?.join(', ') || '')}" ${currentUser.role !== 'admin' ? 'disabled' : ''} placeholder="192.168.10.10, 192.168.10.12"></label>
                </div>
                ${currentUser.role === 'admin' ? `
                <div class="form-actions">
                    <button class="btn btn-primary" id="btnSaveExamSettings">Simpan Pengaturan Exam</button>
                </div>` : ''}
            </div>
        </section>
    `;
}

async function saveExamSettings() {
    const payload = {
        ssidStudent: $('#ssidStudent').value.trim(),
        ssidStaff: $('#ssidStaff').value.trim(),
        cbtServers: $('#cbtServers').value.split(',').map(s => s.trim()).filter(Boolean)
    };
    try {
        const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'update_settings', payload }) });
        showToast('Pengaturan disimpan', 'success', data.message);
        renderExam();
    } catch (e) { showToast('Gagal menyimpan', 'error', e.message); }
}

async function toggleExamMode() {
    const state = await fetchState();
    const labs = $$('#examLabsGrid input:checked').map(cb => cb.closest('.exam-lab').dataset.lab);
    const active = !state.exam.active;
    try {
        const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'exam_mode', payload: { active, labs } }) });
        showToast(active ? 'Exam Mode aktif' : 'Exam Mode nonaktif', 'success', data.message);
        renderExam();
    } catch (e) { showToast('Gagal', 'error', e.message); }
}

/* -------------------------------------------------------------------------
   Security & Tools page
   ---------------------------------------------------------------------- */

/* -------------------------------------------------------------------------
   Pelanggaran (data dari Pi-hole + sesi hotspot MikroTik)
   ---------------------------------------------------------------------- */

const VIOLATION_BADGE = { malware: 'badge-danger', judol: 'badge-danger', porn: 'badge-danger', game: 'badge-warning', sosmed: 'badge-warning', 'daftar-blokir': 'badge-info' };

const DAY_NAMES = [['1', 'Sen'], ['2', 'Sel'], ['3', 'Rab'], ['4', 'Kam'], ['5', 'Jum'], ['6', 'Sab'], ['7', 'Min']];

async function renderViolations() {
    const [data, sch] = await Promise.all([apiFetch('/api/violations'), apiFetch('/api/schedule')]);
    renderViolationsContent(data, sch.schedule);
}

/* Waktu sekarang di Jakarta, untuk menentukan apakah jadwal sedang aktif. */
function jakartaNow() {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
    const get = (t) => parts.find(p => p.type === t)?.value || '';
    const day = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[get('weekday')] || 0;
    return { day, hhmm: `${get('hour').replace('24', '00')}:${get('minute')}` };
}

function scheduleIsActiveNow(s) {
    const n = jakartaNow();
    return !!s.aktif && s.hari.includes(n.day) && n.hhmm >= s.mulai && n.hhmm < s.selesai;
}

function renderViolationsContent(data, schedule) {
    const isAdmin = currentUser.role === 'admin';
    const summary = Object.entries(data.ringkasan || {});
    const events = [...(data.peristiwa || [])].reverse();
    const stale = data.available && data.umurDetik !== null && data.umurDetik > 180;
    const statusBadge = !data.available
        ? '<span class="badge badge-danger">Data belum tersedia</span>'
        : stale
            ? `<span class="badge badge-warning">Data basi ${Math.round(data.umurDetik / 60)} menit</span>`
            : '<span class="badge badge-live">Terhubung</span>';
    const kickable = (akun) => isAdmin && !/^(belum-login|tidak dikenal)/.test(akun);
    const activeNow = scheduleIsActiveNow(schedule);
    const dis = isAdmin ? '' : 'disabled';

    els.view.innerHTML = `
        <div class="section-head">
            <div>
                <h2>Pelanggaran Akses</h2>
                <p>Kueri DNS yang diblokir, dikaitkan ke akun hotspot. Jendela ${data.menit || '-'} menit terakhir.</p>
            </div>
            <div class="head-actions">${statusBadge}</div>
        </div>

        <section class="surface" style="margin-bottom:12px;">
            <div class="panel-head"><h3>Jadwal jam pelajaran</h3>
                <span class="badge ${activeNow ? 'badge-warning' : 'badge-neutral'}">${activeNow ? 'Sekarang: pembatasan AKTIF' : 'Sekarang: pembatasan tidak aktif'}</span>
            </div>
            <div class="panel-pad">
                <form id="scheduleForm" style="display:flex; flex-wrap:wrap; gap:14px; align-items:flex-end;">
                    <label class="field-block"><span>Mulai</span><input type="time" name="mulai" value="${escapeHtml(schedule.mulai)}" ${dis} required></label>
                    <label class="field-block"><span>Selesai</span><input type="time" name="selesai" value="${escapeHtml(schedule.selesai)}" ${dis} required></label>
                    <div class="field-block"><span>Hari</span>
                        <div style="display:flex; gap:10px; flex-wrap:wrap;">
                            ${DAY_NAMES.map(([v, n]) => `<label style="display:flex; gap:4px; align-items:center;"><input type="checkbox" name="hari" value="${v}" ${schedule.hari.includes(Number(v)) ? 'checked' : ''} ${dis}> ${n}</label>`).join('')}
                        </div>
                    </div>
                    <label style="display:flex; gap:6px; align-items:center;"><input type="checkbox" name="aktif" ${schedule.aktif ? 'checked' : ''} ${dis}> Pembatasan aktif</label>
                    ${isAdmin ? '<button class="btn btn-primary btn-sm" type="submit">Simpan jadwal</button>' : '<span class="badge badge-neutral">Hanya admin yang dapat mengubah</span>'}
                </form>
                <p style="margin-top:8px; color:var(--muted); font-size:0.78rem;">Selama jam ini, situs game dan sosial media diblokir untuk klien hotspot. Perubahan diterapkan ke Pi-hole dalam maksimal 5 menit.</p>
            </div>
        </section>

        <section class="surface" style="margin-bottom:12px;">
            <div class="panel-head"><h3>Ringkasan per akun</h3></div>
            <div class="panel-pad">
                ${summary.length ? `<div class="table-wrap"><table class="data-table">
                    <thead><tr><th>Akun</th><th>Kategori</th><th>Total peristiwa</th>${isAdmin ? '<th>Aksi</th>' : ''}</tr></thead>
                    <tbody>${summary.map(([akun, cats]) => `
                        <tr>
                            <td><strong>${escapeHtml(akun)}</strong></td>
                            <td>${Object.entries(cats).map(([k, v]) => `<span class="badge ${VIOLATION_BADGE[k] || 'badge-neutral'}">${escapeHtml(k)} ${Number(v)}</span>`).join(' ')}</td>
                            <td>${Object.values(cats).reduce((a, b) => a + Number(b), 0)}</td>
                            ${isAdmin ? `<td>${kickable(akun) ? `<button class="btn btn-secondary btn-sm" data-kick-user="${escapeHtml(akun)}">Putus sesi</button>` : '-'}</td>` : ''}
                        </tr>`).join('')}
                    </tbody></table></div>`
                : '<div class="empty-state"><strong>Tidak ada pelanggaran</strong><span>Belum ada akses terblokir pada jendela waktu ini.</span></div>'}
            </div>
        </section>

        <section class="surface">
            <div class="panel-head"><h3>Peristiwa terbaru</h3></div>
            <div class="panel-pad">
                ${events.length ? `<div class="table-wrap"><table class="data-table">
                    <thead><tr><th>Waktu</th><th>Akun</th><th>IP</th><th>Kategori</th><th>Domain</th></tr></thead>
                    <tbody>${events.map(e => `
                        <tr>
                            <td>${escapeHtml(e.waktu)}</td>
                            <td>${escapeHtml(e.akun)}</td>
                            <td>${escapeHtml(e.ip)}</td>
                            <td><span class="badge ${VIOLATION_BADGE[e.kategori] || 'badge-neutral'}">${escapeHtml(e.kategori)}</span></td>
                            <td>${escapeHtml(e.domain)}</td>
                        </tr>`).join('')}
                    </tbody></table></div>`
                : '<div class="empty-state"><strong>Belum ada peristiwa</strong><span>Daftar muncul saat ada akses ke domain yang diblokir.</span></div>'}
            </div>
        </section>`;

    $$('[data-kick-user]').forEach(btn => btn.addEventListener('click', async () => {
        const akun = btn.dataset.kickUser;
        if (!window.confirm(`Putus sesi hotspot akun "${akun}"? Pengguna perlu login ulang.`)) return;
        btn.disabled = true;
        try {
            const r = await apiFetch('/api/violations/kick', { method: 'POST', body: JSON.stringify({ user: akun }) });
            showToast(r.message, 'success');
        } catch (e) {
            showToast('Gagal memutus sesi', 'error', e.message);
        } finally {
            btn.disabled = false;
        }
    }));

    const form = $('#scheduleForm');
    if (form && isAdmin) {
        form.addEventListener('submit', async (ev) => {
            ev.preventDefault();
            const fd = new FormData(form);
            const body = {
                aktif: fd.get('aktif') === 'on',
                mulai: fd.get('mulai'),
                selesai: fd.get('selesai'),
                hari: fd.getAll('hari').map(Number)
            };
            try {
                const r = await apiFetch('/api/schedule', { method: 'POST', body: JSON.stringify(body) });
                showToast(r.message, 'success');
                renderViolations();
            } catch (e) {
                showToast('Gagal menyimpan jadwal', 'error', e.message);
            }
        });
    }
}

async function renderSecurity() {
    const state = await fetchState();
    renderSecurityContent(state);
}

function renderSecurityContent(state) {
    const isAdmin = currentUser.role === 'admin';

    els.view.innerHTML = `
        <div class="section-head">
            <div>
                <h2>Security & Tools</h2>
                <p>Pemindaian keamanan dan utilitas diagnostik jaringan</p>
            </div>
            <div class="head-actions">
                ${isAdmin ? '<button class="btn btn-primary" id="btnSecurityScan"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="16" height="16"><path d="M12 3l7 3v5c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6z"></path><path d="M9.5 12l1.8 1.8 3.4-3.6"></path></svg> Security Scan</button>' : ''}
            </div>
        </div>

        <section class="surface" style="margin-bottom:12px;">
            <div class="panel-head"><h3>Temuan Keamanan</h3></div>
            <div class="panel-pad">
                <div class="finding-list" id="findingsList">
                    ${state.security.findings.length ? state.security.findings.map(f => `
                        <div class="finding ${f.severity}">
                            <div class="finding-body">
                                <strong>${escapeHtml(f.title)}</strong>
                                <p>${escapeHtml(f.detail)}</p>
                                <small>Target: ${escapeHtml(f.target)} · ${formatDate(f.ts)}</small>
                            </div>
                        </div>
                    `).join('') : '<div class="empty-state"><strong>Belum ada temuan</strong><span>Jalankan Security Scan untuk memindai.</span></div>'}
                </div>
                ${state.security.rogues.length ? `
                <div style="margin-top:12px;">
                    <h4 style="font-size:0.75rem; color:var(--muted); margin-bottom:6px;">Rogue AP Terdeteksi (Simulasi)</h4>
                    <div class="finding-list">
                        ${state.security.rogues.map(r => `
                            <div class="finding high">
                                <div class="finding-body">
                                    <strong>Rogue AP: ${escapeHtml(r.ssid)}</strong>
                                    <p>BSSID: ${escapeHtml(r.bssid)} · Kanal: ${r.channel} · RSSI: ${r.rssi} dBm</p>
                                    <small>${escapeHtml(r.note)}</small>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>` : ''}
            </div>
        </section>

        <div class="tools-grid">
            <article class="tool-card surface">
                <h3><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="10"></circle><path d="M12 6v6l4 2"></path></svg>Ping</h3>
                <div class="tool-form">
                    <input type="text" id="pingHost" placeholder="Host/IP (contoh: 192.168.10.11)" value="127.0.0.1">
                    <button class="btn btn-primary btn-sm" id="btnPing">Ping</button>
                </div>
                <div class="tool-output" id="pingOutput"></div>
            </article>

            <article class="tool-card surface">
                <h3><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="2" y="2" width="20" height="20" rx="2"></rect><path d="M6 10h12M6 14h12"></path></svg>Port Check</h3>
                <div class="tool-form">
                    <input type="text" id="portHost" placeholder="Host/IP" value="127.0.0.1">
                    <input type="number" id="portNum" class="port" placeholder="Port" value="8098" min="1" max="65535">
                    <button class="btn btn-primary btn-sm" id="btnPortCheck">Cek Port</button>
                </div>
                <div class="tool-output" id="portOutput"></div>
            </article>

            <article class="tool-card surface">
                <h3><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 3l18 18M21 3l-18 18"></path><circle cx="12" cy="12" r="10"></circle></svg>Traceroute</h3>
                <div class="tool-form">
                    <input type="text" id="traceHost" placeholder="Host/IP" value="8.8.8.8" style="flex:1;">
                    <button class="btn btn-primary btn-sm" id="btnTrace">Trace</button>
                </div>
                <div class="tool-output" id="traceOutput"></div>
            </article>

            <article class="tool-card surface">
                <h3><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M5 12.5a10 10 0 0 1 14 0"></path><path d="M8 15.5a6 6 0 0 1 8 0"></path><circle cx="12" cy="19" r="1"></circle><path d="M3 9.5a14 14 0 0 1 18 0"></path></svg>Wake-on-LAN</h3>
                <div class="tool-form">
                    <input type="text" id="wolMac" placeholder="MAC Address (AA:BB:CC:DD:EE:FF)">
                    <button class="btn btn-primary btn-sm" id="btnWol">Kirim Magic Packet</button>
                </div>
                <div class="tool-output" id="wolOutput"></div>
            </article>
        </div>
    `;

    $('#btnSecurityScan')?.addEventListener('click', doSecurityScan);
    $('#btnPing')?.addEventListener('click', doPing);
    $('#btnPortCheck')?.addEventListener('click', doPortCheck);
    $('#btnTrace')?.addEventListener('click', doTraceroute);
    $('#btnWol')?.addEventListener('click', doWol);
}

async function doSecurityScan() {
    const btn = $('#btnSecurityScan');
    setLoading(btn, true);
    try {
        const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'security_scan', payload: {} }) });
        showToast('Scan selesai', 'success', data.message);
        renderSecurity();
    } catch (e) { showToast('Scan gagal', 'error', e.message); }
    finally { setLoading(btn, false); }
}

async function doPing() {
    const host = $('#pingHost').value.trim();
    const out = $('#pingOutput');
    if (!host) return;
    out.innerHTML = '<div class="output-head">Memulai ping...</div>';
    try {
        const data = await apiFetch('/api/net', { method: 'POST', body: JSON.stringify({ action: 'ping', payload: { host } }) });
        out.innerHTML = `<div class="output-head">${data.result.ok ? '✓' : '✗'} ${escapeHtml(data.result.host)} · ${data.result.latencyMs !== null ? data.result.latencyMs + ' ms' : 'Timeout'} (${data.result.durationMs}ms)</div><pre>${escapeHtml(data.result.output)}</pre>`;
    } catch (e) { out.innerHTML = `<div class="output-head">✗ Error</div><pre>${escapeHtml(e.message)}</pre>`; }
}

async function doPortCheck() {
    const host = $('#portHost').value.trim();
    const port = Number($('#portNum').value);
    const out = $('#portOutput');
    if (!host || !port) return;
    out.innerHTML = '<div class="output-head">Memeriksa port...</div>';
    try {
        const data = await apiFetch('/api/net', { method: 'POST', body: JSON.stringify({ action: 'port', payload: { host, port } }) });
        out.innerHTML = `<div class="output-head">${data.result.ok ? '✓' : '✗'} ${escapeHtml(data.result.host)}:${data.result.port} · ${data.result.state} (${data.result.ms}ms)</div>${data.result.error ? `<pre>${escapeHtml(data.result.error)}</pre>` : ''}`;
    } catch (e) { out.innerHTML = `<div class="output-head">✗ Error</div><pre>${escapeHtml(e.message)}</pre>`; }
}

async function doTraceroute() {
    const host = $('#traceHost').value.trim();
    const out = $('#traceOutput');
    if (!host) return;
    out.innerHTML = '<div class="output-head">Melakukan traceroute...</div>';
    try {
        const data = await apiFetch('/api/net', { method: 'POST', body: JSON.stringify({ action: 'traceroute', payload: { host } }) });
        out.innerHTML = `<div class="output-head">${data.result.ok ? '✓' : '✗'} ${escapeHtml(data.result.host)}</div><pre>${escapeHtml(data.result.output)}</pre>`;
    } catch (e) { out.innerHTML = `<div class="output-head">✗ Error</div><pre>${escapeHtml(e.message)}</pre>`; }
}

async function doWol() {
    const mac = $('#wolMac').value.trim();
    const out = $('#wolOutput');
    if (!mac) return;
    out.innerHTML = '<div class="output-head">Mengirim magic packet...</div>';
    try {
        const data = await apiFetch('/api/net', { method: 'POST', body: JSON.stringify({ action: 'wol', payload: { mac } }) });
        out.innerHTML = `<div class="output-head">${data.result.ok ? '✓' : '✗'} ${escapeHtml(data.result.mac)} → ${escapeHtml(data.result.target)}</div>${data.result.note ? `<p>${escapeHtml(data.result.note)}</p>` : ''}${data.result.error ? `<pre>${escapeHtml(data.result.error)}</pre>` : ''}`;
    } catch (e) { out.innerHTML = `<div class="output-head">✗ Error</div><pre>${escapeHtml(e.message)}</pre>`; }
}

/* -------------------------------------------------------------------------
   Logs & Maintenance page
   ---------------------------------------------------------------------- */

async function renderLogs() {
    const state = await fetchState();
    renderLogsContent(state);
}

function renderLogsContent(state) {
    const isAdmin = currentUser.role === 'admin';

    els.view.innerHTML = `
        <div class="section-head">
            <div>
                <h2>Logs & Maintenance</h2>
                <p>Audit log sistem dan kelola tiket maintenance AP · log &amp; tiket lebih dari 14 hari dihapus otomatis</p>
            </div>
            <div class="head-actions">
                ${isAdmin ? '<button class="btn btn-secondary" id="btnClearLogs"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="16" height="16"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"></path></svg> Bersihkan Log</button>' : ''}
            </div>
        </div>

        <div class="dash-grid" style="grid-template-columns: 1fr 1fr;">
            <section class="surface" style="flex:1; display:flex; flex-direction:column;">
                <div class="panel-head">
                    <h3>Audit Log</h3>
                    <select id="logLevelFilter" style="font-size:0.7rem; padding:4px 8px;">
                        <option value="">Semua Level</option>
                        <option value="info">Info</option>
                        <option value="warning">Warning</option>
                        <option value="error">Error</option>
                    </select>
                </div>
                <div class="panel-pad" style="flex:1; overflow:auto; min-height:400px;">
                    <ul class="activity-list" id="logList">
                        ${state.logs.map(log => `
                            <li>
                                <span class="log-level ${log.level}"></span>
                                <div class="activity-body">
                                    <strong>${escapeHtml(log.action)}</strong> — ${escapeHtml(log.detail)}
                                    <span>${formatDate(log.ts)} · ${escapeHtml(log.actor)} · ${escapeHtml(log.target)}</span>
                                </div>
                            </li>
                        `).join('') || '<li class="empty-state"><strong>Log kosong</strong></li>'}
                    </ul>
                </div>
            </section>

            <section class="surface" style="flex:1; display:flex; flex-direction:column;">
                <div class="panel-head"><h3>Tiket Maintenance</h3></div>
                <div class="panel-pad" style="flex:1; overflow:auto; min-height:400px;">
                    <form class="ticket-form" id="ticketForm" style="margin-bottom:16px;">
                        <label class="field-block"><span>AP</span><select name="apId" required><option value="">Pilih AP</option>${state.aps.map(ap => `<option value="${ap.id}">${escapeHtml(ap.name)} (${escapeHtml(ap.ip)})</option>`).join('')}</select></label>
                        <label class="field-block"><span>Masalah</span><select name="issue" required><option value="">Pilih</option><option value="PoE">PoE / Power</option><option value="Kabel">Kabel / Port</option><option value="Konfigurasi">Konfigurasi</option><option value="Firmware">Firmware</option><option value="Lainnya">Lainnya</option></select></label>
                        <label class="field-block"><span>Teknisi</span><input name="technician" placeholder="Nama teknisi"></label>
                        <label class="field-block"><span>Tanggal Mulai</span><input name="startDate" type="date" value="${new Date().toISOString().slice(0,10)}"></label>
                        <label class="field-block"><span>Status</span><select name="status"><option value="open">Open</option><option value="in_progress" selected>In Progress</option><option value="resolved">Resolved</option></select></label>
                        <label class="field-block wide"><span>Catatan</span><textarea name="notes" rows="2" placeholder="Detail masalah, langkah perbaikan, dll."></textarea></label>
                        <div class="form-actions">
                            <button type="submit" class="btn btn-primary">Buat Tiket</button>
                        </div>
                    </form>

                    <div style="max-height:300px; overflow:auto;">
                        ${state.tickets.length ? state.tickets.map(t => {
                            const ap = state.aps.find(a => a.id === t.apId);
                            return `
                                <div class="surface" style="margin-bottom:8px; padding:12px;">
                                    <div style="display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap;">
                                        <div><strong>${escapeHtml(t.issue)}</strong> · ${escapeHtml(ap?.name || t.apId)}</div>
                                        <span class="badge ${t.status==='resolved'?'badge-success':t.status==='in_progress'?'badge-warning':'badge-info'}">${t.status}</span>
                                    </div>
                                    <div style="margin-top:4px; font-size:0.7rem; color:var(--muted);">Teknisi: ${escapeHtml(t.technician)} · Mulai: ${t.startDate} · Dibuat: ${formatDate(t.createdAt)}</div>
                                    ${t.notes ? `<div style="margin-top:4px; font-size:0.7rem;">${escapeHtml(t.notes)}</div>` : ''}
                                    ${isAdmin ? `
                                    <div class="form-actions" style="margin-top:8px;">
                                        <select class="ticket-status-select" data-id="${t.id}" style="font-size:0.7rem; padding:4px 8px;">
                                            <option value="open" ${t.status==='open'?'selected':''}>Open</option>
                                            <option value="in_progress" ${t.status==='in_progress'?'selected':''}>In Progress</option>
                                            <option value="resolved" ${t.status==='resolved'?'selected':''}>Resolved</option>
                                        </select>
                                    </div>` : ''}
                                </div>
                            `;
                        }).join('') : '<div class="empty-state"><strong>Belum ada tiket</strong></div>'}
                    </div>
                </div>
            </section>
        </div>
    `;

    $('#logLevelFilter')?.addEventListener('change', e => {
        const level = e.target.value;
        $$('#logList li').forEach(li => {
            const badge = li.querySelector('.log-level');
            if (!level || badge.classList.contains(level)) li.style.display = '';
            else li.style.display = 'none';
        });
    });

    if (isAdmin) {
        $('#btnClearLogs')?.addEventListener('click', async () => {
            if (!confirm('Bersihkan semua audit log?')) return;
            try {
                const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'clear_logs', payload: {} }) });
                showToast('Log dibersihkan', 'success', data.message);
                renderLogs();
            } catch (e) { showToast('Gagal', 'error', e.message); }
        });

        $('#ticketForm')?.addEventListener('submit', async e => {
            e.preventDefault();
            const fd = new FormData(e.target);
            const payload = Object.fromEntries(fd);
            try {
                const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'add_ticket', payload }) });
                showToast('Tiket dibuat', 'success', data.message);
                e.target.reset();
                renderLogs();
            } catch (err) { showToast('Gagal', 'error', err.message); }
        });

        $$('.ticket-status-select').forEach(sel => {
            sel.addEventListener('change', async e => {
                const id = e.target.dataset.id;
                const status = e.target.value;
                try {
                    const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'update_ticket', payload: { id, status } }) });
                    showToast('Tiket diperbarui', 'success', data.message);
                    renderLogs();
                } catch (err) { showToast('Gagal', 'error', err.message); }
            });
        });
    }
}

/* -------------------------------------------------------------------------
   Settings & Users page
   ---------------------------------------------------------------------- */

async function renderSettings() {
    const state = await fetchState();
    renderSettingsContent(state);
}

function renderSettingsContent(state) {
    const isAdmin = currentUser.role === 'admin';

    els.view.innerHTML = `
        <div class="section-head">
            <div>
                <h2>Settings & Users</h2>
                <p>Konfigurasi server, polling, MikroTik/SNMP, dan manajemen pengguna</p>
            </div>
        </div>

        <div class="settings-grid">
            <section class="settings-card surface">
                <h2><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="10"></circle><path d="M12 6v6l4 2"></path></svg>Jaringan & Polling</h2>
                <div class="form-grid">
                    <label class="field-block"><span>Mode Jaringan</span><select id="setNetworkMode" ${!isAdmin?'disabled':''}><option value="simulation" ${state.settings.networkMode==='simulation'?'selected':''}>Simulasi</option><option value="live" ${state.settings.networkMode==='live'?'selected':''}>Live (ICMP/SNMP/SSH/API)</option></select></label>
                    <label class="field-block"><span>Interval Polling (detik)</span><input id="setPollingInterval" type="number" value="${state.settings.pollingInterval}" min="5" max="3600" ${!isAdmin?'disabled':''}></label>
                    <label class="field-block"><span>Jam Mulai Sekolah</span><input id="setSchoolStart" type="time" value="${state.settings.schoolStart}" ${!isAdmin?'disabled':''}></label>
                    <label class="field-block"><span>Jam Akhir Sekolah</span><input id="setSchoolEnd" type="time" value="${state.settings.schoolEnd}" ${!isAdmin?'disabled':''}></label>
                    <label class="field-block"><span>SSID Siswa</span><input id="setSsidStudent" value="${escapeHtml(state.settings.ssidStudent)}" ${!isAdmin?'disabled':''}></label>
                    <label class="field-block"><span>SSID Guru/Staff</span><input id="setSsidStaff" value="${escapeHtml(state.settings.ssidStaff)}" ${!isAdmin?'disabled':''}></label>
                    <label class="field-block full"><span>Server CBT (IP, koma)</span><input id="setCbtServers" value="${escapeHtml(state.settings.cbtServers?.join(', ') || '')}" ${!isAdmin?'disabled':''} placeholder="192.168.10.10, 192.168.10.12"></label>
                    <label class="field-block full"><span><input type="checkbox" id="setAlarmEnabled" ${state.settings.alarmEnabled?'checked':''} ${!isAdmin?'disabled':''}> Aktifkan alarm bunyi saat AP offline</span></label>
                </div>
                ${isAdmin ? '<div class="form-actions"><button class="btn btn-primary" id="btnSaveNetwork">Simpan Jaringan</button></div>' : ''}
            </section>

            <section class="settings-card surface">
                <h2><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="2.5" y="4" width="19" height="12" rx="2"></rect><path d="M8 20h8M12 16v4"></path></svg>MikroTik / RouterOS</h2>
                <div class="form-grid">
                    <label class="field-block"><span>Host / IP</span><input id="setRouterHost" value="${escapeHtml(state.settings.router?.host || '')}" ${!isAdmin?'disabled':''} placeholder="192.168.1.1"></label>
                    <label class="field-block"><span>Port API</span><input id="setRouterPort" type="number" value="${state.settings.router?.port || 8728}" min="1" max="65535" ${!isAdmin?'disabled':''}></label>
                    <label class="field-block"><span>Username</span><input id="setRouterUser" value="${escapeHtml(state.settings.router?.username || '')}" ${!isAdmin?'disabled':''} placeholder="admin"></label>
                    <label class="field-block"><span>Password</span><input id="setRouterPass" type="password" ${!isAdmin?'disabled':''} placeholder="•••••••• (kosong = tidak ubah)"></label>
                    <label class="field-block"><span>Mode API</span><select id="setRouterApi" ${!isAdmin?'disabled':''}><option value="rest" ${state.settings.router?.api==='rest'?'selected':''}>REST (Unifi-style)</option><option value="api" ${state.settings.router?.api==='api'?'selected':''}>API (legacy)</option><option value="ssh" ${state.settings.router?.api==='ssh'?'selected':''}>SSH</option></select></label>
                </div>
                ${isAdmin ? '<div class="form-actions"><button class="btn btn-primary" id="btnSaveRouter">Simpan Router</button></div>' : ''}
            </section>

            <section class="settings-card surface">
                <h2><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M5 12.5a10 10 0 0 1 14 0"></path><path d="M8 15.5a6 6 0 0 1 8 0"></path><circle cx="12" cy="19" r="1"></circle></svg>SNMP</h2>
                <div class="form-grid">
                    <label class="field-block"><span>Community</span><input id="setSnmpCommunity" value="${escapeHtml(state.settings.snmp?.community || 'public')}" ${!isAdmin?'disabled':''}></label>
                    <label class="field-block"><span>Versi</span><select id="setSnmpVersion" ${!isAdmin?'disabled':''}><option value="2c" ${state.settings.snmp?.version==='2c'?'selected':''}>2c</option><option value="3" ${state.settings.snmp?.version==='3'?'selected':''}>3</option></select></label>
                </div>
                ${isAdmin ? '<div class="form-actions"><button class="btn btn-primary" id="btnSaveSnmp">Simpan SNMP</button></div>' : ''}
            </section>

            ${isAdmin ? `
            <section class="settings-card surface">
                <h2><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>Manajemen Pengguna</h2>
                <div class="user-list" id="userList">
                    ${state.users.map(u => `
                        <div class="user-row" data-id="${u.id}">
                            <div class="avatar">${escapeHtml(u.name.charAt(0).toUpperCase())}</div>
                            <div class="user-meta" style="flex:1;">
                                <strong>${escapeHtml(u.name)}</strong>
                                <span>@${escapeHtml(u.username)} · ${u.role === 'admin' ? '<span class="badge badge-info">Admin</span>' : u.role === 'tu' ? '<span class="badge badge-warning">Staf TU</span>' : '<span class="badge badge-neutral">Guru</span>'}</span>
                            </div>
                            <select class="user-role-select" data-id="${u.id}" ${u.id === currentUser.id ? 'disabled' : ''}>
                                <option value="admin" ${u.role==='admin'?'selected':''}>Admin / Teknisi</option>
                                <option value="tu" ${u.role==='tu'?'selected':''}>Staf TU</option>
                                <option value="guru" ${u.role==='guru'?'selected':''}>Guru / Pengawas</option>
                            </select>
                            <button class="icon-btn btn-delete-user" data-id="${u.id}" ${u.id === currentUser.id ? 'disabled' : ''} title="Hapus" aria-label="Hapus pengguna"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="16" height="16"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"></path></svg></button>
                        </div>
                    `).join('')}
                </div>
                <div class="form-actions" style="margin-top:8px;">
                    <button class="btn btn-primary" id="btnAddUser">Tambah Pengguna</button>
                </div>
            </section>
            ` : ''}
        </div>
    `;

    // Bind settings saves
    if (isAdmin) {
        $('#btnSaveNetwork')?.addEventListener('click', saveNetworkSettings);
        $('#btnSaveRouter')?.addEventListener('click', saveRouterSettings);
        $('#btnSaveSnmp')?.addEventListener('click', saveSnmpSettings);
        $('#btnAddUser')?.addEventListener('click', openAddUserModal);

        $$('.user-role-select').forEach(sel => sel.addEventListener('change', async e => {
            const id = e.target.dataset.id;
            const role = e.target.value;
            try {
                const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'update_user_role', payload: { id, role } }) });
                showToast('Role diperbarui', 'success', data.message);
                renderSettings();
            } catch (err) { showToast('Gagal', 'error', err.message); }
        }));

        $$('.btn-delete-user').forEach(btn => btn.addEventListener('click', async e => {
            const id = btn.dataset.id;
            if (!confirm('Hapus pengguna ini?')) return;
            try {
                const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'delete_user', payload: { id } }) });
                showToast('Pengguna dihapus', 'success', data.message);
                renderSettings();
            } catch (err) { showToast('Gagal', 'error', err.message); }
        }));
    }
}

async function saveNetworkSettings() {
    const payload = {
        networkMode: $('#setNetworkMode').value,
        pollingInterval: Number($('#setPollingInterval').value),
        schoolStart: $('#setSchoolStart').value,
        schoolEnd: $('#setSchoolEnd').value,
        ssidStudent: $('#setSsidStudent').value,
        ssidStaff: $('#setSsidStaff').value,
        cbtServers: $('#setCbtServers').value.split(',').map(s => s.trim()).filter(Boolean),
        alarmEnabled: $('#setAlarmEnabled').checked
    };
    try {
        const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'update_settings', payload }) });
        showToast('Pengaturan disimpan', 'success', data.message);
        if (stateCache) stateCache.settings.pollingInterval = payload.pollingInterval;
        pollingInterval = payload.pollingInterval * 1000;
        startPolling();
        renderSettings();
    } catch (e) { showToast('Gagal', 'error', e.message); }
}

async function saveRouterSettings() {
    const payload = {
        router: {
            host: $('#setRouterHost').value,
            port: Number($('#setRouterPort').value),
            username: $('#setRouterUser').value,
            password: $('#setRouterPass').value || undefined,
            api: $('#setRouterApi').value
        }
    };
    try {
        const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'update_settings', payload }) });
        showToast('Router disimpan', 'success', data.message);
        renderSettings();
    } catch (e) { showToast('Gagal', 'error', e.message); }
}

async function saveSnmpSettings() {
    const payload = {
        snmp: {
            community: $('#setSnmpCommunity').value,
            version: $('#setSnmpVersion').value
        }
    };
    try {
        const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'update_settings', payload }) });
        showToast('SNMP disimpan', 'success', data.message);
        renderSettings();
    } catch (e) { showToast('Gagal', 'error', e.message); }
}

function openAddUserModal() {
    openModal(`
        <div class="modal-head"><h2 id="modalTitle">Tambah Pengguna</h2><button class="icon-btn" onclick="closeModal()" aria-label="Tutup"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 6L6 18M6 6l12 12"></path></svg></button></div>
        <form class="modal-body" id="addUserForm">
            <div class="form-grid">
                <label class="field-block"><span>Username</span><input name="username" required placeholder="admin2" pattern="[a-z0-9._-]{3,30}"></label>
                <label class="field-block"><span>Nama Lengkap</span><input name="name" required placeholder="Admin IT 2"></label>
                <label class="field-block"><span>Password</span><input name="password" type="password" required minlength="6" placeholder="min 6 karakter"></label>
                <label class="field-block"><span>Role</span><select name="role"><option value="admin">Admin / Teknisi</option><option value="tu">Staf TU</option><option value="guru">Guru / Pengawas</option></select></label>
            </div>
            <div class="modal-foot"><button type="button" class="btn btn-secondary" onclick="closeModal()">Batal</button><button type="submit" class="btn btn-primary">Tambah</button></div>
        </form>
    `);
    $('#addUserForm').addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const payload = Object.fromEntries(fd);
        try {
            const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'add_user', payload }) });
            showToast('Pengguna ditambahkan', 'success', data.message);
            closeModal();
            renderSettings();
        } catch (err) { showToast('Gagal', 'error', err.message); }
    });
}

/* -------------------------------------------------------------------------
   Inventory page
   ---------------------------------------------------------------------- */

const INV_CATEGORIES = ['Perangkat Jaringan', 'Access Point', 'Komputer/PC', 'Kabel & Aksesoris', 'Alat Praktik', 'Lainnya'];
const INV_UNITS = ['Unit', 'Pcs', 'Roll', 'Meter', 'Box'];
const INV_CONDITIONS = ['Baik', 'Rusak Ringan', 'Rusak Berat', 'Hilang'];
const INV_STATUSES = ['Tersedia', 'Terpasang', 'Dipinjam', 'Perbaikan'];
const INV_LOCATIONS = ['Lab TJKT', 'Lab RPL', 'Lab Computer', 'Lab Multimedia', 'Gudang IT', 'Library', 'Admin Office', 'Staff Room', 'Canteen'];
let invFilters = { q: '', category: 'all', location: 'all', condition: 'all', status: 'all' };

function invAttr(value) {
    return escapeHtml(value).replace(/"/g, '&quot;');
}

function invBadgeClass(value, kind) {
    if (kind === 'condition') {
        if (value === 'Baik') return 'badge-success';
        if (value === 'Rusak Ringan') return 'badge-warning';
        return 'badge-danger';
    }
    if (value === 'Tersedia') return 'badge-success';
    if (value === 'Terpasang') return 'badge-info';
    if (value === 'Dipinjam') return 'badge-warning';
    return 'badge-danger';
}

function invFiltered() {
    const list = stateCache?.inventory || [];
    const q = invFilters.q.trim().toLowerCase();
    return list.filter((item) => {
        const hay = [item.code, item.name, item.brand, item.serialNumber, item.pic, item.location, item.category].join(' ').toLowerCase();
        return (!q || hay.includes(q))
            && (invFilters.category === 'all' || item.category === invFilters.category)
            && (invFilters.location === 'all' || item.location === invFilters.location)
            && (invFilters.condition === 'all' || item.condition === invFilters.condition)
            && (invFilters.status === 'all' || item.status === invFilters.status);
    });
}

/* -------------------------------------------------------------------------
   Lab & Peminjaman (loans + lab schedules)
   ---------------------------------------------------------------------- */

const LAB_ROOMS = ['Lab TJKT', 'Lab RPL', 'Lab Computer'];
const LAB_DAY_LIST = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const LOAN_STATUSES = ['Dipinjam', 'Terlambat', 'Dikembalikan'];
let labTab = 'loans';
let loanFilters = { q: '', status: 'all' };
let schedFilters = { lab: 'all', day: 'all' };

function isLoanOverdue(loan) {
    return loan.status !== 'Dikembalikan' && loan.dueTime && new Date(loan.dueTime).getTime() < Date.now();
}

function loanBadge(status, overdue) {
    if (overdue || status === 'Terlambat') return 'badge-danger';
    if (status === 'Dikembalikan') return 'badge-success';
    return 'badge-info';
}

function fmtDateTime(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function toLocalInput(date) {
    const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return d.toISOString().slice(0, 16);
}

async function renderLabLoans() {
    const state = stateCache || await fetchState();
    const isAdmin = canManageAssets();
    const loans = state.loans || [];
    const activeCount = loans.filter((l) => l.status === 'Dipinjam').length;

    els.view.innerHTML = `
        <div class="section-head lab-head">
            <div><h2>Lab &amp; Peminjaman</h2><p>Peminjaman alat praktik dan jadwal pemakaian lab SMK</p></div>
            <div class="head-actions">
                <span class="badge ${isAdmin ? 'badge-info' : 'badge-neutral'}">${isAdmin ? `${currentUser?.role === 'tu' ? 'Staf TU' : 'Admin'} · akses penuh` : 'Guru · read-only'}</span>
            </div>
        </div>
        <div class="lab-tabs" role="tablist">
            <button class="lab-tab ${labTab === 'loans' ? 'active' : ''}" data-lab-tab="loans" role="tab" aria-selected="${labTab === 'loans'}">
                Peminjaman Alat Praktik <span class="lab-tab-count">${activeCount}</span>
            </button>
            <button class="lab-tab ${labTab === 'schedules' ? 'active' : ''}" data-lab-tab="schedules" role="tab" aria-selected="${labTab === 'schedules'}">
                Jadwal Pemakaian Lab <span class="lab-tab-count">${(state.labSchedules || []).length}</span>
            </button>
        </div>
        <section id="labTabBody" class="lab-body"></section>
    `;

    $$('[data-lab-tab]').forEach((btn) => btn.addEventListener('click', () => {
        labTab = btn.dataset.labTab;
        $$('[data-lab-tab]').forEach((b) => {
            b.classList.toggle('active', b.dataset.labTab === labTab);
            b.setAttribute('aria-selected', String(b.dataset.labTab === labTab));
        });
        paintLabTab(isAdmin);
    }));

    paintLabTab(isAdmin);
    const navCount = $('#navLoanCount');
    if (navCount) navCount.textContent = activeCount;
}

function paintLabTab(isAdmin) {
    if (labTab === 'loans') paintLoansTab(isAdmin); else paintSchedulesTab(isAdmin);
}

function paintLoansTab(isAdmin) {
    const loans = stateCache?.loans || [];
    const late = loans.filter((l) => isLoanOverdue(l) || l.status === 'Terlambat').length;
    const returned = loans.filter((l) => l.status === 'Dikembalikan').length;
    const active = loans.filter((l) => l.status === 'Dipinjam').length;
    const body = $('#labTabBody');
    if (!body) return;

    body.innerHTML = `
        <div class="lab-kpi">
            <div class="stat-card stat-warning"><div class="stat-top"><span>Sedang Dipinjam</span></div><strong class="stat-value">${active}</strong><span class="stat-foot">belum kembali</span></div>
            <div class="stat-card stat-danger"><div class="stat-top"><span>Terlambat</span></div><strong class="stat-value">${late}</strong><span class="stat-foot">lewat batas waktu</span></div>
            <div class="stat-card stat-success"><div class="stat-top"><span>Dikembalikan</span></div><strong class="stat-value">${returned}</strong><span class="stat-foot">selesai</span></div>
        </div>
        <div class="toolbar lab-toolbar">
            <div class="search-box">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-4-4"></path></svg>
                <input id="loanSearch" type="search" placeholder="Cari barang, peminjam, atau kelas..." value="${invAttr(loanFilters.q)}">
            </div>
            <select class="inv-select" id="loanFilterStatus" aria-label="Filter status">
                <option value="all"${loanFilters.status === 'all' ? ' selected' : ''}>Semua Status</option>
                ${LOAN_STATUSES.map((s) => `<option value="${s}"${loanFilters.status === s ? ' selected' : ''}>${s}</option>`).join('')}
            </select>
            <span class="spacer"></span>
            <span class="inv-count" id="loanCount"></span>
            ${isAdmin ? '<button class="btn btn-primary" id="btnAddLoan">+ Catat Peminjaman</button>' : '<span class="lab-readonly-note">Mode baca — hubungi admin untuk transaksi</span>'}
        </div>
        <div class="table-wrap">
            <table class="data-table lab-table">
                <thead><tr><th>Barang</th><th>Peminjam</th><th>Kelas</th><th>Qty</th><th>Pinjam</th><th>Batas Kembali</th><th>Status</th><th>Catatan</th>${isAdmin ? '<th>Aksi</th>' : ''}</tr></thead>
                <tbody id="loanBody"></tbody>
            </table>
        </div>
        <div class="empty-state" id="loanEmpty" hidden><strong>Tidak ada peminjaman</strong><span>Ubah filter atau catat peminjaman baru.</span></div>
    `;

    $('#btnAddLoan')?.addEventListener('click', openLoanModal);
    $('#loanSearch')?.addEventListener('input', (e) => { loanFilters.q = e.target.value; paintLoanRows(isAdmin); });
    $('#loanFilterStatus')?.addEventListener('change', (e) => { loanFilters.status = e.target.value; paintLoanRows(isAdmin); });
    $('#loanBody')?.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-loan-action]');
        if (!btn || !isAdmin) return;
        const loan = (stateCache?.loans || []).find((x) => x.id === btn.dataset.id);
        if (!loan) return;
        if (btn.dataset.loanAction === 'return') {
            if (!confirm(`Tandai "${loan.itemName}" sudah dikembalikan oleh ${loan.borrowerName}?`)) return;
            try {
                const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'return_loan', payload: { id: loan.id } }) });
                showToast('Barang dikembalikan', 'success', data.message);
                await refreshLabLoans();
            } catch (err) { showToast('Gagal', 'error', err.message); }
        }
        if (btn.dataset.loanAction === 'delete') {
            if (!confirm(`Hapus riwayat peminjaman "${loan.itemName}"?`)) return;
            try {
                const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'delete_loan', payload: { id: loan.id } }) });
                showToast('Riwayat dihapus', 'success', data.message);
                await refreshLabLoans();
            } catch (err) { showToast('Hapus gagal', 'error', err.message); }
        }
    });

    paintLoanRows(isAdmin);
}

function loanFiltered() {
    const q = loanFilters.q.trim().toLowerCase();
    return (stateCache?.loans || []).filter((l) => {
        if (loanFilters.status !== 'all') {
            if (loanFilters.status === 'Terlambat' ? !(isLoanOverdue(l) || l.status === 'Terlambat') : l.status !== loanFilters.status) return false;
        }
        if (!q) return true;
        return [l.itemName, l.borrowerName, l.borrowerClass, l.notes].join(' ').toLowerCase().includes(q);
    });
}

function paintLoanRows(isAdmin) {
    const rows = loanFiltered();
    const body = $('#loanBody');
    if (!body) return;
    body.innerHTML = rows.map((l) => {
        const overdue = isLoanOverdue(l);
        const status = overdue ? 'Terlambat' : l.status;
        return `<tr>
            <td><div class="inv-name"><strong>${escapeHtml(l.itemName)}</strong><span>${escapeHtml(l.returnedAt ? `Kembali ${fmtDateTime(l.returnedAt)}` : '—')}</span></div></td>
            <td>${escapeHtml(l.borrowerName)}</td>
            <td>${escapeHtml(l.borrowerClass || '—')}</td>
            <td class="inv-qty"><strong>${Number(l.qty) || 0}</strong></td>
            <td>${fmtDateTime(l.borrowTime)}</td>
            <td>${fmtDateTime(l.dueTime)}</td>
            <td><span class="badge ${loanBadge(l.status, overdue)}">${escapeHtml(status)}</span></td>
            <td class="lab-notes">${escapeHtml(l.notes || '—')}</td>
            ${isAdmin ? `<td><div class="inv-actions">${l.status === 'Dikembalikan' ? '' : `<button class="btn btn-secondary" data-loan-action="return" data-id="${invAttr(l.id)}">Kembalikan</button>`}<button class="btn btn-secondary inv-del" data-loan-action="delete" data-id="${invAttr(l.id)}">Hapus</button></div></td>` : ''}
        </tr>`;
    }).join('');
    const count = $('#loanCount');
    if (count) count.textContent = `${rows.length} dari ${(stateCache?.loans || []).length} peminjaman`;
    const empty = $('#loanEmpty');
    if (empty) empty.hidden = rows.length > 0;
}

function paintSchedulesTab(isAdmin) {
    const body = $('#labTabBody');
    if (!body) return;
    body.innerHTML = `
        <div class="toolbar lab-toolbar">
            <select class="inv-select" id="schedFilterLab" aria-label="Filter lab">
                <option value="all">Semua Lab</option>
                ${LAB_ROOMS.map((lab) => `<option value="${invAttr(lab)}"${schedFilters.lab === lab ? ' selected' : ''}>${escapeHtml(lab)}</option>`).join('')}
            </select>
            <select class="inv-select" id="schedFilterDay" aria-label="Filter hari">
                <option value="all">Semua Hari</option>
                ${LAB_DAY_LIST.map((day) => `<option value="${day}"${schedFilters.day === day ? ' selected' : ''}>${day}</option>`).join('')}
            </select>
            <span class="spacer"></span>
            <span class="inv-count" id="schedCount"></span>
            ${isAdmin ? '<button class="btn btn-primary" id="btnAddSchedule">+ Tambah Jadwal</button>' : '<span class="lab-readonly-note">Mode baca — hubungi admin untuk perubahan</span>'}
        </div>
        <div class="table-wrap">
            <table class="data-table lab-table">
                <thead><tr><th>Lab</th><th>Hari</th><th>Jam</th><th>Kelas</th><th>Guru</th><th>Mata Pelajaran</th><th>Status</th>${isAdmin ? '<th>Aksi</th>' : ''}</tr></thead>
                <tbody id="schedBody"></tbody>
            </table>
        </div>
        <div class="empty-state" id="schedEmpty" hidden><strong>Tidak ada jadwal</strong><span>Ubah filter lab/hari atau tambah jadwal baru.</span></div>
    `;

    $('#btnAddSchedule')?.addEventListener('click', () => openScheduleModal());
    $('#schedFilterLab')?.addEventListener('change', (e) => { schedFilters.lab = e.target.value; paintScheduleRows(isAdmin); });
    $('#schedFilterDay')?.addEventListener('change', (e) => { schedFilters.day = e.target.value; paintScheduleRows(isAdmin); });
    $('#schedBody')?.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-sched-action]');
        if (!btn || !isAdmin) return;
        const sch = (stateCache?.labSchedules || []).find((x) => x.id === btn.dataset.id);
        if (!sch) return;
        if (btn.dataset.schedAction === 'edit') { openScheduleModal(sch); return; }
        if (!confirm(`Hapus jadwal ${sch.labName} · ${sch.day} ${sch.timeStart}-${sch.timeEnd}?`)) return;
        try {
            const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'delete_lab_schedule', payload: { id: sch.id } }) });
            showToast('Jadwal dihapus', 'success', data.message);
            await refreshLabLoans();
        } catch (err) { showToast('Hapus gagal', 'error', err.message); }
    });

    paintScheduleRows(isAdmin);
}

function schedBadge(status) {
    if (status === 'Berlangsung') return 'badge-warning';
    if (status === 'Selesai') return 'badge-neutral';
    return 'badge-info';
}

function paintScheduleRows(isAdmin) {
    const list = (stateCache?.labSchedules || [])
        .filter((s) => (schedFilters.lab === 'all' || s.labName === schedFilters.lab) && (schedFilters.day === 'all' || s.day === schedFilters.day))
        .sort((a, b) => (LAB_DAY_LIST.indexOf(a.day) - LAB_DAY_LIST.indexOf(b.day)) || a.timeStart.localeCompare(b.timeStart));
    const body = $('#schedBody');
    if (!body) return;
    body.innerHTML = list.map((s) => `<tr>
        <td><span class="inv-code">${escapeHtml(s.labName)}</span></td>
        <td>${escapeHtml(s.day)}</td>
        <td class="sched-time">${escapeHtml(s.timeStart)}–${escapeHtml(s.timeEnd)}</td>
        <td>${escapeHtml(s.className)}</td>
        <td>${escapeHtml(s.teacher || '—')}</td>
        <td>${escapeHtml(s.subject || '—')}</td>
        <td><span class="badge ${schedBadge(s.status)}">${escapeHtml(s.status)}</span></td>
        ${isAdmin ? `<td><div class="inv-actions"><button class="btn btn-secondary" data-sched-action="edit" data-id="${invAttr(s.id)}">Edit</button><button class="btn btn-secondary inv-del" data-sched-action="delete" data-id="${invAttr(s.id)}">Hapus</button></div></td>` : ''}
    </tr>`).join('');
    const count = $('#schedCount');
    if (count) count.textContent = `${list.length} jadwal`;
    const empty = $('#schedEmpty');
    if (empty) empty.hidden = list.length > 0;
}

async function refreshLabLoans() {
    stateCache = null;
    try {
        await fetchState();
        if (currentPage === 'lab_loans') await renderLabLoans();
    } catch (err) { showToast('Gagal memuat data lab', 'error', err.message); }
}

function openLoanModal() {
    const inv = (stateCache?.inventory || []).filter((i) => i.status !== 'Perbaikan');
    if (!inv.length) { showToast('Inventaris kosong', 'warning', 'Tambahkan barang di menu Inventaris dulu.'); return; }
    const dueVal = toLocalInput(new Date(Date.now() + 3 * 86400000));
    openModal(`
        <div class="modal-head">
            <div><h2>Catat Peminjaman</h2><p>Alat praktik dari inventaris sekolah</p></div>
            <button class="icon-btn" onclick="closeModal()" aria-label="Tutup"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 6L6 18M6 6l12 12"></path></svg></button>
        </div>
        <form class="modal-body" id="loanForm">
            <div class="form-grid">
                <label class="field-block full"><span>Barang</span><select name="itemId" required>${inv.map((i) => `<option value="${invAttr(i.id)}">${escapeHtml(i.name)} — ${escapeHtml(i.code)} (stok ${Number(i.qty) || 0})</option>`).join('')}</select></label>
                <label class="field-block"><span>Nama Peminjam</span><input name="borrowerName" required maxlength="60" placeholder="Nama siswa / guru"></label>
                <label class="field-block"><span>Kelas / Jurusan</span><input name="borrowerClass" required maxlength="40" placeholder="XI TJKT 1"></label>
                <label class="field-block"><span>Jumlah</span><input name="qty" type="number" min="1" max="100" value="1" required></label>
                <label class="field-block"><span>Batas Kembali</span><input name="dueTime" type="datetime-local" value="${dueVal}" required></label>
                <label class="field-block full"><span>Catatan</span><textarea name="notes" rows="2" maxlength="300" placeholder="Keperluan praktik (opsional)"></textarea></label>
            </div>
            <div class="modal-foot">
                <button type="button" class="btn btn-secondary" onclick="closeModal()">Batal</button>
                <button type="submit" class="btn btn-primary" id="btnLoanSubmit">Simpan Peminjaman</button>
            </div>
        </form>
    `);
    $('#loanForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = $('#btnLoanSubmit');
        setLoading(btn, true);
        const fd = Object.fromEntries(new FormData(e.target));
        const item = inv.find((i) => i.id === fd.itemId);
        const payload = {
            itemId: fd.itemId,
            itemName: item ? item.name : '',
            qty: Number(fd.qty) || 1,
            borrowerName: fd.borrowerName,
            borrowerClass: fd.borrowerClass,
            dueTime: new Date(fd.dueTime).toISOString(),
            notes: fd.notes
        };
        try {
            const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'add_loan', payload }) });
            showToast('Peminjaman dicatat', 'success', data.message);
            closeModal();
            await refreshLabLoans();
        } catch (err) { showToast('Gagal menyimpan', 'error', err.message); }
        finally { setLoading(btn, false); }
    });
}

function openScheduleModal(sch = null) {
    const isEdit = !!sch;
    const d = sch || { labName: 'Lab TJKT', day: 'Senin', timeStart: '07:00', timeEnd: '09:30', className: '', teacher: '', subject: '', status: 'Terjadwal' };
    const opt = (list, selected) => list.map((v) => `<option value="${invAttr(v)}"${v === selected ? ' selected' : ''}>${escapeHtml(v)}</option>`).join('');
    openModal(`
        <div class="modal-head">
            <div><h2>${isEdit ? 'Edit Jadwal Lab' : 'Tambah Jadwal Lab'}</h2><p>${escapeHtml(d.labName)} · ${escapeHtml(d.day)}</p></div>
            <button class="icon-btn" onclick="closeModal()" aria-label="Tutup"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 6L6 18M6 6l12 12"></path></svg></button>
        </div>
        <form class="modal-body" id="schedForm">
            ${isEdit ? `<input type="hidden" name="id" value="${invAttr(d.id)}">` : ''}
            <div class="form-grid">
                <label class="field-block"><span>Lab</span><select name="labName" required>${opt(LAB_ROOMS, d.labName)}</select></label>
                <label class="field-block"><span>Hari</span><select name="day" required>${opt(LAB_DAY_LIST, d.day)}</select></label>
                <label class="field-block"><span>Jam Mulai</span><input name="timeStart" type="time" value="${invAttr(d.timeStart)}" required></label>
                <label class="field-block"><span>Jam Selesai</span><input name="timeEnd" type="time" value="${invAttr(d.timeEnd)}" required></label>
                <label class="field-block"><span>Kelas</span><input name="className" required maxlength="40" value="${invAttr(d.className)}" placeholder="XI TJKT 1"></label>
                <label class="field-block"><span>Guru</span><input name="teacher" maxlength="60" value="${invAttr(d.teacher)}" placeholder="Nama guru"></label>
                <label class="field-block"><span>Mata Pelajaran</span><input name="subject" maxlength="80" value="${invAttr(d.subject)}" placeholder="Jaringan Dasar"></label>
                <label class="field-block"><span>Status</span><select name="status">${opt(['Terjadwal', 'Berlangsung', 'Selesai'], d.status)}</select></label>
            </div>
            <div class="modal-foot">
                <button type="button" class="btn btn-secondary" onclick="closeModal()">Batal</button>
                <button type="submit" class="btn btn-primary" id="btnSchedSubmit">${isEdit ? 'Simpan Perubahan' : 'Tambah Jadwal'}</button>
            </div>
        </form>
    `);
    $('#schedForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = $('#btnSchedSubmit');
        setLoading(btn, true);
        const payload = Object.fromEntries(new FormData(e.target));
        try {
            const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: isEdit ? 'edit_lab_schedule' : 'add_lab_schedule', payload }) });
            showToast(isEdit ? 'Jadwal diperbarui' : 'Jadwal ditambahkan', 'success', data.message);
            closeModal();
            await refreshLabLoans();
        } catch (err) { showToast('Gagal menyimpan', 'error', err.message); }
        finally { setLoading(btn, false); }
    });
}

async function renderInventory() {
    const state = stateCache || await fetchState();
    const inv = state.inventory || [];
    const isAdmin = canManageAssets();
    const units = inv.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
    const good = inv.filter((item) => item.condition === 'Baik').reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
    const bad = inv.filter((item) => item.condition !== 'Baik').reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
    const out = inv.filter((item) => ['Dipinjam', 'Terpasang'].includes(item.status)).reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
    const locations = [...new Set([...INV_LOCATIONS, ...inv.map((item) => item.location).filter(Boolean)])].sort((a, b) => a.localeCompare(b, 'id'));
    const opt = (list, selected, allLabel) => (allLabel ? `<option value="all">${allLabel}</option>` : '') + list.map((value) => `<option value="${invAttr(value)}" ${value === selected ? 'selected' : ''}>${escapeHtml(value)}</option>`).join('');

    els.view.innerHTML = `
        <div class="section-head inv-head">
            <div><h2>Inventaris Barang</h2><p>Pendataan aset, kondisi, dan peminjaman barang lab SMK</p></div>
            <div class="head-actions">
                <span class="badge ${isAdmin ? 'badge-info' : 'badge-neutral'}">${isAdmin ? `${currentUser?.role === 'tu' ? 'Staf TU' : 'Admin'} · akses penuh` : 'Guru · read-only'}</span>
                ${isAdmin ? '<button class="btn btn-secondary" id="btnImportInv">Impor dari AP</button>' : ''}
                <button class="btn btn-secondary" id="btnExportInv">Export CSV</button>
                ${isAdmin ? '<button class="btn btn-primary" id="btnAddInv">+ Tambah Barang</button>' : ''}
            </div>
        </div>

        <div class="inv-kpi">
            <div class="stat-card">
                <div class="stat-top"><span>Total Item / Unit</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 7h16v13H4z"></path><path d="M4 7l2-3h12l2 3"></path><path d="M9 12h6"></path></svg></div>
                <strong class="stat-value">${units}</strong><span class="stat-foot">${inv.length} jenis barang</span>
            </div>
            <div class="stat-card stat-success">
                <div class="stat-top"><span>Kondisi Baik</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20 6L9 17l-5-5"></path></svg></div>
                <strong class="stat-value">${good}</strong><span class="stat-foot">unit siap pakai</span>
            </div>
            <div class="stat-card stat-danger">
                <div class="stat-top"><span>Perlu Perbaikan / Rusak</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 9v4M12 17h.01"></path><path d="M10.3 3.9L2.5 18a2 2 0 001.8 3h15.4a2 2 0 001.8-3L13.7 3.9a2 2 0 00-3.4 0z"></path></svg></div>
                <strong class="stat-value">${bad}</strong><span class="stat-foot">unit perlu tindakan</span>
            </div>
            <div class="stat-card stat-warning">
                <div class="stat-top"><span>Dipinjam / Terpasang</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M16 3h5v5"></path><path d="M21 3l-7 7"></path><path d="M8 21H3v-5"></path><path d="M3 21l7-7"></path><path d="M16 21h5v-5"></path><path d="M21 21l-7-7"></path><path d="M8 3H3v5"></path><path d="M3 3l7 7"></path></svg></div>
                <strong class="stat-value">${out}</strong><span class="stat-foot">unit di lapangan / dipinjam</span>
            </div>
        </div>

        <div class="toolbar inv-toolbar">
            <div class="search-box">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-4-4"></path></svg>
                <input id="invSearch" type="search" placeholder="Cari kode, nama, merk, SN, atau peminjam..." value="${invAttr(invFilters.q)}">
            </div>
            <select class="inv-select" id="invFilterCategory" aria-label="Filter kategori">${opt(INV_CATEGORIES, invFilters.category, 'Semua Kategori')}</select>
            <select class="inv-select" id="invFilterLocation" aria-label="Filter lokasi">${opt(locations, invFilters.location, 'Semua Lokasi')}</select>
            <select class="inv-select" id="invFilterCondition" aria-label="Filter kondisi">${opt(INV_CONDITIONS, invFilters.condition, 'Semua Kondisi')}</select>
            <select class="inv-select" id="invFilterStatus" aria-label="Filter status">${opt(INV_STATUSES, invFilters.status, 'Semua Status')}</select>
            <button class="btn btn-secondary" id="btnResetInv">Reset</button>
            <span class="spacer"></span>
            <span class="inv-count" id="invCount"></span>
        </div>

        <div class="table-wrap">
            <table class="data-table inv-table">
                <thead><tr>
                    <th>Kode</th><th>Nama Barang</th><th class="inv-col-cat">Kategori</th><th>Lokasi</th><th>Qty</th><th>Kondisi</th><th>Status</th><th class="inv-col-pic">PIC</th>${isAdmin ? '<th>Aksi</th>' : ''}
                </tr></thead>
                <tbody id="invTableBody"></tbody>
            </table>
        </div>
        <div class="empty-state" id="invEmpty" hidden><strong>Tidak ada barang</strong><span>Ubah filter atau tambah barang baru.</span></div>
    `;

    bindInventoryEvents(isAdmin);
    paintInventoryTable();
}

function paintInventoryTable() {
    const state = stateCache;
    if (!state) return;
    const isAdmin = canManageAssets();
    const rows = invFiltered();
    const body = $('#invTableBody');
    if (!body) return;
    body.innerHTML = rows.map((item) => `
        <tr>
            <td><span class="inv-code">${escapeHtml(item.code)}</span></td>
            <td><div class="inv-name"><strong>${escapeHtml(item.name)}</strong><span>${escapeHtml([item.brand, item.serialNumber].filter(Boolean).join(' · ') || '—')}</span></div></td>
            <td class="inv-col-cat">${escapeHtml(item.category)}</td>
            <td><span class="inv-loc">${escapeHtml(item.location || '—')}</span></td>
            <td class="inv-qty"><strong>${Number(item.qty) || 0}</strong> <span>${escapeHtml(item.unit)}</span></td>
            <td><span class="badge ${invBadgeClass(item.condition, 'condition')}">${escapeHtml(item.condition)}</span></td>
            <td>${isAdmin
                ? `<select class="inv-status-select" data-inv-status="${invAttr(item.id)}" aria-label="Ubah status ${invAttr(item.name)}">${INV_STATUSES.map((status) => `<option value="${status}" ${status === item.status ? 'selected' : ''}>${status}</option>`).join('')}</select>`
                : `<span class="badge ${invBadgeClass(item.status, 'status')}">${escapeHtml(item.status)}</span>`}</td>
            <td class="inv-col-pic">${escapeHtml(item.pic || '—')}</td>
            ${isAdmin ? `<td><div class="inv-actions"><button class="btn btn-secondary" data-inv-action="edit" data-id="${invAttr(item.id)}">Edit</button><button class="btn btn-secondary inv-del" data-inv-action="delete" data-id="${invAttr(item.id)}">Hapus</button></div></td>` : ''}
        </tr>
    `).join('');
    const count = $('#invCount');
    if (count) count.textContent = `${rows.length} dari ${(state.inventory || []).length} barang`;
    const empty = $('#invEmpty');
    if (empty) empty.hidden = rows.length > 0;
}

function bindInventoryEvents(isAdmin) {
    const paint = debounce(paintInventoryTable, 120);
    $('#invSearch')?.addEventListener('input', (e) => { invFilters.q = e.target.value; paint(); });
    $('#invFilterCategory')?.addEventListener('change', (e) => { invFilters.category = e.target.value; paint(); });
    $('#invFilterLocation')?.addEventListener('change', (e) => { invFilters.location = e.target.value; paint(); });
    $('#invFilterCondition')?.addEventListener('change', (e) => { invFilters.condition = e.target.value; paint(); });
    $('#invFilterStatus')?.addEventListener('change', (e) => { invFilters.status = e.target.value; paint(); });
    $('#btnResetInv')?.addEventListener('click', () => {
        invFilters = { q: '', category: 'all', location: 'all', condition: 'all', status: 'all' };
        renderInventory();
    });
    $('#btnAddInv')?.addEventListener('click', () => openInventoryModal());
    $('#btnExportInv')?.addEventListener('click', exportInventoryCSV);
    $('#btnImportInv')?.addEventListener('click', importInventoryFromAP);

    $('#invTableBody')?.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-inv-action]');
        if (!btn || !isAdmin) return;
        const item = (stateCache?.inventory || []).find((x) => x.id === btn.dataset.id);
        if (!item) return;
        if (btn.dataset.invAction === 'edit') { openInventoryModal(item); return; }
        if (!confirm(`Hapus ${item.name} (${item.code})?`)) return;
        try {
            const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'delete_inventory', payload: { id: item.id } }) });
            showToast('Barang dihapus', 'success', data.message);
            await refreshInventory();
        } catch (err) { showToast('Hapus gagal', 'error', err.message); }
    });

    $('#invTableBody')?.addEventListener('change', async (e) => {
        const sel = e.target.closest('[data-inv-status]');
        if (!sel || !isAdmin) return;
        const item = (stateCache?.inventory || []).find((x) => x.id === sel.dataset.invStatus);
        const previous = item?.status;
        try {
            const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'update_inventory_status', payload: { id: sel.dataset.invStatus, status: sel.value } }) });
            showToast('Status diperbarui', 'success', data.message);
            stateCache = null;
            await fetchState();
            paintInventoryTable();
        } catch (err) {
            showToast('Gagal ubah status', 'error', err.message);
            if (previous) sel.value = previous;
        }
    });
}

async function refreshInventory() {
    stateCache = null;
    try {
        await fetchState();
        if (currentPage === 'inventory') await renderInventory();
    } catch (err) { showToast('Gagal memuat inventaris', 'error', err.message); }
}

function openInventoryModal(item = null) {
    const isEdit = !!item;
    const d = item || {
        code: '', name: '', category: 'Perangkat Jaringan', brand: '', serialNumber: '', qty: 1, unit: 'Unit',
        location: '', condition: 'Baik', status: 'Tersedia', pic: '', acquiredAt: new Date().toISOString().slice(0, 10), notes: ''
    };
    const opt = (list, selected) => list.map((value) => `<option value="${invAttr(value)}" ${value === selected ? 'selected' : ''}>${escapeHtml(value)}</option>`).join('');
    openModal(`
        <div class="modal-head">
            <div><h2 id="modalTitle">${isEdit ? 'Edit Barang' : 'Tambah Barang'}</h2><p>${isEdit ? escapeHtml(d.code) : 'Kode kosong = dibuat otomatis oleh server'}</p></div>
            <button class="icon-btn" onclick="closeModal()" aria-label="Tutup"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 6L6 18M6 6l12 12"></path></svg></button>
        </div>
        <form class="modal-body" id="invForm">
            ${isEdit ? `<input type="hidden" name="id" value="${invAttr(d.id)}">` : ''}
            <div class="form-grid">
                <label class="field-block"><span>Kode Barang</span><input name="code" value="${invAttr(d.code)}" placeholder="INV-TJKT-001 (kosong = otomatis)"></label>
                <label class="field-block"><span>Nama Barang</span><input name="name" required value="${invAttr(d.name)}" placeholder="Contoh: Switch PoE 24-Port"></label>
                <label class="field-block"><span>Kategori</span><select name="category">${opt(INV_CATEGORIES, d.category)}</select></label>
                <label class="field-block"><span>Merk / Tipe</span><input name="brand" value="${invAttr(d.brand)}" placeholder="MikroTik cAP ac"></label>
                <label class="field-block"><span>Serial / MAC (opsional)</span><input name="serialNumber" value="${invAttr(d.serialNumber)}" placeholder="SN atau AA:BB:CC:DD:EE:FF"></label>
                <label class="field-block"><span>Jumlah</span><input name="qty" type="number" min="0" max="100000" required value="${Number(d.qty) || 0}"></label>
                <label class="field-block"><span>Satuan</span><select name="unit">${opt(INV_UNITS, d.unit)}</select></label>
                <label class="field-block"><span>Lokasi / Lab</span><input name="location" required maxlength="60" value="${invAttr(d.location)}" placeholder="Contoh: Lab TJKT / Ruang Guru"></label>
                <label class="field-block"><span>Kondisi</span><select name="condition">${opt(INV_CONDITIONS, d.condition)}</select></label>
                <label class="field-block"><span>Status</span><select name="status">${opt(INV_STATUSES, d.status)}</select></label>
                <label class="field-block"><span>Penanggung Jawab / Peminjam</span><input name="pic" value="${invAttr(d.pic)}" placeholder="Nama guru / siswa"></label>
                <label class="field-block"><span>Tanggal Masuk</span><input name="acquiredAt" type="date" value="${invAttr(d.acquiredAt)}"></label>
                <label class="field-block full"><span>Catatan</span><textarea name="notes" rows="2" maxlength="300" placeholder="Opsional">${escapeHtml(d.notes)}</textarea></label>
            </div>
            <div class="modal-foot">
                <button type="button" class="btn btn-secondary" onclick="closeModal()">Batal</button>
                <button type="submit" class="btn btn-primary" id="btnInvSubmit">${isEdit ? 'Simpan Perubahan' : 'Tambah Barang'}</button>
            </div>
        </form>
    `);
    $('#invForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = $('#btnInvSubmit');
        setLoading(btn, true);
        const payload = Object.fromEntries(new FormData(e.target));
        payload.qty = Number(payload.qty);
        if (isEdit) payload.id = d.id;
        try {
            const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: isEdit ? 'edit_inventory' : 'add_inventory', payload }) });
            showToast(isEdit ? 'Barang diperbarui' : 'Barang ditambahkan', 'success', data.message);
            closeModal();
            await refreshInventory();
        } catch (err) { showToast('Gagal menyimpan', 'error', err.message); }
        finally { setLoading(btn, false); }
    });
}

async function importInventoryFromAP() {
    if (!confirm('Impor semua Access Point yang belum ada di inventaris? Duplikat berdasarkan nama/MAC akan dilewati.')) return;
    try {
        const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'import_inventory_from_ap', payload: {} }) });
        showToast('Impor selesai', 'success', data.message);
        await refreshInventory();
    } catch (err) { showToast('Impor gagal', 'error', err.message); }
}

function exportInventoryCSV() {
    const rows = invFiltered();
    if (!rows.length) { showToast('Export kosong', 'warning', 'Tidak ada barang pada filter aktif.'); return; }
    const headers = ['Kode', 'Nama Barang', 'Kategori', 'Merk/Tipe', 'Serial/MAC', 'Qty', 'Satuan', 'Lokasi', 'Kondisi', 'Status', 'PIC/Peminjam', 'Tanggal Masuk', 'Catatan', 'Diperbarui'];
    const cell = (value) => {
        let text = String(value == null ? '' : value);
        if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
        return `"${text.replace(/"/g, '""')}"`;
    };
    const lines = [headers, ...rows.map((item) => [item.code, item.name, item.category, item.brand, item.serialNumber, item.qty, item.unit, item.location, item.condition, item.status, item.pic, item.acquiredAt, item.notes, item.updatedAt])];
    const csv = '\uFEFF' + lines.map((line) => line.map(cell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inventaris-smk-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast('Export CSV', 'success', `${rows.length} baris diunduh.`);
}

/* -------------------------------------------------------------------------
   Helpers
   ---------------------------------------------------------------------- */

function debounce(fn, ms) {
    let t; return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

/* -------------------------------------------------------------------------
   Init
   ---------------------------------------------------------------------- */

function cacheElements() {
    els.loginView = $('#loginView');
    els.appView = $('#appView');
    els.loginForm = $('#loginForm');
    els.loginError = $('#loginError');
    els.loginUsername = $('#loginUsername');
    els.loginPassword = $('#loginPassword');
    els.loginBtn = $('#loginBtn');
    els.sidebar = $('#sidebar');
    els.navItems = $$('.nav-item');
    els.view = $('#view');
    els.pageTitle = $('#pageTitle');
    els.pageSubtitle = $('#pageSubtitle');
    els.modeBadge = $('#modeBadge');
    els.themeBtn = $('#themeBtn');
    els.roleBadge = $('#roleBadge');
    els.userName = $('#userName');
    els.userRole = $('#userRole');
    els.userAvatar = $('#userAvatar');
    els.logoutBtn = $('#logoutBtn');
    els.menuBtn = $('#menuBtn');
    els.sidebarBackdrop = $('#sidebarBackdrop');
    els.netDot = $('#netDot');
    els.netLabel = $('#netLabel');
    els.netModeLabel = $('#netModeLabel');
    els.navApCount = $('#navApCount');
    els.navInvCount = $('#navInvCount');
    els.navBlockCount = $('#navBlockCount');
    els.navExamDot = $('#navExamDot');
    els.toastHost = $('#toastHost');
    els.modalHost = $('#modalHost');
    els.demoCredBtns = $$('.demo-cred');
}

function bindEvents() {
    // Login form
    els.loginForm?.addEventListener('submit', async e => {
        e.preventDefault();
        els.loginError.textContent = '';
        setLoading(els.loginBtn, true);
        try {
            await doLogin(els.loginUsername.value, els.loginPassword.value);
            showApp(true);
        } catch (err) {
            els.loginError.textContent = err.message;
        } finally { setLoading(els.loginBtn, false); }
    });

    // Demo cred buttons
    els.demoCredBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            els.loginUsername.value = btn.dataset.user;
            els.loginPassword.value = btn.dataset.pass;
        });
    });

    // Logout
    els.logoutBtn?.addEventListener('click', doLogout);

    // Theme toggle
    els.themeBtn?.addEventListener('click', toggleTheme);

    // Sidebar nav
    els.navItems.forEach(btn => {
        btn.addEventListener('click', () => navigate(btn.dataset.page));
    });

    // Mobile menu
    els.menuBtn?.addEventListener('click', () => {
        els.sidebar.classList.toggle('open');
        els.sidebarBackdrop.hidden = !els.sidebar.classList.contains('open');
    });
    els.sidebarBackdrop?.addEventListener('click', closeSidebar);

    // Keyboard shortcuts
    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape') return;
        if (els.modalHost.children.length) { closeModal(); return; }
        if (currentPage === 'aps' && mapMode !== 'view') { mapMode = 'view'; renderAPs(); }
    });
}

async function renderBlockWeb() {
    const state = await fetchState();
    updateGlobalUI(state);
    renderBlockWebContent(state);
}

function renderBlockWebContent(state) {
    const isAdmin = currentUser.role === 'admin';
    const list = state.webBlocks || [];
    const active = list.filter(w => w.enabled).length;

    els.view.innerHTML = `
        <div class="section-head">
            <div>
                <h2>Block Web</h2>
                <p>Blokir situs web lewat Layer7 firewall MikroTik — tempel URL, regexp siap pakai</p>
            </div>
            <div class="head-actions">
                <span class="badge badge-success">${active} aktif</span>
                <span class="badge badge-neutral">${list.length} total</span>
                ${isAdmin ? '<button class="btn btn-ghost btn-sm" id="btnExportBlock">Ekspor .rsc</button>' : ''}
            </div>
        </div>

        ${isAdmin ? `
        <section class="surface" style="margin-bottom:12px;">
            <div class="panel-head"><h3>Blokir Situs Baru</h3></div>
            <div class="panel-pad">
                <form id="blockForm" class="form-stack" autocomplete="off">
                    <label class="field-block">
                        <span>URL / Domain</span>
                        <input type="text" id="blockUrl" placeholder="facebook.com atau https://www.youtube.com/watch?v=..." required>
                        <small>Otomatis dinormalisasi jadi domain bersih.</small>
                    </label>
                    <label class="field-block">
                        <span>Keterangan (opsional)</span>
                        <input type="text" id="blockNote" maxlength="100" placeholder="Contoh: sosial media, diblokir saat jam belajar">
                    </label>
                    <button type="submit" class="btn btn-primary" id="btnAddBlock">Tambah / Blokir</button>
                </form>
            </div>
        </section>` : ''}

        <section class="surface">
            <div class="panel-head"><h3>Daftar Situs Terblokir</h3><span class="muted">${list.length} entri</span></div>
            <div class="panel-pad">
                ${list.length ? `
                <div class="table-wrap">
                    <table class="data-table">
                        <thead>
                            <tr>
                                <th>Domain</th>
                                <th>Keterangan</th>
                                <th>Regexp Layer7</th>
                                <th>Ditambahkan</th>
                                <th>Status</th>
                                ${isAdmin ? '<th>Aksi</th>' : ''}
                            </tr>
                        </thead>
                        <tbody>
                            ${list.map(w => `
                            <tr>
                                <td class="strong">${escapeHtml(w.domain)}</td>
                                <td>${escapeHtml(w.note || '—')}</td>
                                <td class="mono" style="font-size:0.7rem;">${escapeHtml(w.regexp)}</td>
                                <td>${formatDate(w.createdAt)}</td>
                                <td><span class="badge ${w.enabled ? 'badge-success' : 'badge-neutral'}">${w.enabled ? 'Aktif' : 'Nonaktif'}</span></td>
                                ${isAdmin ? `<td class="actions-cell">
                                    <button class="btn btn-sm btn-ghost" data-copy="${escapeHtml(w.regexp)}">Salin</button>
                                    <button class="btn btn-sm btn-ghost" data-toggle="${w.id}">${w.enabled ? 'Matikan' : 'Aktifkan'}</button>
                                    <button class="btn btn-sm btn-ghost" data-remove="${w.id}">Hapus</button>
                                </td>` : ''}
                            </tr>`).join('')}
                        </tbody>
                    </table>
                </div>` : '<div class="empty-state"><strong>Belum ada situs diblokir</strong><span>Tambahkan URL di form atas.</span></div>'}
            </div>
        </section>
    `;

    $('#blockForm')?.addEventListener('submit', doAddWebBlock);
    $('#btnExportBlock')?.addEventListener('click', doExportWebBlocks);
    $$('[data-toggle]').forEach(b => b.addEventListener('click', () => doToggleWebBlock(b.dataset.toggle)));
    $$('[data-remove]').forEach(b => b.addEventListener('click', () => doRemoveWebBlock(b.dataset.remove)));
    $$('[data-copy]').forEach(b => b.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(b.dataset.copy); showToast('Regexp disalin', 'success', b.dataset.copy); }
        catch (e) { showToast('Gagal menyalin', 'error', 'Browser menolak akses clipboard.'); }
    }));
}

async function doAddWebBlock(e) {
    e.preventDefault();
    const btn = $('#btnAddBlock');
    const url = $('#blockUrl').value.trim();
    const note = $('#blockNote').value.trim();
    if (!url) { showToast('URL kosong', 'error', 'Isi URL atau domain dulu.'); return; }
    setLoading(btn, true);
    try {
        const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'add_web_block', payload: { url, note } }) });
        showToast('Situs diblokir', 'success', data.message);
        renderBlockWeb();
    } catch (err) {
        showToast('Gagal memblokir', 'error', err.message);
    } finally { setLoading(btn, false); }
}

async function doToggleWebBlock(id) {
    try {
        const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'toggle_web_block', payload: { id } }) });
        showToast('Status diubah', 'success', data.message);
        renderBlockWeb();
    } catch (err) { showToast('Gagal mengubah status', 'error', err.message); }
}

async function doRemoveWebBlock(id) {
    if (!confirm('Hapus domain ini dari daftar blokir?')) return;
    try {
        const data = await apiFetch('/api/action', { method: 'POST', body: JSON.stringify({ action: 'remove_web_block', payload: { id } }) });
        showToast('Blokir dihapus', 'success', data.message);
        renderBlockWeb();
    } catch (err) { showToast('Gagal menghapus', 'error', err.message); }
}

function doExportWebBlocks() {
    const list = (stateCache?.webBlocks || []).filter(w => w.enabled);
    if (!list.length) { showToast('Tidak ada data', 'error', 'Aktifkan minimal satu domain dulu.'); return; }
    const lines = [
        '# Block Web — dibuat ' + new Date().toLocaleString('id-ID'),
        '# Tempel ke terminal MikroTik (WinBox > New Terminal)',
        '/ip firewall layer7-protocol'
    ];
    list.forEach(w => lines.push(`add name=${w.name} regexp="${w.regexp}" comment="${w.note || 'block web'}"`));
    lines.push('', '/ip firewall filter');
    list.forEach(w => lines.push(`add chain=forward protocol=tcp dst-port=80,443 layer7-protocol=${w.name} action=reject reject-with=tcp-reset comment="block ${w.domain}"`));
    const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'block-web.rsc';
    a.click();
    URL.revokeObjectURL(a.href);
    showToast('Ekspor selesai', 'success', list.length + ' domain siap ditempel ke MikroTik.');
}

async function init() {
    cacheElements();
    bindEvents();
    initTheme();

    const loggedIn = await checkSession();
    if (loggedIn) {
        showApp(true);
    } else {
        showApp(false);
    }
}

// Expose globals for floorplan.js compatibility
window.openAddAPModal = openAddAPModal;
window.openEditAPModal = openEditAPModal;
window.deleteAP = doDeleteAP;

document.addEventListener('DOMContentLoaded', init);