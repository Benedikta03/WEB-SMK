// Configuration
const API_CONFIG = {
    mikrotik: {
        ip: '192.168.1.1',
        token: 'YOUR_MIKROTIK_TOKEN',
        port: 8728
    },
    unifi: {
        ip: '192.168.1.10',
        username: 'admin',
        password: 'YOUR_UNIFI_PASSWORD',
        port: 8443
    }
};

const POSITIONS_KEY = 'apFloorPlanPositions';
const THEME_KEY = 'apTheme';

// AP configurations (seeded demo list)
let apList = [
    { name: 'Lantai 1 - Lobby', location: 'Main Building', ip: '192.168.1.100', mac: '00:1A:2B:3C:4D:5E', site: 'Main' },
    { name: 'Lantai 2 - Kelas', location: 'Main Building', ip: '192.168.1.101', mac: '00:1A:2B:3C:4D:5F', site: 'Main' },
    { name: 'Lab Computer', location: 'Building A', ip: '192.168.1.102', mac: '00:1A:2B:3C:4D:60', site: 'Building A' },
    { name: 'Library', location: 'Main Building', ip: '192.168.1.103', mac: '00:1A:2B:3C:4D:61', site: 'Main' },
    { name: 'Canteen', location: 'Ground Floor', ip: '192.168.1.104', mac: '00:1A:2B:3C:4D:62', site: 'Ground Floor' },
    { name: 'Admin Office', location: 'Service Building', ip: '192.168.1.105', mac: '00:1A:2B:3C:4D:63', site: 'Service Building' },
    { name: 'Staff Room', location: 'Staff Building', ip: '192.168.1.106', mac: '00:1A:2B:3C:4D:64', site: 'Staff Building' },
    { name: 'Garage', location: 'Back Area', ip: '192.168.1.107', mac: '00:1A:2B:3C:4D:65', site: 'Back Area' }
];

// floorplan.js reads window.apList — live binding, never a stale copy
Object.defineProperty(window, 'apList', { get: () => apList });

let pollingInterval = null;
let currentFilter = 'all';
let addAPPos = { x: 0.5, y: 0.5 };
let addAPOpen = false;
let editingIP = null;
let editAPOpen = false;
let apOverrides = {};

document.addEventListener('DOMContentLoaded', function() {
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
    loadCustomAPs();
    loadAPOverrides();
    initFilterChips();
    initAddAPForm();
    initEditAPForm();
    loadStatus();
    startPolling();
});

/* --------------------------------------------------------------- theme */

function applyTheme(theme) {
    const dark = theme === 'dark';
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';

    try {
        localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light');
    } catch (error) {
        console.error('Failed to save theme:', error);
    }

    const btn = document.getElementById('themeToggleBtn');
    if (btn) {
        btn.setAttribute('aria-pressed', String(dark));
        btn.title = dark ? 'Aktifkan light mode' : 'Aktifkan dark mode';
    }

    const label = document.getElementById('themeToggleLabel');
    if (label) label.textContent = dark ? 'Light' : 'Dark';
}

function toggleDarkMode() {
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
}

/* ---------------------------------------------------------- custom APs */

function loadCustomAPs() {
    try {
        const stored = JSON.parse(localStorage.getItem('customAPList') || '[]');
        if (!Array.isArray(stored)) return;
        stored.forEach(ap => {
            if (!ap || !ap.ip || apList.some(a => a.ip === ap.ip)) return;
            apList.push({ ...ap, custom: true, status: ap.status || 'offline' });
        });
    } catch (error) {
        console.error('Failed to load custom APs:', error);
    }
}

function saveCustomAPs() {
    try {
        const customs = apList.filter(a => a.custom).map(a => ({
            name: a.name,
            location: a.location,
            ip: a.ip,
            mac: a.mac || '',
            site: a.site || '',
            status: a.status || 'offline'
        }));
        localStorage.setItem('customAPList', JSON.stringify(customs));
    } catch (error) {
        console.error('Failed to save custom APs:', error);
    }
}

/* -------------------------------------------------------- AP overrides */
// AP dari API tidak bisa diubah di server, jadi field yang diedit disimpan
// sebagai override lokal per IP lalu diterapkan ulang setelah tiap polling.

const OVERRIDES_KEY = 'apOverrides';
const EDITABLE_FIELDS = ['name', 'location', 'site', 'mac'];

function loadAPOverrides() {
    try {
        const raw = JSON.parse(localStorage.getItem(OVERRIDES_KEY) || '{}');
        apOverrides = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    } catch (error) {
        console.error('Failed to load AP overrides:', error);
        apOverrides = {};
    }
    apList.forEach(applyOverride);
}

function saveAPOverrides() {
    try {
        localStorage.setItem(OVERRIDES_KEY, JSON.stringify(apOverrides));
    } catch (error) {
        console.error('Failed to save AP overrides:', error);
    }
}

function applyOverride(ap) {
    const override = apOverrides[ap.ip];
    if (!override) return ap;
    EDITABLE_FIELDS.forEach(key => {
        if (override[key] != null) ap[key] = override[key];
    });
    return ap;
}

function applyAPOverrides(list) {
    list.forEach(applyOverride);
    return list;
}

function findAP(ip) {
    return apList.find(a => a.ip === ip);
}

/* ----------------------------------------------------------- validation */

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const MAC_RE = /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/;

function isValidIPv4(ip) {
    const m = IPV4_RE.exec(String(ip).trim());
    if (!m) return false;
    return m.slice(1).every(part => Number(part) <= 255);
}

function escapeHtml(value) {
    const div = document.createElement('div');
    div.textContent = value == null ? '' : String(value);
    return div.innerHTML;
}

/* ------------------------------------------------------------- filters */

function initFilterChips() {
    const chips = document.querySelectorAll('.chip');
    chips.forEach(chip => {
        chip.addEventListener('click', () => {
            chips.forEach(c => c.classList.remove('chip-active'));
            chip.classList.add('chip-active');
            currentFilter = chip.dataset.filter;
            filterAPCards();
        });
    });
}

function filterAPCards() {
    document.querySelectorAll('.ap-card:not(.skeleton)').forEach(card => {
        if (currentFilter === 'all' || card.classList.contains(currentFilter)) {
            card.style.display = '';
            card.style.animation = 'cardEnter 0.3s ease forwards';
        } else {
            card.style.display = 'none';
        }
    });
}

/* --------------------------------------------------------- load / merge */

async function loadStatus() {
    try {
        const response = await fetch('api/check_status.php');
        const data = await response.json();

        if (data.success && Array.isArray(data.aps)) {
            // Merge: API owns its APs, localStorage-only APs survive untouched.
            const customs = apList.filter(a => a.custom);
            const merged = data.aps.map(remote => {
                const local = customs.find(c => c.ip === remote.ip);
                return local
                    ? { ...remote, custom: true, status: remote.status || local.status || 'offline' }
                    : remote;
            });
            customs.forEach(c => {
                if (!merged.some(a => a.ip === c.ip)) merged.push(c);
            });
            applyAPOverrides(merged);
            apList = merged;
            saveCustomAPs();
            updateSystemStatus('online');
        } else {
            updateSystemStatus('offline');
            console.error('Failed to load status:', data.message);
        }
    } catch (error) {
        updateSystemStatus('offline');
        console.error('API Error:', error);
    }

    updateUI();
    syncFloorPlan();

    const updateValue = document.querySelector('.update-value');
    if (updateValue) updateValue.textContent = new Date().toLocaleTimeString('id-ID');
}

function syncFloorPlan() {
    if (window.floorPlan && typeof window.floorPlan.syncMarkersWithAPList === 'function') {
        window.floorPlan.syncMarkersWithAPList();
    }
}

/* ------------------------------------------------------------------ UI */

function updateUI() {
    const grid = document.getElementById('apGrid');
    grid.innerHTML = '';

    apList.forEach((ap, index) => {
        const status = ap.status || 'offline';
        const ipClass = status === 'online' ? 'online' : status;

        const card = document.createElement('div');
        card.className = `ap-card ${status}`;
        card.style.animationDelay = `${index * 0.05}s`;

        const actions = ap.custom
            ? `<button class="action-btn delete-btn" onclick="deleteAP('${ap.ip}')" title="Hapus AP kustom">Hapus</button>`
            : `<button class="action-btn discover-btn" onclick="discoverAP('${ap.ip}')">Discover</button>
               <button class="action-btn reboot-btn" onclick="rebootAP('${ap.ip}')">Reboot</button>`;

        card.innerHTML = `
            <div class="card-header">
                <div class="indicator ${status}"></div>
                <div>
                    <div class="ap-name">${escapeHtml(ap.name)}${ap.custom ? '<span class="tag-custom">Custom</span>' : ''}</div>
                    <div class="ap-location">${escapeHtml(ap.location || '-')}</div>
                </div>
            </div>
            <div class="info-row">
                <span class="info-label">IP Address:</span>
                <span class="info-value ${ipClass}">${escapeHtml(ap.ip)}</span>
            </div>
            <div class="info-row">
                <span class="info-label">MAC Address:</span>
                <span class="info-value">${escapeHtml(ap.mac || '-')}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Site:</span>
                <span class="info-value">${escapeHtml(ap.site || '-')}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Status:</span>
                <span class="info-value ${status}">${formatStatus(status)}</span>
            </div>
            <div class="action-buttons">${actions}</div>
        `;

        grid.appendChild(card);
    });

    filterAPCards();
}

function formatStatus(status) {
    return { online: 'Online', offline: 'Offline', maintenance: 'Maintenance' }[status] || 'Unknown';
}

/* --------------------------------------------------------------- status */

async function checkAPStatus(ip) {
    try {
        const response = await fetch('api/mikrotik_check.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ip: ip })
        });

        const data = await response.json();
        if (data.success) {
            const ap = findAP(ip);
            if (ap) {
                ap.status = data.status;
                ap.responseTime = data.responseTime;
                if (ap.custom) saveCustomAPs();
                syncFloorPlan();
            }
            return data;
        }
    } catch (error) {
        console.error('MikroTik API Error:', error);
        const ap = findAP(ip);
        if (ap) {
            ap.status = 'offline';
            if (ap.custom) saveCustomAPs();
            syncFloorPlan();
        }
    }
    return { success: false, status: 'offline' };
}

async function refreshStatus() {
    const btn = document.getElementById('refreshBtn');
    const btnText = btn.querySelector('span:not(.btn-icon):not(.btn-shine)');
    btn.disabled = true;
    if (btnText) btnText.textContent = 'Refreshing...';

    await loadStatus();

    btn.disabled = false;
    if (btnText) btnText.textContent = 'Refresh Status';
}

async function scanAllAPs() {
    const btn = document.getElementById('scanBtn');
    const btnText = btn.querySelector('span:not(.btn-icon):not(.btn-shine)');
    btn.disabled = true;
    if (btnText) btnText.textContent = 'Scanning...';

    for (const ap of [...apList]) {
        await checkAPStatus(ap.ip);
    }

    updateUI();
    syncFloorPlan();
    btn.disabled = false;
    if (btnText) btnText.textContent = 'Scan All APs';
}

async function discoverAP(ip) {
    try {
        const response = await fetch('api/discover.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ip: ip })
        });
        const data = await response.json();
        alert(data.success ? `AP Diagnosis:\n\n${data.message}` : 'Failed to discover AP:\n' + data.message);
    } catch (error) {
        alert('Error during AP discovery:\n' + error.message);
    }
}

async function rebootAP(ip) {
    if (!confirm(`Are you sure you want to reboot AP at ${ip}?`)) return;
    try {
        const response = await fetch('api/reboot.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ip: ip })
        });
        const data = await response.json();
        alert(data.success ? `AP Reboot Command Sent!\n\nExpected behavior: ${data.message}` : 'Failed to reboot AP:\n' + data.message);
    } catch (error) {
        alert('Error during AP reboot:\n' + error.message);
    }
}

function deleteAP(ip) {
    const ap = findAP(ip);
    if (!ap || !ap.custom) return;
    if (!confirm(`Hapus AP "${ap.name}" (${ip}) dari daftar dan denah?`)) return;

    apList = apList.filter(a => a.ip !== ip);
    saveCustomAPs();
    if (window.floorPlan) window.floorPlan.clearSavedPosition(ip);
    updateUI();
    syncFloorPlan();
    if (window.floorPlan) window.floorPlan.showNotification(`AP "${ap.name}" dihapus`);
}

/* ------------------------------------------------------------ add AP */

function startAddAP() {
    if (window.floorPlan) {
        window.floorPlan.startAddAPMode();
    }
}

function openAddAPModal(xRatio, yRatio) {
    addAPPos = { x: xRatio, y: yRatio };
    const modal = document.getElementById('addAPModal');
    const form = document.getElementById('addAPForm');
    const ipInput = document.getElementById('apIpInput');

    form.reset();
    clearIPError();
    document.getElementById('addAPPosition').textContent =
        `Posisi denah: ${Math.round(xRatio * 100)}%, ${Math.round(yRatio * 100)}%`;

    modal.hidden = false;
    document.body.classList.add('modal-open');
    addAPOpen = true;
    setTimeout(() => ipInput.focus(), 30);
}

function closeAddAPModal() {
    const modal = document.getElementById('addAPModal');
    modal.hidden = true;
    document.body.classList.remove('modal-open');
    addAPOpen = false;
    if (window.floorPlan) window.floorPlan.exitAddAPMode();
}

function clearIPError() {
    const ipInput = document.getElementById('apIpInput');
    ipInput.classList.remove('invalid');
    document.getElementById('apIpError').textContent = '';
}

function showIPError(message) {
    const ipInput = document.getElementById('apIpInput');
    ipInput.classList.add('invalid');
    document.getElementById('apIpError').textContent = message;
    ipInput.focus();
}

function initAddAPForm() {
    const modal = document.getElementById('addAPModal');
    const form = document.getElementById('addAPForm');
    const ipInput = document.getElementById('apIpInput');
    if (!modal || !form) return;

    ipInput.addEventListener('input', clearIPError);

    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeAddAPModal();
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && addAPOpen) closeAddAPModal();
    });

    form.addEventListener('submit', (e) => {
        e.preventDefault();

        const ip = ipInput.value.trim();
        const name = document.getElementById('apNameInput').value.trim();
        const location = document.getElementById('apLocationInput').value.trim();
        const site = document.getElementById('apSiteInput').value.trim();
        const mac = document.getElementById('apMacInput').value.trim();

        if (!isValidIPv4(ip)) {
            showIPError('Format IP tidak valid. Contoh: 192.168.1.108');
            return;
        }
        if (apList.some(a => a.ip === ip)) {
            showIPError(`IP ${ip} sudah terdaftar.`);
            return;
        }
        if (mac && !MAC_RE.test(mac)) {
            alert('Format MAC Address tidak valid. Contoh: 00:1A:2B:3C:4D:5E');
            return;
        }

        const newAP = {
            name: name || `AP ${ip}`,
            location: location || 'Custom Location',
            ip: ip,
            mac: mac || '-',
            site: site || '-',
            status: 'offline',
            custom: true
        };

        apList.push(newAP);
        saveCustomAPs();

        if (window.floorPlan) window.floorPlan.savePosition(ip, addAPPos.x, addAPPos.y);
        updateUI();
        syncFloorPlan();
        closeAddAPModal();
        checkAPStatus(ip);
    });
}

/* ------------------------------------------------------------- edit AP */

function openEditAPModal(ip) {
    const ap = findAP(ip);
    if (!ap) return;

    editingIP = ip;
    document.getElementById('editIPInput').value = ap.ip;
    document.getElementById('editNameInput').value = ap.name || '';
    document.getElementById('editLocationInput').value = ap.location && ap.location !== '-' ? ap.location : '';
    document.getElementById('editSiteInput').value = ap.site && ap.site !== '-' ? ap.site : '';
    document.getElementById('editMacInput').value = ap.mac && ap.mac !== '-' ? ap.mac : '';
    document.getElementById('editMacError').textContent = '';

    const pos = window.floorPlan && window.floorPlan.getMarkerPosition
        ? window.floorPlan.getMarkerPosition(ip)
        : null;
    document.getElementById('editAPPosition').textContent = pos
        ? `Posisi denah: ${Math.round(pos.x * 100)}%, ${Math.round(pos.y * 100)}%`
        : 'Posisi denah: \u2014';

    const modal = document.getElementById('editAPModal');
    modal.hidden = false;
    document.body.classList.add('modal-open');
    editAPOpen = true;

    setTimeout(() => {
        const nameInput = document.getElementById('editNameInput');
        nameInput.focus();
        nameInput.select();
    }, 30);
}

function closeEditAPModal() {
    const modal = document.getElementById('editAPModal');
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    document.body.classList.remove('modal-open');
    editAPOpen = false;
    editingIP = null;
}

function saveEditAP() {
    const ap = findAP(editingIP);
    if (!ap) return false;

    const name = document.getElementById('editNameInput').value.trim();
    const location = document.getElementById('editLocationInput').value.trim();
    const site = document.getElementById('editSiteInput').value.trim();
    const mac = document.getElementById('editMacInput').value.trim();
    const macError = document.getElementById('editMacError');

    if (mac && !MAC_RE.test(mac)) {
        macError.textContent = 'Format MAC Address tidak valid. Contoh: 00:1A:2B:3C:4D:5E';
        return false;
    }
    macError.textContent = '';

    ap.name = name || ap.name || `AP ${ap.ip}`;
    ap.location = location || '-';
    ap.site = site || '-';
    ap.mac = mac || '-';

    if (ap.custom) {
        saveCustomAPs();
        if (apOverrides[ap.ip]) {
            delete apOverrides[ap.ip];
            saveAPOverrides();
        }
    } else {
        apOverrides[ap.ip] = {
            name: ap.name,
            location: ap.location,
            site: ap.site,
            mac: ap.mac
        };
        saveAPOverrides();
    }

    updateUI();
    syncFloorPlan();
    if (window.floorPlan) window.floorPlan.showNotification(`AP "${ap.name}" diperbarui`);
    return true;
}

function initEditAPForm() {
    const modal = document.getElementById('editAPModal');
    const form = document.getElementById('editAPForm');
    if (!modal || !form) return;

    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeEditAPModal();
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && editAPOpen) closeEditAPModal();
    });

    form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (saveEditAP()) closeEditAPModal();
    });

    const relocateBtn = document.getElementById('editRelocateBtn');
    if (relocateBtn) {
        relocateBtn.addEventListener('click', () => {
            if (!saveEditAP()) return;
            const ip = editingIP;
            closeEditAPModal();
            if (window.floorPlan) window.floorPlan.startRelocate(ip);
        });
    }
}

/* ------------------------------------------------------------ polling */

function startPolling() {
    if (pollingInterval) clearInterval(pollingInterval);
    pollingInterval = setInterval(loadStatus, 30000);
}

function updateSystemStatus(status) {
    const statusText = document.querySelector('.status-text');
    const statusDot = document.getElementById('statusDot');

    const statusMap = {
        'online': 'System Connected',
        'offline': 'System Offline',
        'maintenance': 'Under Maintenance'
    };

    if (statusText) statusText.textContent = statusMap[status] || 'Unknown Status';

    if (statusDot) {
        statusDot.className = 'status-dot';
        if (status === 'offline') statusDot.classList.add('offline');
        else if (status === 'maintenance') statusDot.classList.add('maintenance');
    }
}
