// Floor Plan Interactive Module
class FloorPlan {
    constructor() {
        this.image = document.getElementById('floorPlanImage');
        this.markersLayer = document.getElementById('apMarkersLayer');
        this.overlay = document.getElementById('floorPlanOverlay');
        this.wrapper = document.getElementById('floorPlanWrapper');
        this.editModeBtn = document.getElementById('editModeBtn');
        this.editHint = document.getElementById('editHint');
        this.editMode = false;
        this.addAPMode = false;
        this.markers = new Map(); // ip -> {x, y, element, ap}
        this.draggingMarker = null;
        this.previewEl = null;
        this.previewPos = null;
        this.markerMenu = null;
        this.relocateMode = false;
        this.relocateIP = null;
        this._dragMoved = false;
        this.init();
    }

    init() {
        if (!this.image || !this.markersLayer) return;

        this.syncMarkersWithAPList();

        this.image.addEventListener('click', (e) => this.handleImageClick(e));
        window.addEventListener('resize', () => this.updateMarkerPositions());

        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            const modal = document.getElementById('addAPModal');
            if (modal && !modal.hidden) return; // app.js closes the modal first
            if (this.addAPMode) this.exitAddAPMode();
            if (this.relocateMode) this.cancelRelocate();
            this.closeMarkerMenu();
        });

        window.addEventListener('scroll', () => this.closeMarkerMenu(), { passive: true });
    }

    /* ------------------------------------------------------------ markers */

    syncMarkersWithAPList() {
        const list = window.apList || [];
        const seen = new Set();

        list.forEach((ap, index) => {
            seen.add(ap.ip);
            const existing = this.markers.get(ap.ip);

            if (existing) {
                existing.ap = ap;
                existing.element.className = `ap-marker ${ap.status || 'offline'}`;
                const label = existing.element.querySelector('.ap-marker-label');
                if (label) label.textContent = ap.name;
                return;
            }

            const saved = this.getSavedPosition(ap.ip);
            const pos = saved || this.autoPosition(index, list.length);
            this.createMarker(ap, pos.x, pos.y);
            if (!saved) this.savePosition(ap.ip, pos.x, pos.y);
        });

        [...this.markers.keys()].forEach(ip => {
            if (!seen.has(ip)) {
                const data = this.markers.get(ip);
                if (data) data.element.remove();
                this.markers.delete(ip);
            }
        });

        this.updateMarkerPositions();
    }

    autoPosition(index, total) {
        const cols = total > 6 ? 4 : 3;
        const rows = Math.max(1, Math.ceil(total / cols));
        const col = index % cols;
        const row = Math.floor(index / cols);
        const padX = 0.12;
        const padY = 0.16;
        const x = cols > 1 ? padX + (col / (cols - 1)) * (1 - 2 * padX) : 0.5;
        const y = rows > 1 ? padY + (row / (rows - 1)) * (1 - 2 * padY) : 0.5;
        return { x, y };
    }

    createMarker(ap, xRatio, yRatio) {
        const marker = document.createElement('div');
        marker.className = `ap-marker ${ap.status || 'offline'}`;
        marker.dataset.ip = ap.ip;
        marker.innerHTML = `
            <div class="ap-marker-dot"></div>
            <div class="ap-marker-label"></div>
            <div class="ap-marker-pulse"></div>
        `;
        marker.querySelector('.ap-marker-label').textContent = ap.name;

        this.markersLayer.appendChild(marker);
        this.markers.set(ap.ip, { x: xRatio, y: yRatio, element: marker, ap: ap });
        this.positionMarker(marker, xRatio, yRatio);

        marker.addEventListener('mousedown', (e) => this.startDrag(e, ap.ip));
        marker.addEventListener('touchstart', (e) => this.startDrag(e, ap.ip), { passive: false });
        marker.addEventListener('contextmenu', (e) => this.showMarkerMenu(e, ap.ip));
        marker.addEventListener('click', (e) => {
            e.stopPropagation();
            if (this._dragMoved) return;
            const live = this.markers.get(ap.ip);
            if (this.editMode) {
                if (typeof window.openEditAPModal === 'function') window.openEditAPModal(ap.ip);
                return;
            }
            this.showAPDetails(live ? live.ap : ap);
        });

        return marker;
    }

    positionMarker(marker, xRatio, yRatio) {
        marker.style.left = `${xRatio * 100}%`;
        marker.style.top = `${yRatio * 100}%`;
    }

    updateMarkerPositions() {
        this.markers.forEach(data => this.positionMarker(data.element, data.x, data.y));
    }

    updateMarkerStatus(ip, status) {
        const data = this.markers.get(ip);
        if (data) {
            data.element.className = `ap-marker ${status}`;
            data.ap.status = status;
        }
    }

    /* --------------------------------------------------------- image click */

    handleImageClick(e) {
        if (this.relocateMode) {
            this.handleRelocateClick(e);
            return;
        }
        if (this.addAPMode) {
            this.handleAddAPClick(e);
            return;
        }
        if (!this.editMode) return;

        const rect = this.image.getBoundingClientRect();
        const xRatio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const yRatio = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

        const apWithoutMarker = (window.apList || []).find(ap => !this.markers.has(ap.ip));
        if (apWithoutMarker) {
            this.createMarker(apWithoutMarker, xRatio, yRatio);
            this.savePosition(apWithoutMarker.ip, xRatio, yRatio);
            this.showNotification(`AP "${apWithoutMarker.name}" placed at this location`);
        } else {
            this.showNotification('All APs already placed. Drag to move.');
        }
    }

    handleAddAPClick(e) {
        const rect = this.image.getBoundingClientRect();
        const xRatio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const yRatio = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

        this.placePreview(xRatio, yRatio);
        if (typeof window.openAddAPModal === 'function') {
            window.openAddAPModal(xRatio, yRatio);
        }
    }

    handleRelocateClick(e) {
        const data = this.relocateIP ? this.markers.get(this.relocateIP) : null;
        if (!data) {
            this.cancelRelocate();
            return;
        }

        const rect = this.image.getBoundingClientRect();
        const xRatio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const yRatio = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

        data.x = xRatio;
        data.y = yRatio;
        this.positionMarker(data.element, xRatio, yRatio);
        this.savePosition(this.relocateIP, xRatio, yRatio);

        const name = data.ap.name;
        this.cancelRelocate();
        this.showNotification(`Lokasi "${name}" diperbarui`);
    }

    placePreview(xRatio, yRatio) {
        this.clearPreview();
        const pin = document.createElement('div');
        pin.className = 'ap-marker ap-marker-preview';
        pin.innerHTML = '<div class="ap-marker-dot"></div><div class="ap-marker-label">AP baru</div>';
        this.markersLayer.appendChild(pin);
        this.positionMarker(pin, xRatio, yRatio);
        this.previewEl = pin;
        this.previewPos = { x: xRatio, y: yRatio };
    }

    clearPreview() {
        if (this.previewEl) {
            this.previewEl.remove();
            this.previewEl = null;
        }
        this.previewPos = null;
    }

    /* ---------------------------------------------------------- add AP mode */

    startAddAPMode() {
        this.exitEditMode();
        this.cancelRelocate();

        const section = document.getElementById('floorPlanSection');
        if (section && section.style.display === 'none') {
            toggleFloorPlan();
        }

        this.addAPMode = true;
        this.image.classList.add('add-ap-cursor');
        if (this.wrapper) this.wrapper.classList.add('adding-ap');
        this.setHint('Klik titik mana saja pada denah untuk meletakkan AP baru. Tekan ESC atau klik Batal untuk membatalkan.', true);

        if (section) {
            setTimeout(() => section.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
        }
    }

    exitAddAPMode() {
        this.addAPMode = false;
        this.clearPreview();
        if (this.image) this.image.classList.remove('add-ap-cursor');
        if (this.wrapper) this.wrapper.classList.remove('adding-ap');
        if (!this.editMode) this.setHint('', false);
    }

    startRelocate(ip) {
        const data = this.markers.get(ip);
        if (!data) return;

        const section = document.getElementById('floorPlanSection');
        if (section && section.style.display === 'none') {
            toggleFloorPlan();
        }

        this.relocateIP = ip;
        this.relocateMode = true;
        this.image.classList.add('add-ap-cursor');
        if (this.wrapper) this.wrapper.classList.add('adding-ap');
        this.setHint(`Klik titik baru pada denah untuk memindahkan "${data.ap.name}". Tekan ESC untuk membatalkan.`, true);

        if (section) {
            setTimeout(() => section.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
        }
    }

    cancelRelocate() {
        if (!this.relocateMode) return;
        this.relocateMode = false;
        this.relocateIP = null;
        if (this.image) this.image.classList.remove('add-ap-cursor');
        if (this.wrapper) this.wrapper.classList.remove('adding-ap');
        if (this.editMode) {
            this.setHint('Klik marker untuk edit data & lokasi \u00b7 Drag marker untuk memindahkan \u00b7 Klik kanan untuk opsi lain', true);
        } else {
            this.setHint('', false);
        }
    }

    setHint(text, active) {
        if (!this.editHint) return;
        this.editHint.textContent = text;
        this.editHint.classList.toggle('hint-active', Boolean(active));
    }

    /* -------------------------------------------------------------- drag */

    startDrag(e, ip) {
        if (!this.editMode || this.addAPMode) return;
        e.preventDefault();
        e.stopPropagation();

        const data = this.markers.get(ip);
        if (!data) return;

        this.draggingMarker = ip;
        this._dragMoved = false;
        data.element.classList.add('dragging');

        const moveHandler = (ev) => this.dragMove(ev, ip);
        const upHandler = () => this.endDrag(ip, moveHandler, upHandler);

        this._moveHandler = moveHandler;
        this._upHandler = upHandler;
        document.addEventListener('mousemove', moveHandler);
        document.addEventListener('mouseup', upHandler);
        document.addEventListener('touchmove', moveHandler, { passive: false });
        document.addEventListener('touchend', upHandler);
    }

    dragMove(e, ip) {
        if (!this.draggingMarker) return;
        e.preventDefault();

        const data = this.markers.get(ip);
        if (!data) return;

        const touch = e.touches && e.touches[0];
        const clientX = touch ? touch.clientX : e.clientX;
        const clientY = touch ? touch.clientY : e.clientY;
        if (clientX == null || clientY == null) return;

        const rect = this.image.getBoundingClientRect();
        const xRatio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        const yRatio = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));

        data.x = xRatio;
        data.y = yRatio;
        this._dragMoved = true;
        this.positionMarker(data.element, xRatio, yRatio);
    }

    endDrag(ip, moveHandler, upHandler) {
        if (this.draggingMarker !== ip) return;

        const data = this.markers.get(ip);
        if (data) {
            data.element.classList.remove('dragging');
            this.savePosition(ip, data.x, data.y);
        }

        this.draggingMarker = null;
        if (this._dragMoved) {
            setTimeout(() => { this._dragMoved = false; }, 0);
        }
        document.removeEventListener('mousemove', moveHandler);
        document.removeEventListener('mouseup', upHandler);
        document.removeEventListener('touchmove', moveHandler);
        document.removeEventListener('touchend', upHandler);
    }

    /* ------------------------------------------------------- context menu */

    showMarkerMenu(e, ip) {
        e.preventDefault();
        e.stopPropagation();
        this.closeMarkerMenu();

        const data = this.markers.get(ip);
        if (!data) return;

        const menu = document.createElement('div');
        menu.className = 'marker-menu';
        menu.innerHTML = `<div class="marker-menu-title"></div>`;
        menu.querySelector('.marker-menu-title').textContent = `${data.ap.name} · ${ip}`;

        const edit = document.createElement('button');
        edit.type = 'button';
        edit.textContent = 'Edit data & lokasi';
        edit.addEventListener('click', () => {
            this.closeMarkerMenu();
            if (typeof window.openEditAPModal === 'function') window.openEditAPModal(ip);
        });
        menu.appendChild(edit);

        const center = document.createElement('button');
        center.type = 'button';
        center.textContent = 'Pusatkan di denah';
        center.addEventListener('click', () => {
            this.closeMarkerMenu();
            this.centerOnMarker(ip);
        });
        menu.appendChild(center);

        if (data.ap.custom) {
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'menu-danger';
            del.textContent = 'Hapus AP';
            del.addEventListener('click', () => {
                this.closeMarkerMenu();
                if (typeof window.deleteAP === 'function') window.deleteAP(ip);
            });
            menu.appendChild(del);
        } else {
            const hide = document.createElement('button');
            hide.type = 'button';
            hide.textContent = 'Sembunyikan dari denah';
            hide.addEventListener('click', () => {
                this.closeMarkerMenu();
                this.removeMarker(ip);
            });
            menu.appendChild(hide);
        }

        document.body.appendChild(menu);
        const menuRect = menu.getBoundingClientRect();
        const left = Math.min(e.clientX, window.innerWidth - menuRect.width - 8);
        const top = Math.min(e.clientY, window.innerHeight - menuRect.height - 8);
        menu.style.left = `${Math.max(8, left)}px`;
        menu.style.top = `${Math.max(8, top)}px`;

        this.markerMenu = menu;

        const onClickAway = (ev) => {
            if (!menu.contains(ev.target)) this.closeMarkerMenu();
        };
        setTimeout(() => document.addEventListener('click', onClickAway), 0);
        menu._onClickAway = onClickAway;
    }

    closeMarkerMenu() {
        if (!this.markerMenu) return;
        if (this.markerMenu._onClickAway) {
            document.removeEventListener('click', this.markerMenu._onClickAway);
        }
        this.markerMenu.remove();
        this.markerMenu = null;
    }

    removeMarker(ip) {
        const data = this.markers.get(ip);
        if (!data) return;
        data.element.remove();
        this.markers.delete(ip);
        this.clearSavedPosition(ip);
        this.showNotification(`AP "${data.ap.name}" disembunyikan dari denah`);
    }

    centerOnMarker(ip) {
        const data = this.markers.get(ip);
        if (!data) return;
        const rect = this.image.getBoundingClientRect();
        const targetY = window.scrollY + rect.top + data.y * rect.height - window.innerHeight / 2;
        window.scrollTo({ top: Math.max(0, targetY), behavior: 'smooth' });
    }

    showAPDetails(ap) {
        const status = ap.status || 'offline';
        const statusText = { online: 'Online', offline: 'Offline', maintenance: 'Maintenance' }[status] || 'Unknown';
        alert(`${ap.name}\nIP: ${ap.ip}\nMAC: ${ap.mac || '-'}\nLocation: ${ap.location || '-'}\nSite: ${ap.site || '-'}\nStatus: ${statusText}`);
    }

    /* --------------------------------------------------------- edit mode */

    toggleEditMode() {
        if (this.editMode) {
            this.exitEditMode();
            return;
        }
        this.exitAddAPMode();
        this.editMode = true;
        if (this.editModeBtn) {
            this.editModeBtn.classList.add('active');
            const label = this.editModeBtn.querySelector('span:not(.btn-icon):not(.btn-shine)');
            if (label) label.textContent = 'Exit Edit Mode';
        }
        this.markersLayer.classList.add('edit-mode');
        this.setHint('Klik marker untuk edit data & lokasi \u00b7 Drag marker untuk memindahkan \u00b7 Klik kanan untuk opsi lain', true);
    }

    exitEditMode() {
        if (!this.editMode) return;
        this.cancelRelocate();
        this.editMode = false;
        if (this.editModeBtn) {
            this.editModeBtn.classList.remove('active');
            const label = this.editModeBtn.querySelector('span:not(.btn-icon):not(.btn-shine)');
            if (label) label.textContent = 'Edit Mode';
        }
        this.markersLayer.classList.remove('edit-mode');
        if (!this.addAPMode) this.setHint('', false);
    }

    /* ---------------------------------------------------------- storage */

    readPositions() {
        try {
            const raw = JSON.parse(localStorage.getItem('apFloorPlanPositions') || '{}');
            return raw && typeof raw === 'object' ? raw : {};
        } catch (error) {
            return {};
        }
    }

    savePosition(ip, x, y) {
        const positions = this.readPositions();
        positions[ip] = { x, y, timestamp: Date.now() };
        try {
            localStorage.setItem('apFloorPlanPositions', JSON.stringify(positions));
        } catch (error) {
            console.error('Failed to save position:', error);
        }
    }

    getSavedPosition(ip) {
        return this.readPositions()[ip] || null;
    }

    getMarkerPosition(ip) {
        const data = this.markers.get(ip);
        return data ? { x: data.x, y: data.y } : this.getSavedPosition(ip);
    }

    clearSavedPosition(ip) {
        const positions = this.readPositions();
        delete positions[ip];
        try {
            localStorage.setItem('apFloorPlanPositions', JSON.stringify(positions));
        } catch (error) {
            console.error('Failed to clear position:', error);
        }
    }

    resetAPPositions() {
        if (!confirm('Reset all AP positions to auto-distributed layout?')) return;

        this.markers.forEach(data => data.element.remove());
        this.markers.clear();
        try {
            localStorage.removeItem('apFloorPlanPositions');
        } catch (error) {
            console.error('Failed to reset positions:', error);
        }
        this.syncMarkersWithAPList();
        this.showNotification('AP positions reset to default layout');
    }

    /* ------------------------------------------------------------ toast */

    showNotification(message) {
        const toast = document.createElement('div');
        toast.className = 'floorplan-toast';
        toast.textContent = message;
        document.body.appendChild(toast);

        setTimeout(() => toast.classList.add('show'), 10);
        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }
}

/* ----------------------------------------------- global HTML handlers */

function toggleFloorPlan() {
    const section = document.getElementById('floorPlanSection');
    const btn = document.getElementById('floorPlanBtn');
    const isVisible = section.style.display !== 'none';

    section.style.display = isVisible ? 'none' : 'block';
    const label = btn.querySelector('span:not(.btn-icon):not(.btn-shine)');
    if (label) label.textContent = isVisible ? 'Floor Plan View' : 'Hide Floor Plan';

    if (!isVisible) {
        if (window.floorPlan) window.floorPlan.syncMarkersWithAPList();
        setTimeout(() => {
            if (window.floorPlan) window.floorPlan.updateMarkerPositions();
        }, 100);
    }
}

function toggleEditMode() {
    if (window.floorPlan) window.floorPlan.toggleEditMode();
}

function resetAPPositions() {
    if (window.floorPlan) window.floorPlan.resetAPPositions();
}

function startAddAP() {
    if (window.floorPlan) {
        window.floorPlan.startAddAPMode();
    }
}

document.addEventListener('DOMContentLoaded', () => {
    window.floorPlan = new FloorPlan();
    if (window.apList && window.apList.length) window.floorPlan.syncMarkersWithAPList();
});

// Kept for backwards compatibility — always reads the live list
function updateFloorPlanMarkers() {
    if (window.floorPlan) window.floorPlan.syncMarkersWithAPList();
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { FloorPlan };
}
