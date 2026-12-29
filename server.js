'use strict';

/*
 * AP Monitoring School — local management server
 * Pure Node.js (no external dependencies). Data is persisted atomically to data/state.json.
 * Run: node server.js   → http://localhost:8098
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const net = require('net');
const dgram = require('dgram');

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const PORT = Number(process.env.PORT) || 8098;
const VIOLATIONS_FILE = process.env.VIOLATIONS_FILE || path.join(DATA_DIR, 'violations.json');
const SESSION_TTL = 8 * 60 * 60 * 1000;
const RETENTION_DAYS = 14;
const RETENTION_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;
const SESSION_COOKIE = 'apms_session';

const sessions = new Map();
let state = null;
let saveChain = Promise.resolve();
let stateMigrated = false;
const loginAttempts = new Map();

const MAP_ZONES = ['main', 'lab', 'library'];
const DEFAULT_MAP_POSITIONS = [[16, 24], [42, 22], [68, 25], [84, 40], [22, 62], [52, 66], [76, 60], [40, 80]];

function zoneFromLocation(value) {
    const v = String(value || '').toLowerCase();
    if (/library|canteen|kantin|perpust/.test(v)) return 'library';
    if (/admin|staff|office|guru|tu|kepala/.test(v)) return 'main';
    return 'lab';
}

/* ------------------------------------------------------------------ utils */

function nowIso() { return new Date().toISOString(); }

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
    return { salt, hash: crypto.scryptSync(String(password), salt, 32).toString('hex') };
}

function verifyPassword(password, user) {
    if (!user || !user.salt || !user.hash) return false;
    const candidate = crypto.scryptSync(String(password), user.salt, 32);
    const expected = Buffer.from(user.hash, 'hex');
    return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function isIPv4(value) {
    if (typeof value !== 'string' || net.isIP(value) !== 4) return false;
    return value.split('.').every((part) => Number(part) >= 0 && Number(part) <= 255);
}

function isMac(value) {
    return typeof value === 'string' && /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(value);
}

function clean(value, max = 200) {
    return String(value == null ? '' : value).trim().slice(0, max);
}

function uid(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

function extractDomain(input) {
    const v = String(input || '').trim();
    if (!v) return null;
    let s = v;
    try { s = new URL(v.includes('://') ? v : 'http://' + v).hostname; } catch (e) { return null; }
    s = s.replace(/^www\./, '').split('/')[0].split(':')[0].toLowerCase();
    if (!s || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(s)) return null;
    return s;
}

function mkL7Regexp(domain) {
    return `^.+(${domain.replace(/\./g, '\\.')}).*$`;
}

function json(res, status, payload) {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
        'Cache-Control': 'no-store'
    });
    res.end(body);
}

function apiError(res, status, message) { json(res, status, { ok: false, error: message }); }

/* ------------------------------------------------------------------ seed */

function seedInventory() {
    const now = nowIso();
    return [
        { id: 'inv-001', code: 'INV-AP-001', name: 'Access Point Lab TJKT', category: 'Access Point', brand: 'MikroTik cAP ac', serialNumber: 'AA:BB:CC:10:01:01', qty: 1, unit: 'Unit', location: 'Lab TJKT', condition: 'Baik', status: 'Terpasang', pic: 'Pak Andi', acquiredAt: '2024-07-15', notes: 'AP utama lab TJKT', updatedAt: now },
        { id: 'inv-002', code: 'INV-SW-001', name: 'Switch PoE 24-Port', category: 'Perangkat Jaringan', brand: 'Cisco CBS350-24P', serialNumber: 'SW-POE-001', qty: 1, unit: 'Unit', location: 'Lab TJKT', condition: 'Baik', status: 'Terpasang', pic: 'Pak Andi', acquiredAt: '2023-08-12', notes: 'Distribusi PoE lab TJKT', updatedAt: now },
        { id: 'inv-003', code: 'INV-RTR-001', name: 'Router MikroTik RB4011', category: 'Perangkat Jaringan', brand: 'MikroTik RB4011', serialNumber: 'RB4011-001', qty: 1, unit: 'Unit', location: 'Gudang IT', condition: 'Baik', status: 'Tersedia', pic: '', acquiredAt: '2023-06-20', notes: 'Cadangan router backbone', updatedAt: now },
        { id: 'inv-004', code: 'INV-KBL-001', name: 'Kabel UTP Cat6 (Roll)', category: 'Kabel & Aksesoris', brand: 'Belden', serialNumber: 'KBL-CAT6-001', qty: 3, unit: 'Roll', location: 'Gudang IT', condition: 'Baik', status: 'Tersedia', pic: '', acquiredAt: '2024-02-05', notes: 'Stok instalasi jaringan', updatedAt: now },
        { id: 'inv-005', code: 'INV-TNG-001', name: 'Tang Crimping RJ45', category: 'Alat Praktik', brand: 'Tekiro', serialNumber: 'TNG-RJ45-001', qty: 4, unit: 'Pcs', location: 'Lab RPL', condition: 'Baik', status: 'Tersedia', pic: '', acquiredAt: '2024-01-10', notes: 'Alat praktik siswa', updatedAt: now },
        { id: 'inv-006', code: 'INV-PC-001', name: 'PC Lab Computer 01', category: 'Komputer/PC', brand: 'Lenovo ThinkCentre M720q', serialNumber: 'PC-COMP-001', qty: 1, unit: 'Unit', location: 'Lab Computer', condition: 'Rusak Ringan', status: 'Perbaikan', pic: 'Pak Andi', acquiredAt: '2023-07-17', notes: 'Power supply lemah', updatedAt: now },
        { id: 'inv-007', code: 'INV-PRJ-001', name: 'Proyektor Epson EB-X06', category: 'Lainnya', brand: 'Epson', serialNumber: 'PRJ-EBX06-001', qty: 1, unit: 'Unit', location: 'Lab Multimedia', condition: 'Baik', status: 'Terpasang', pic: '', acquiredAt: '2024-03-01', notes: 'Proyektor pembelajaran', updatedAt: now },
        { id: 'inv-008', code: 'INV-UPS-001', name: 'UPS APC Back-UPS 650VA', category: 'Perangkat Jaringan', brand: 'APC', serialNumber: 'UPS-650-001', qty: 1, unit: 'Unit', location: 'Admin Office', condition: 'Baik', status: 'Terpasang', pic: '', acquiredAt: '2024-04-11', notes: 'Backup daya perangkat admin', updatedAt: now }
    ];
}

function seedLoans() {
    const t = Date.now(), H = 3600000, iso = (ms) => new Date(ms).toISOString();
    return [
        { id: 'loan-001', itemId: 'inv-001', itemName: 'Kabel UTP Cat6', qty: 2, borrowerName: 'Rizky Pratama', borrowerClass: 'XII TJKT 1', borrowTime: iso(t - 26 * H), dueTime: iso(t + 22 * H), returnedAt: null, status: 'Dipinjam', notes: 'Praktik crimping RJ45' },
        { id: 'loan-002', itemId: 'inv-002', itemName: 'Switch Cisco Catalyst 2960', qty: 1, borrowerName: 'Dewi Lestari', borrowerClass: 'XI TJKT 2', borrowTime: iso(t - 8 * H), dueTime: iso(t + 4 * H), returnedAt: null, status: 'Dipinjam', notes: 'Praktik konfigurasi VLAN' },
        { id: 'loan-003', itemId: 'inv-007', itemName: 'Proyektor Epson EB-X06', qty: 1, borrowerName: 'Bagus Saputra', borrowerClass: 'XII RPL 1', borrowTime: iso(t - 72 * H), dueTime: iso(t - 48 * H), returnedAt: iso(t - 50 * H), status: 'Dikembalikan', notes: 'Presentasi proyek akhir' },
        { id: 'loan-004', itemId: 'inv-003', itemName: 'Laptop Lenovo ThinkPad', qty: 1, borrowerName: 'Nabila Putri', borrowerClass: 'XI RPL 2', borrowTime: iso(t - 96 * H), dueTime: iso(t - 24 * H), returnedAt: null, status: 'Terlambat', notes: 'Sudah diingatkan, belum dikembalikan' }
    ];
}

function seedLabSchedules() {
    return [
        { id: 'lab-001', labName: 'Lab TJKT', day: 'Senin', timeStart: '07:00', timeEnd: '09:30', className: 'XII TJKT 1', teacher: 'Pak Andi', subject: 'Jaringan Dasar', status: 'Selesai' },
        { id: 'lab-002', labName: 'Lab RPL', day: 'Senin', timeStart: '09:45', timeEnd: '12:15', className: 'XI RPL 2', teacher: 'Bu Sari', subject: 'Pemrograman Web', status: 'Berlangsung' },
        { id: 'lab-003', labName: 'Lab Computer', day: 'Selasa', timeStart: '07:00', timeEnd: '09:30', className: 'X RPL 1', teacher: 'Pak Budi', subject: 'Algoritma & Pemrograman', status: 'Terjadwal' },
        { id: 'lab-004', labName: 'Lab TJKT', day: 'Rabu', timeStart: '10:00', timeEnd: '12:30', className: 'XII TJKT 2', teacher: 'Bu Rina', subject: 'Konfigurasi Routing', status: 'Terjadwal' }
    ];
}

function seedState() {
    const t = Date.now();
    const adminPass = hashPassword('admin123');
    const techPass = hashPassword('teknisi123');
    const guruPass = hashPassword('guru123');
    const tuPass = hashPassword('tu123');

    const aps = [
        { id: 'ap-tjkt-01', name: 'AP Lab TJKT 1', ip: '192.168.10.11', mac: 'AA:BB:CC:10:01:01', location: 'Lab TJKT', type: 'Ceiling', brand: 'MikroTik cAP ac', status: 'online', snmpPort: 161, sshPort: 22, apiPort: 8728, x: 0.16, y: 0.24, mapX: 16, mapY: 24, zone: 'lab', uptime: '12d 04h', lastSeen: t, simulated: true, switchName: 'Switch Lab TJKT', switchPort: 'Port 4 (PoE)', notes: 'Backbone lab TJKT' },
        { id: 'ap-rpl-01', name: 'AP Lab RPL 1', ip: '192.168.10.21', mac: 'AA:BB:CC:10:02:01', location: 'Lab RPL', type: 'Ceiling', brand: 'Ubiquiti U6-Lite', status: 'online', snmpPort: 161, sshPort: 22, apiPort: 443, x: 0.42, y: 0.22, mapX: 42, mapY: 22, zone: 'lab', uptime: '8d 11h', lastSeen: t, simulated: true, switchName: 'Switch Lab TJKT', switchPort: 'Port 8 (PoE)', notes: '' },
        { id: 'ap-comp-01', name: 'AP Lab Computer', ip: '192.168.10.31', mac: 'AA:BB:CC:10:03:01', location: 'Lab Computer', type: 'Wall', brand: 'TP-Link EAP225', status: 'maintenance', snmpPort: 161, sshPort: 22, apiPort: 443, x: 0.68, y: 0.25, mapX: 68, mapY: 25, zone: 'lab', uptime: '0d 00h', lastSeen: t - 3600000, simulated: true, switchName: 'Switch Lab TJKT', switchPort: 'Port 12 (PoE)', notes: 'Adaptor PoE lemah' },
        { id: 'ap-lib-01', name: 'AP Library', ip: '192.168.10.41', mac: 'AA:BB:CC:10:04:01', location: 'Library', type: 'Ceiling', brand: 'MikroTik cAP ac', status: 'online', snmpPort: 161, sshPort: 22, apiPort: 8728, x: 0.84, y: 0.40, mapX: 84, mapY: 40, zone: 'library', uptime: '21d 02h', lastSeen: t, simulated: true, switchName: 'Switch Main Lt.1', switchPort: 'Port 4 (PoE)', notes: '' },
        { id: 'ap-canteen-01', name: 'AP Canteen', ip: '192.168.10.51', mac: 'AA:BB:CC:10:05:01', location: 'Canteen', type: 'Ceiling', brand: 'TP-Link EAP225', status: 'offline', snmpPort: 161, sshPort: 22, apiPort: 443, x: 0.22, y: 0.62, mapX: 22, mapY: 62, zone: 'library', uptime: '—', lastSeen: t - 7200000, simulated: true, switchName: 'Switch Main Lt.1', switchPort: 'Port 8 (PoE)', notes: 'Kabel LAN dicurigai putus' },
        { id: 'ap-admin-01', name: 'AP Admin Office', ip: '192.168.10.61', mac: 'AA:BB:CC:10:06:01', location: 'Admin Office', type: 'Wall', brand: 'Ubiquiti U6-Pro', status: 'online', snmpPort: 161, sshPort: 22, apiPort: 443, x: 0.52, y: 0.66, mapX: 52, mapY: 66, zone: 'main', uptime: '31d 07h', lastSeen: t, simulated: true, switchName: 'Switch Main Lt.1', switchPort: 'Port 12', notes: '' },
        { id: 'ap-mm-01', name: 'AP Lab Multimedia', ip: '192.168.10.71', mac: 'AA:BB:CC:10:07:01', location: 'Lab Multimedia', type: 'Ceiling', brand: 'MikroTik cAP ac', status: 'offline', snmpPort: 161, sshPort: 22, apiPort: 8728, x: 0.76, y: 0.60, mapX: 76, mapY: 60, zone: 'lab', uptime: '—', lastSeen: t - 5400000, simulated: true, switchName: 'Switch Main Lt.1', switchPort: 'Port 16 (PoE)', notes: '' },
        { id: 'ap-staff-01', name: 'AP Staff Room', ip: '192.168.10.81', mac: 'AA:BB:CC:10:08:01', location: 'Staff Room', type: 'Wall', brand: 'Ubiquiti U6-Lite', status: 'online', snmpPort: 161, sshPort: 22, apiPort: 443, x: 0.40, y: 0.80, mapX: 40, mapY: 80, zone: 'main', uptime: '5d 09h', lastSeen: t, simulated: true, switchName: 'Switch Main Lt.1', switchPort: 'Port 20', notes: '' }
    ];

    const clients = [
        { id: 'cl-01', hostname: 'PC-TJKT-01', ip: '192.168.20.11', mac: 'D8:3A:DD:01:01:01', apId: 'ap-tjkt-01', rssi: -52, tx: 12.4, rx: 48.2, upMbps: 0, downMbps: 0, blocked: false, online: true, lastSeen: t },
        { id: 'cl-02', hostname: 'PC-TJKT-02', ip: '192.168.20.12', mac: 'D8:3A:DD:01:01:02', apId: 'ap-tjkt-01', rssi: -61, tx: 4.8, rx: 22.1, upMbps: 0, downMbps: 0, blocked: false, online: true, lastSeen: t },
        { id: 'cl-03', hostname: 'Laptop-RPL-01', ip: '192.168.20.21', mac: 'D8:3A:DD:02:02:01', apId: 'ap-rpl-01', rssi: -47, tx: 28.5, rx: 96.4, upMbps: 0, downMbps: 0, blocked: false, online: true, lastSeen: t },
        { id: 'cl-04', hostname: 'Laptop-RPL-02', ip: '192.168.20.22', mac: 'D8:3A:DD:02:02:02', apId: 'ap-rpl-01', rssi: -66, tx: 1.2, rx: 8.8, upMbps: 2, downMbps: 4, blocked: false, online: true, lastSeen: t },
        { id: 'cl-05', hostname: 'PC-LIB-01', ip: '192.168.20.41', mac: 'D8:3A:DD:04:04:01', apId: 'ap-lib-01', rssi: -58, tx: 0.4, rx: 3.1, upMbps: 0, downMbps: 0, blocked: false, online: true, lastSeen: t },
        { id: 'cl-06', hostname: 'Android-Siswa-01', ip: '192.168.20.101', mac: 'F2:11:22:33:44:01', apId: 'ap-rpl-01', rssi: -71, tx: 0.9, rx: 12.7, upMbps: 1, downMbps: 2, blocked: false, online: true, lastSeen: t },
        { id: 'cl-07', hostname: 'Android-Siswa-02', ip: '192.168.20.102', mac: 'F2:11:22:33:44:02', apId: 'ap-tjkt-01', rssi: -74, tx: 0.3, rx: 5.2, upMbps: 0, downMbps: 0, blocked: true, online: false, lastSeen: t - 600000 },
        { id: 'cl-08', hostname: 'PC-ADMIN-01', ip: '192.168.20.61', mac: 'D8:3A:DD:06:06:01', apId: 'ap-admin-01', rssi: -49, tx: 2.1, rx: 9.6, upMbps: 0, downMbps: 0, blocked: false, online: true, lastSeen: t },
        { id: 'cl-09', hostname: 'Printer-Admin', ip: '192.168.20.62', mac: 'D8:3A:DD:06:06:02', apId: 'ap-admin-01', rssi: -63, tx: 0.1, rx: 0.2, upMbps: 0, downMbps: 0, blocked: false, online: true, lastSeen: t },
        { id: 'cl-10', hostname: 'Laptop-Guru-01', ip: '192.168.20.81', mac: 'D8:3A:DD:08:08:01', apId: 'ap-staff-01', rssi: -45, tx: 6.7, rx: 31.4, upMbps: 0, downMbps: 0, blocked: false, online: true, lastSeen: t },
        { id: 'cl-11', hostname: 'PC-MM-01', ip: '192.168.20.71', mac: 'D8:3A:DD:07:07:01', apId: 'ap-mm-01', rssi: -80, tx: 0, rx: 0, upMbps: 0, downMbps: 0, blocked: false, online: false, lastSeen: t - 5400000 },
        { id: 'cl-12', hostname: 'Kiosk-Canteen', ip: '192.168.20.51', mac: 'D8:3A:DD:05:05:01', apId: 'ap-canteen-01', rssi: -85, tx: 0, rx: 0, upMbps: 0, downMbps: 0, blocked: false, online: false, lastSeen: t - 7200000 }
    ];

    return {
        meta: { version: 1, createdAt: nowIso(), updatedAt: nowIso() },
        users: [
            { id: 'u-admin', username: 'admin', name: 'Admin IT', role: 'admin', salt: adminPass.salt, hash: adminPass.hash },
            { id: 'u-teknisi', username: 'teknisi', name: 'Teknisi Jaringan', role: 'admin', salt: techPass.salt, hash: techPass.hash },
            { id: 'u-guru', username: 'guru', name: 'Guru Pengawas', role: 'guru', salt: guruPass.salt, hash: guruPass.hash },
            { id: 'u-tu', username: 'tu', name: 'Staf TU', role: 'tu', salt: tuPass.salt, hash: tuPass.hash }
        ],
        inventory: seedInventory(),
        loans: seedLoans(),
        labSchedules: seedLabSchedules(),
        aps,
        clients,
        logs: [
            { id: uid('log'), ts: t - 5400000, level: 'warning', actor: 'system', action: 'ap_offline', target: 'AP Lab Multimedia', detail: 'AP tidak merespons selama 3 siklus polling' },
            { id: uid('log'), ts: t - 3600000, level: 'info', actor: 'admin', action: 'maintenance', target: 'AP Lab Computer', detail: 'Tiket maintenance dibuat: adaptor PoE lemah' },
            { id: uid('log'), ts: t - 900000, level: 'info', actor: 'system', action: 'login', target: 'server', detail: 'Server lokal dijalankan' }
        ],
        tickets: [
            { id: uid('tkt'), apId: 'ap-comp-01', issue: 'PoE', technician: 'Pak Andi', startDate: new Date(t - 86400000).toISOString().slice(0, 10), status: 'in_progress', notes: 'Menunggu adaptor PoE pengganti', createdAt: nowIso() }
        ],
        settings: {
            networkMode: 'simulation',
            pollingInterval: 15,
            schoolStart: '07:00',
            schoolEnd: '16:00',
            cbtServers: ['192.168.10.10', '192.168.10.12'],
            ssidStudent: 'SMK-SISWA',
            ssidStaff: 'SMK-GURU',
            alarmEnabled: true,
            router: { host: '192.168.1.1', port: 8728, username: 'admin', password: '', api: 'rest' },
            snmp: { community: 'public', version: '2c' }
        },
        exam: { active: false, labs: [], startedAt: null, startedBy: null },
        security: {
            lastScan: null,
            findings: [],
            rogues: [
                { id: 'rogue-01', ssid: 'SMK-WIFI-FREE', bssid: '02:11:22:33:44:55', channel: 6, rssi: -67, seenAt: nowIso(), note: 'SSID menyerupai jaringan sekolah' },
                { id: 'rogue-02', ssid: 'LAB-RPL', bssid: '02:AA:BB:CC:DD:EE', channel: 11, rssi: -74, seenAt: nowIso(), note: 'SSID duplikat area Lab RPL' }
            ]
        },
        webBlocks: [
            { id: uid('wb'), domain: 'facebook.com', name: 'block-facebook', regexp: mkL7Regexp('facebook.com'), enabled: true, note: 'Sosial media', createdAt: nowIso(), createdBy: 'admin' },
            { id: uid('wb'), domain: 'youtube.com', name: 'block-youtube', regexp: mkL7Regexp('youtube.com'), enabled: false, note: 'Video streaming', createdAt: nowIso(), createdBy: 'admin' }
        ],
        hotspotProfiles: [
            { id: 'hp-tkjkt', name: 'TJKT', prefix: 'TJKT', upMbps: 5, downMbps: 10, sharedUsers: 36, active: true, note: 'Teknik Jaringan Komputer & Telekomunikasi' },
            { id: 'hp-rpl', name: 'RPL', prefix: 'RPL', upMbps: 5, downMbps: 10, sharedUsers: 36, active: true, note: 'Rekayasa Perangkat Lunak' },
            { id: 'hp-mm', name: 'Multimedia', prefix: 'MM', upMbps: 3, downMbps: 5, sharedUsers: 30, active: true, note: 'Multimedia' },
            { id: 'hp-tkr', name: 'TKR', prefix: 'TKR', upMbps: 2, downMbps: 5, sharedUsers: 30, active: true, note: 'Teknik Kendaraan Ringan' },
            { id: 'hp-ak', name: 'Akuntansi', prefix: 'AK', upMbps: 2, downMbps: 5, sharedUsers: 30, active: true, note: 'Akuntansi' },
            { id: 'hp-guru', name: 'Guru/Staf', prefix: 'GURU', upMbps: 10, downMbps: 20, sharedUsers: 20, active: true, note: 'Guru dan staf sekolah' }
        ],
        hotspotUsers: [
            { id: uid('hu'), username: 'siswa001', password: '12345', profileId: 'hp-tkjkt', fullName: 'Andi Pratama', nis: '6720240001', active: true, createdAt: nowIso(), sessionId: null },
            { id: uid('hu'), username: 'siswa002', password: '12345', profileId: 'hp-rpl', fullName: 'Budi Santoso', nis: '6720240002', active: true, createdAt: nowIso(), sessionId: null },
            { id: uid('hu'), username: 'guru01', password: 'guru123', profileId: 'hp-guru', fullName: 'Drs. Sutomo', nis: '', active: true, createdAt: nowIso(), sessionId: null }
        ]
    };
}

/* -------------------------------------------------------------- persistence */

function switchNameByLocation(loc) {
    const map = {
        'Lab TJKT': 'Switch Lab TJKT',
        'Lab RPL': 'Switch Lab TJKT',
        'Lab Computer': 'Switch Lab TJKT',
        'Library': 'Switch Main Lt.1',
        'Canteen': 'Switch Main Lt.1',
        'Admin Office': 'Switch Main Lt.1',
        'Lab Multimedia': 'Switch Main Lt.1',
        'Staff Room': 'Switch Main Lt.1'
    };
    return map[loc] || 'Switch Main Lt.1';
}

function applyDefaults(s) {
    s.meta = s.meta || { version: 1, createdAt: nowIso() };
    s.users = s.users || [];
    // ponytail: seed akun Staf TU untuk state lama; hapus blok ini kalau semua instance sudah punya role 'tu'.
    if (!s.users.some((u) => u.role === 'tu')) {
        const tuUser = s.users.some((u) => u.username === 'tu') ? 'staftu' : 'tu';
        const { salt, hash } = hashPassword('tu123');
        s.users.push({ id: 'u-tu', username: tuUser, name: 'Staf TU', role: 'tu', salt, hash });
        stateMigrated = true;
    }
    s.aps = s.aps || [];
    s.clients = s.clients || [];
    s.logs = s.logs || [];
    s.tickets = s.tickets || [];
    if (!Array.isArray(s.loans)) { s.loans = seedLoans(); stateMigrated = true; }
    if (!Array.isArray(s.labSchedules)) { s.labSchedules = seedLabSchedules(); stateMigrated = true; }
    if (!Array.isArray(s.inventory)) { s.inventory = seedInventory(); stateMigrated = true; }
    s.settings = s.settings || {};
    const d = seedState().settings;
    s.settings = { ...d, ...s.settings, router: { ...d.router, ...(s.settings.router || {}) }, snmp: { ...d.snmp, ...(s.settings.snmp || {}) } };
    s.exam = s.exam || { active: false, labs: [], startedAt: null, startedBy: null };
    s.security = s.security || { lastScan: null, findings: [], rogues: [] };
    s.security.findings = s.security.findings || [];
    s.security.rogues = s.security.rogues || [];
    if (!Array.isArray(s.webBlocks)) { s.webBlocks = []; stateMigrated = true; }
    if (!Array.isArray(s.hotspotProfiles)) {
        s.hotspotProfiles = [
            { id: 'hp-tkjkt', name: 'TJKT', prefix: 'TJKT', upMbps: 5, downMbps: 10, sharedUsers: 36, active: true, note: 'Teknik Jaringan Komputer & Telekomunikasi' },
            { id: 'hp-rpl', name: 'RPL', prefix: 'RPL', upMbps: 5, downMbps: 10, sharedUsers: 36, active: true, note: 'Rekayasa Perangkat Lunak' },
            { id: 'hp-mm', name: 'Multimedia', prefix: 'MM', upMbps: 3, downMbps: 5, sharedUsers: 30, active: true, note: 'Multimedia' },
            { id: 'hp-tkr', name: 'TKR', prefix: 'TKR', upMbps: 2, downMbps: 5, sharedUsers: 30, active: true, note: 'Teknik Kendaraan Ringan' },
            { id: 'hp-ak', name: 'Akuntansi', prefix: 'AK', upMbps: 2, downMbps: 5, sharedUsers: 30, active: true, note: 'Akuntansi' },
            { id: 'hp-guru', name: 'Guru/Staf', prefix: 'GURU', upMbps: 10, downMbps: 20, sharedUsers: 20, active: true, note: 'Guru dan staf sekolah' }
        ];
        stateMigrated = true;
    }
    if (!Array.isArray(s.hotspotUsers)) {
        s.hotspotUsers = [
            { id: uid('hu'), username: 'siswa001', password: '12345', profileId: 'hp-tkjkt', fullName: 'Andi Pratama', nis: '6720240001', active: true, createdAt: nowIso(), sessionId: null },
            { id: uid('hu'), username: 'siswa002', password: '12345', profileId: 'hp-rpl', fullName: 'Budi Santoso', nis: '6720240002', active: true, createdAt: nowIso(), sessionId: null },
            { id: uid('hu'), username: 'guru01', password: 'guru123', profileId: 'hp-guru', fullName: 'Drs. Sutomo', nis: '', active: true, createdAt: nowIso(), sessionId: null }
        ];
        stateMigrated = true;
    }
    (s.clients || []).forEach((c) => {
        if (!Number.isFinite(Number(c.upMbps)) || !Number.isFinite(Number(c.downMbps))) {
            const legacy = Number(c.limit) || 0;            // kbps lama -> Mbps
            c.upMbps = legacy ? legacy / 1024 : 0;
            c.downMbps = legacy ? legacy / 1024 : 0;
            delete c.limit;
            stateMigrated = true;
        }
        if (c.note == null) c.note = '';
        if (c.source == null) c.source = 'manual';
        if (c.profileId == null) c.profileId = null;
    });
    (s.aps || []).forEach((ap, i) => {
        const fallback = DEFAULT_MAP_POSITIONS[i % DEFAULT_MAP_POSITIONS.length];
        if (!Number.isFinite(Number(ap.mapX))) {
            ap.mapX = Number.isFinite(Number(ap.x)) ? Math.round(Number(ap.x) * 10000) / 100 : fallback[0];
            stateMigrated = true;
        }
        if (!Number.isFinite(Number(ap.mapY))) {
            ap.mapY = Number.isFinite(Number(ap.y)) ? Math.round(Number(ap.y) * 10000) / 100 : fallback[1];
            stateMigrated = true;
        }
        if (!MAP_ZONES.includes(ap.zone)) {
            ap.zone = zoneFromLocation(ap.location);
            stateMigrated = true;
        }
        if (!ap.switchName) {
            ap.switchName = switchNameByLocation(ap.location);
            stateMigrated = true;
        }
        if (!ap.switchPort) {
            ap.switchPort = `Port ${4 + (i % 5) * 4}${ap.switchName === 'Switch Lab TJKT' || ['Library','Canteen','Lab Multimedia'].includes(ap.location) ? ' (PoE)' : ''}`;
            stateMigrated = true;
        }
        syncApMapCoords(ap);
    });
    return s;
}

function loadState() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(STATE_FILE)) {
        state = seedState();
        persistNow();
        console.log('[state] seeded data/state.json');
        return;
    }
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    state = applyDefaults(JSON.parse(raw));
    const pruned = pruneOldRecords();
    if (stateMigrated || pruned) {
        const migrated = stateMigrated;
        stateMigrated = false;
        persistNow();
        if (migrated) console.log('[state] migrated map coordinates (mapX/mapY/zone)');
        if (pruned) console.log(`[state] auto-hapus ${pruned} log/tiket lebih dari ${RETENTION_DAYS} hari`);
    }
}

function persistNow() {
    const snapshot = JSON.stringify(state, null, 2);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${STATE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, snapshot, 'utf8');
    fs.renameSync(tmp, STATE_FILE);
}

function save() {
    state.meta.updatedAt = nowIso();
    const snapshot = JSON.stringify(state, null, 2);
    saveChain = saveChain.then(() => new Promise((resolve, reject) => {
        const tmp = `${STATE_FILE}.${process.pid}.tmp`;
        fs.writeFile(tmp, snapshot, 'utf8', (err) => {
            if (err) return reject(err);
            fs.rename(tmp, STATE_FILE, (err2) => (err2 ? reject(err2) : resolve()));
        });
    })).catch((err) => console.error('[state] save failed:', err));
    return saveChain;
}

/* ------------------------------------------------------------------ logs */

function addLog(level, actor, action, target, detail) {
    state.logs.unshift({ id: uid('log'), ts: nowIso(), level, actor, action, target, detail });
    pruneOldRecords();
    state.logs = state.logs.slice(0, 800);
}

// ponytail: retensi 14 hari, prune saat load + tiap jam + tiap addLog. Pindah ke cron/DB kalau butuh arsip.
function pruneOldRecords() {
    const cutoff = Date.now() - RETENTION_MS;
    const keep = (r) => {
        const raw = r.ts != null ? r.ts : r.createdAt;
        const at = typeof raw === 'number' ? raw : Date.parse(raw || '');
        return !(at < cutoff);
    };
    const before = state.logs.length + state.tickets.length;
    state.logs = state.logs.filter(keep);
    state.tickets = state.tickets.filter(keep);
    return before - (state.logs.length + state.tickets.length);
}

/* --------------------------------------------------------------- sessions */

function parseCookies(req) {
    const header = req.headers.cookie || '';
    return header.split(';').reduce((acc, part) => {
        const idx = part.indexOf('=');
        if (idx > -1) acc[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
        return acc;
    }, {});
}

function currentUser(req) {
    const token = parseCookies(req)[SESSION_COOKIE];
    if (!token) return null;
    const session = sessions.get(token);
    if (!session) return null;
    if (session.expires < Date.now()) { sessions.delete(token); return null; }
    return state.users.find((u) => u.id === session.userId) || null;
}

function publicUser(user) {
    return { id: user.id, username: user.username, name: user.name, role: user.role };
}

function requireAuth(req, res) {
    const user = currentUser(req);
    if (!user) { apiError(res, 401, 'Sesi berakhir. Silakan login kembali.'); return null; }
    return user;
}

function requireAdmin(req, res) {
    const user = requireAuth(req, res);
    if (!user) return null;
    if (user.role !== 'admin') { apiError(res, 403, 'Akses ditolak: hanya Admin/Teknisi.'); return null; }
    return user;
}

function sanitizedState(user) {
    const s = {
        meta: { ...state.meta, now: nowIso(), serverUptime: Math.round(process.uptime()) },
        aps: state.aps,
        clients: state.clients,
        logs: state.logs.slice(0, 300),
        tickets: state.tickets,
        inventory: state.inventory,
        loans: state.loans,
        labSchedules: state.labSchedules,
        exam: state.exam,
        security: state.security,
        webBlocks: state.webBlocks,
        hotspotProfiles: state.hotspotProfiles,
        hotspotUsers: state.hotspotUsers.map(u => ({ ...u, password: u.password ? '********' : '' })),
        settings: {
            ...state.settings,
            router: { ...state.settings.router, password: state.settings.router.password ? '********' : '' }
        }
    };
    if (user.role === 'admin') {
        s.users = state.users.map(publicUser);
    }
    return s;
}

/* ------------------------------------------------------------ validation */

function validHost(value) {
    return typeof value === 'string' && value.length <= 253 && /^[A-Za-z0-9.-]+$/.test(value);
}

function syncApMapCoords(ap) {
    if (Number.isFinite(Number(ap.mapX)) && Number.isFinite(Number(ap.mapY))) {
        ap.x = +(Number(ap.mapX) / 100).toFixed(4);
        ap.y = +(Number(ap.mapY) / 100).toFixed(4);
    }
    return ap;
}

function normalizeAp(body) {
    const ap = {
        name: clean(body.name, 80),
        ip: clean(body.ip, 15),
        mac: clean(body.mac, 17).toUpperCase(),
        location: clean(body.location, 60) || 'Lainnya',
        type: clean(body.type, 30) || 'Ceiling',
        brand: clean(body.brand, 40) || 'Generic',
        status: ['online', 'offline', 'maintenance'].includes(body.status) ? body.status : 'online',
        snmpPort: Number(body.snmpPort) || 161,
        sshPort: Number(body.sshPort) || 22,
        apiPort: Number(body.apiPort) || 443,
        notes: clean(body.notes, 200),
        switchName: clean(body.switchName, 80) || switchNameByLocation(clean(body.location, 60) || 'Lainnya'),
        switchPort: clean(body.switchPort, 40) || '-',
        simulated: true
    };
    const hasX = body.mapX !== undefined && body.mapX !== null && body.mapX !== '';
    const hasY = body.mapY !== undefined && body.mapY !== null && body.mapY !== '';
    if (hasX || hasY) {
        const mx = Number(body.mapX), my = Number(body.mapY);
        if (!hasX || !hasY || !Number.isFinite(mx) || !Number.isFinite(my) || mx < 0 || mx > 100 || my < 0 || my > 100) {
            throw new Error('Koordinat peta (mapX/mapY) harus angka 0-100.');
        }
        ap.mapX = Math.round(mx * 100) / 100;
        ap.mapY = Math.round(my * 100) / 100;
    }
    if (body.zone !== undefined && body.zone !== '') {
        if (!MAP_ZONES.includes(body.zone)) throw new Error('Zona peta tidak valid.');
        ap.zone = body.zone;
    }
    if (!ap.name) throw new Error('Nama AP wajib diisi.');
    if (!isIPv4(ap.ip)) throw new Error('IP Address tidak valid.');
    if (ap.mac && !isMac(ap.mac)) throw new Error('Format MAC harus XX:XX:XX:XX:XX:XX.');
    for (const key of ['snmpPort', 'sshPort', 'apiPort']) {
        if (!Number.isInteger(ap[key]) || ap[key] < 1 || ap[key] > 65535) throw new Error(`Port ${key} tidak valid.`);
    }
    return syncApMapCoords(ap);
}

/* ------------------------------------------------------------ network ops */

function runCommand(command, args, timeoutMs) {
    return new Promise((resolve) => {
        let stdout = '';
        let stderr = '';
        let done = false;
        const child = spawn(command, args, { windowsHide: true });
        const timer = setTimeout(() => {
            if (!done) { done = true; child.kill(); resolve({ ok: false, timedOut: true, stdout, stderr }); }
        }, timeoutMs);
        child.stdout.on('data', (d) => { stdout += d.toString(); if (stdout.length > 20000) stdout = stdout.slice(0, 20000); });
        child.stderr.on('data', (d) => { stderr += d.toString(); });
        child.on('error', (err) => {
            if (done) return;
            done = true; clearTimeout(timer); resolve({ ok: false, error: err.message, stdout, stderr });
        });
        child.on('close', (code) => {
            if (done) return;
            done = true; clearTimeout(timer); resolve({ ok: code === 0, code, stdout, stderr });
        });
    });
}

async function pingHost(host) {
    if (!validHost(host)) throw new Error('Host tidak valid.');
    const args = process.platform === 'win32' ? ['-n', '1', '-w', '1500', host] : ['-c', '1', '-W', '2', host];
    const started = Date.now();
    const result = await runCommand('ping', args, 5000);
    const text = `${result.stdout}\n${result.stderr}`;
    const match = text.match(/time[=<]\s*(\d+(?:\.\d+)?)\s*ms/i);
    return {
        ok: result.ok || /TTL[=\s]/i.test(text),
        host,
        latencyMs: match ? Number(match[1]) : null,
        durationMs: Date.now() - started,
        output: text.trim().slice(0, 2000),
        source: 'live'
    };
}

function portCheck(host, port, timeoutMs = 3000) {
    return new Promise((resolve) => {
        if (!validHost(host)) return resolve({ ok: false, error: 'Host tidak valid.', source: 'live' });
        const p = Number(port);
        if (!Number.isInteger(p) || p < 1 || p > 65535) return resolve({ ok: false, error: 'Port tidak valid.', source: 'live' });
        const started = Date.now();
        const socket = new net.Socket();
        let settled = false;
        const finish = (result) => {
            if (settled) return;
            settled = true;
            socket.destroy();
            resolve({ host, port: p, ms: Date.now() - started, source: 'live', ...result });
        };
        socket.setTimeout(timeoutMs);
        socket.once('connect', () => finish({ ok: true, state: 'open' }));
        socket.once('timeout', () => finish({ ok: false, state: 'timeout', error: 'Timeout' }));
        socket.once('error', (err) => finish({ ok: false, state: 'closed', error: err.code || err.message }));
        socket.connect(p, host);
    });
}

async function tracerouteHost(host) {
    if (!validHost(host)) throw new Error('Host tidak valid.');
    const args = process.platform === 'win32' ? ['-d', '-h', '8', '-w', '500', host] : ['-n', '-m', '8', '-w', '1', host];
    const result = await runCommand(process.platform === 'win32' ? 'tracert' : 'traceroute', args, 20000);
    return {
        ok: result.ok,
        host,
        output: `${result.stdout}\n${result.stderr}`.trim().slice(0, 4000),
        timedOut: !!result.timedOut,
        source: 'live'
    };
}

function wakeOnLan(mac) {
    if (!isMac(mac)) throw new Error('MAC Address tidak valid.');
    const bytes = mac.split(':').map((x) => parseInt(x, 16));
    const packet = Buffer.alloc(6 + 16 * 6, 0xff);
    for (let i = 0; i < 16; i += 1) Buffer.from(bytes).copy(packet, 6 + i * 6);
    return new Promise((resolve) => {
        const socket = dgram.createSocket('udp4');
        let sent = 0;
        const finish = (error) => {
            try { socket.close(); } catch (e) {}
            resolve({ ok: !error, mac: mac.toUpperCase(), target: '255.255.255.255:9', source: 'live', note: 'Magic packet terkirim; WoL tidak memberi konfirmasi status PC.', error: error || undefined });
        };
        socket.once('error', (err) => finish(err.message));
        socket.bind(() => {
            try {
                socket.setBroadcast(true);
                socket.send(packet, 9, '255.255.255.255', (err) => {
                    if (err) return finish(err.message);
                    sent += 1;
                    socket.send(packet, 7, '255.255.255.255', (err2) => finish(err2 ? err2.message : null));
                });
            } catch (err) { finish(err.message); }
        });
        setTimeout(() => { if (!sent) finish('Tidak ada paket terkirim.'); }, 2500);
    });
}

/* ---------------------------------------------------------------- actions */

async function scanAccessPoints() {
    const live = state.settings.networkMode === 'live';
    const started = Date.now();
    const results = [];
    if (live) {
        const queue = [...state.aps];
        const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
            while (queue.length) {
                const ap = queue.shift();
                const ping = await pingHost(ap.ip);
                ap.status = ping.ok ? 'online' : 'offline';
                ap.lastSeen = Date.now();
                ap.simulated = false;
                results.push({ id: ap.id, name: ap.name, ip: ap.ip, ok: ping.ok, latencyMs: ping.latencyMs, source: 'live' });
            }
        });
        await Promise.all(workers);
    } else {
        for (const ap of state.aps) {
            if (ap.status !== 'maintenance') {
                ap.status = ap.status === 'offline' ? 'offline' : 'online';
                ap.lastSeen = Date.now();
            }
            ap.simulated = true;
            results.push({ id: ap.id, name: ap.name, ip: ap.ip, ok: ap.status === 'online', source: 'simulated' });
        }
    }
    addLog('info', 'admin', 'scan_all', `${state.aps.length} AP`, `Scan ${live ? 'live ICMP' : 'simulasi'} selesai dalam ${Date.now() - started} ms`);
    await save();
    return { mode: live ? 'live' : 'simulation', source: live ? 'live' : 'simulated', durationMs: Date.now() - started, results };
}

const INV_CATEGORIES = ['Perangkat Jaringan', 'Access Point', 'Komputer/PC', 'Kabel & Aksesoris', 'Alat Praktik', 'Lainnya'];
const INV_UNITS = ['Unit', 'Pcs', 'Roll', 'Meter', 'Box'];
const INV_CONDITIONS = ['Baik', 'Rusak Ringan', 'Rusak Berat', 'Hilang'];
const INV_STATUSES = ['Tersedia', 'Terpasang', 'Dipinjam', 'Perbaikan'];

function nextInventoryCode(category) {
    const prefix = { 'Perangkat Jaringan': 'NET', 'Access Point': 'AP', 'Komputer/PC': 'PC', 'Kabel & Aksesoris': 'KBL', 'Alat Praktik': 'ALT', 'Lainnya': 'INV' }[category] || 'INV';
    let n = 1;
    while ((state.inventory || []).some((x) => x.code === `INV-${prefix}-${String(n).padStart(3, '0')}`)) n += 1;
    return `INV-${prefix}-${String(n).padStart(3, '0')}`;
}

function normalizeInventory(body, current = null) {
    const name = clean(body.name, 100);
    if (name.length < 2) throw new Error('Nama barang minimal 2 karakter.');
    const category = INV_CATEGORIES.includes(body.category) ? body.category : (current?.category || 'Lainnya');
    const qtyRaw = body.qty === '' || body.qty == null ? (current?.qty ?? 1) : body.qty;
    const qty = Number(qtyRaw);
    if (!Number.isInteger(qty) || qty < 0 || qty > 100000) throw new Error('Jumlah harus bilangan bulat 0-100000.');
    const code = (clean(body.code, 40).toUpperCase() || current?.code || nextInventoryCode(category));
    if (!/^[A-Z0-9][A-Z0-9._/-]{2,39}$/.test(code)) throw new Error('Kode barang tidak valid (huruf/angka/._-).');
    const acquiredAt = clean(body.acquiredAt, 10);
    if (acquiredAt && !/^\d{4}-\d{2}-\d{2}$/.test(acquiredAt)) throw new Error('Tanggal masuk harus YYYY-MM-DD.');
    return {
        code,
        name,
        category,
        brand: clean(body.brand, 60) || 'Generic',
        serialNumber: clean(body.serialNumber, 60).toUpperCase(),
        qty,
        unit: INV_UNITS.includes(body.unit) ? body.unit : (current?.unit || 'Unit'),
        location: clean(body.location, 60) || current?.location || 'Gudang IT',
        condition: INV_CONDITIONS.includes(body.condition) ? body.condition : (current?.condition || 'Baik'),
        status: INV_STATUSES.includes(body.status) ? body.status : (current?.status || 'Tersedia'),
        pic: clean(body.pic, 80),
        acquiredAt,
        notes: clean(body.notes, 300),
        updatedAt: nowIso()
    };
}

const LAB_DAYS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const LAB_STATUSES = ['Terjadwal', 'Berlangsung', 'Selesai'];

function normalizeLabSchedule(body) {
    const sch = {
        labName: clean(body.labName, 60),
        day: LAB_DAYS.includes(body.day) ? body.day : '',
        timeStart: clean(body.timeStart, 5),
        timeEnd: clean(body.timeEnd, 5),
        className: clean(body.className, 40),
        teacher: clean(body.teacher, 60),
        subject: clean(body.subject, 80),
        status: LAB_STATUSES.includes(body.status) ? body.status : 'Terjadwal'
    };
    if (!sch.labName) throw new Error('Nama lab wajib diisi.');
    if (!sch.day) throw new Error('Hari tidak valid (Senin-Sabtu).');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(sch.timeStart) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(sch.timeEnd)) throw new Error('Jam harus format HH:MM.');
    if (sch.timeEnd <= sch.timeStart) throw new Error('Jam selesai harus setelah jam mulai.');
    if (!sch.className) throw new Error('Kelas wajib diisi.');
    return sch;
}

function normalizeClient(body, existing = {}) {
    const c = {
        hostname: clean(body.hostname, 60),
        ip: clean(body.ip, 15),
        mac: clean(body.mac, 17).toUpperCase(),
        apId: clean(body.apId, 40) || existing.apId || '',
        upMbps: Number(body.upMbps),
        downMbps: Number(body.downMbps),
        note: clean(body.note, 120)
    };
    if (!c.hostname) throw new Error('Nama client wajib diisi.');
    if (!isIPv4(c.ip)) throw new Error('IP address tidak valid.');
    if (c.mac && !isMac(c.mac)) throw new Error('Format MAC harus AA:BB:CC:DD:EE:FF.');
    for (const [label, v] of [['Max Upload', c.upMbps], ['Max Download', c.downMbps]]) {
        if (!Number.isFinite(v) || v < 0 || v > 1000) throw new Error(`${label} harus angka 0–1000 Mbps (0 = unlimited).`);
    }
    return c;
}

function assertClientUnique(c, selfId) {
    const dupIp = state.clients.find((x) => x.id !== selfId && x.ip === c.ip);
    if (dupIp) throw new Error(`IP ${c.ip} sudah dipakai ${dupIp.hostname}.`);
    if (c.mac) {
        const dupMac = state.clients.find((x) => x.id !== selfId && x.mac === c.mac);
        if (dupMac) throw new Error(`MAC ${c.mac} sudah dipakai ${dupMac.hostname}.`);
    }
}

async function handleAction(user, action, payload = {}) {
    const actor = user.username;
    const adminOnly = ['add_ap', 'update_ap', 'update_ap_position', 'delete_ap', 'reboot_ap', 'discover', 'scan_aps', 'kick_client', 'block_client', 'unblock_client', 'add_client', 'update_client', 'delete_client', 'add_profile', 'update_profile', 'delete_profile', 'add_hotspot_user', 'update_hotspot_user', 'delete_hotspot_user', 'generate_hotspot_users', 'hotspot_login', 'hotspot_logout', 'update_settings', 'add_ticket', 'update_ticket', 'security_scan', 'add_web_block', 'remove_web_block', 'toggle_web_block', 'add_user', 'update_user_role', 'delete_user', 'clear_logs', 'add_inventory', 'edit_inventory', 'delete_inventory', 'update_inventory_status', 'import_inventory_from_ap', 'add_loan', 'return_loan', 'delete_loan', 'add_lab_schedule', 'edit_lab_schedule', 'delete_lab_schedule'];
    const tuAllowed = ['add_inventory', 'edit_inventory', 'delete_inventory', 'update_inventory_status', 'import_inventory_from_ap', 'add_loan', 'return_loan', 'delete_loan', 'add_lab_schedule', 'edit_lab_schedule', 'delete_lab_schedule'];
    if (adminOnly.includes(action) && user.role !== 'admin' && !(user.role === 'tu' && tuAllowed.includes(action))) {
        return { status: 403, body: { ok: false, error: user.role === 'tu' ? 'Akses ditolak: Staf TU hanya boleh inventaris & peminjaman lab.' : 'Akses ditolak: hanya Admin/Teknisi.' } };
    }

    switch (action) {
        case 'add_ap': {
            const ap = normalizeAp(payload);
            if (state.aps.some((x) => x.ip === ap.ip)) throw new Error('IP Address sudah dipakai AP lain.');
            ap.id = uid('ap');
            ap.uptime = '0d 00h';
            ap.lastSeen = Date.now();
            if (!Number.isFinite(ap.mapX)) {
                const pos = DEFAULT_MAP_POSITIONS[state.aps.length % DEFAULT_MAP_POSITIONS.length];
                ap.mapX = pos[0];
                ap.mapY = pos[1];
            }
            if (!ap.zone) ap.zone = zoneFromLocation(ap.location);
            syncApMapCoords(ap);
            state.aps.push(ap);
            addLog('info', actor, 'add_ap', ap.name, `AP baru ${ap.ip} · ${ap.location}`);
            await save();
            return { body: { ok: true, ap, message: 'AP ditambahkan.' } };
        }
        case 'update_ap': {
            const idx = state.aps.findIndex((x) => x.id === payload.id);
            if (idx < 0) throw new Error('AP tidak ditemukan.');
            const ap = normalizeAp({ ...state.aps[idx], ...payload });
            if (state.aps.some((x) => x.id !== payload.id && x.ip === ap.ip)) throw new Error('IP Address sudah dipakai AP lain.');
            state.aps[idx] = { ...state.aps[idx], ...ap };
            syncApMapCoords(state.aps[idx]);
            addLog('info', actor, 'update_ap', ap.name, `Data AP diperbarui (${ap.ip})`);
            await save();
            return { body: { ok: true, ap: state.aps[idx], message: 'AP diperbarui.' } };
        }
        case 'update_ap_position': {
            const ap = state.aps.find((x) => x.id === payload.id);
            if (!ap) throw new Error('AP tidak ditemukan.');
            const x = Number(payload.mapX);
            const y = Number(payload.mapY);
            if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 100 || y < 0 || y > 100) {
                throw new Error('Koordinat peta harus angka 0-100.');
            }
            if (payload.zone !== undefined && !MAP_ZONES.includes(payload.zone)) throw new Error('Zona peta tidak valid.');
            ap.mapX = Math.round(x * 100) / 100;
            ap.mapY = Math.round(y * 100) / 100;
            if (payload.zone) ap.zone = payload.zone;
            syncApMapCoords(ap);
            addLog('info', actor, 'update_ap_position', ap.name, `Posisi peta (${ap.mapX}%, ${ap.mapY}%) · zona ${ap.zone}`);
            await save();
            return { body: { ok: true, ap, message: 'Posisi AP berhasil disimpan.' } };
        }
        case 'delete_ap': {
            const ap = state.aps.find((x) => x.id === payload.id);
            if (!ap) throw new Error('AP tidak ditemukan.');
            state.aps = state.aps.filter((x) => x.id !== payload.id);
            state.clients = state.clients.filter((c) => c.apId !== payload.id);
            addLog('warning', actor, 'delete_ap', ap.name, `AP ${ap.ip} dihapus`);
            await save();
            return { body: { ok: true, message: 'AP dihapus.' } };
        }
        case 'reboot_ap': {
            const ap = state.aps.find((x) => x.id === payload.id);
            if (!ap) throw new Error('AP tidak ditemukan.');
            ap.status = 'online';
            ap.lastSeen = Date.now();
            addLog('warning', actor, 'reboot', ap.name, `Reboot dikirim ke ${ap.ip} (${state.settings.networkMode === 'live' ? 'live API belum terkonfigurasi' : 'simulasi lokal'})`);
            await save();
            return { body: { ok: true, simulated: true, message: `Reboot ${ap.name} diantrikan. Mode ${state.settings.networkMode}; integrasi MikroTik/SNMP belum aktif.` } };
        }
        case 'discover': {
            const found = [
                { name: 'AP-LAB-RPL-02', ip: '192.168.10.22', mac: 'AA:BB:CC:10:02:02', location: 'Lab RPL' },
                { name: 'AP-GUDANG', ip: '192.168.10.91', mac: 'AA:BB:CC:10:09:01', location: 'Gudang' }
            ].filter((x) => !state.aps.some((a) => a.ip === x.ip));
            addLog('info', actor, 'discover', 'LAN', `${found.length} kandidat AP ditemukan (simulasi)`);
            await save();
            return { body: { ok: true, source: 'simulated', found, message: `${found.length} kandidat AP ditemukan (simulasi). Tambahkan manual untuk mengelola.` } };
        }
        case 'scan_aps': {
            const result = await scanAccessPoints();
            return { body: { ok: true, ...result, message: `Scan selesai (${result.source}).` } };
        }
        case 'kick_client': {
            const c = state.clients.find((x) => x.id === payload.id);
            if (!c) throw new Error('Client tidak ditemukan.');
            c.online = false;
            addLog('warning', actor, 'kick_client', c.hostname, `${c.ip} diputus dari ${c.apId}`);
            await save();
            return { body: { ok: true, message: `${c.hostname} diputus.` } };
        }
        case 'block_client': {
            const c = state.clients.find((x) => x.id === payload.id);
            if (!c) throw new Error('Client tidak ditemukan.');
            c.blocked = true; c.online = false;
            addLog('warning', actor, 'block_client', c.hostname, `MAC ${c.mac} diblokir`);
            await save();
            return { body: { ok: true, message: `${c.hostname} diblokir.` } };
        }
        case 'unblock_client': {
            const c = state.clients.find((x) => x.id === payload.id);
            if (!c) throw new Error('Client tidak ditemukan.');
            c.blocked = false;
            addLog('info', actor, 'unblock_client', c.hostname, `MAC ${c.mac} dibuka`);
            await save();
            return { body: { ok: true, message: `${c.hostname} dibuka.` } };
        }
        case 'add_client': {
            const c = normalizeClient(payload);
            assertClientUnique(c, null);
            const entry = {
                id: uid('cl'),
                ...c,
                rssi: 0, tx: 0, rx: 0,
                blocked: payload.status === 'nonaktif',
                online: false,
                lastSeen: Date.now(),
                source: 'manual', profileId: null
            };
            state.clients.push(entry);
            addLog('info', actor, 'add_client', entry.hostname, `${entry.ip} · Up ${entry.upMbps} Mbps / Down ${entry.downMbps} Mbps`);
            await save();
            return { body: { ok: true, client: entry, message: `${entry.hostname} ditambahkan (Up ${entry.upMbps} / Down ${entry.downMbps} Mbps).` } };
        }
        case 'update_client': {
            const idx = state.clients.findIndex((x) => x.id === payload.id);
            if (idx < 0) throw new Error('Client tidak ditemukan.');
            const current = state.clients[idx];
            const c = normalizeClient({ ...current, ...payload }, current);
            assertClientUnique(c, current.id);
            const updated = {
                ...current,
                ...c,
                blocked: payload.status ? payload.status === 'nonaktif' : current.blocked
            };
            if (updated.blocked) updated.online = false;
            state.clients[idx] = updated;
            addLog('info', actor, 'update_client', updated.hostname, `Up ${updated.upMbps} Mbps / Down ${updated.downMbps} Mbps · ${updated.blocked ? 'Nonaktif' : 'Aktif'}`);
            await save();
            return { body: { ok: true, client: updated, message: `Bandwidth ${updated.hostname} diperbarui (Up ${updated.upMbps} / Down ${updated.downMbps} Mbps).` } };
        }
        case 'delete_client': {
            const c = state.clients.find((x) => x.id === payload.id);
            if (!c) throw new Error('Client tidak ditemukan.');
            state.clients = state.clients.filter((x) => x.id !== payload.id);
            addLog('warning', actor, 'delete_client', c.hostname, `${c.ip} dihapus dari daftar`);
            await save();
            return { body: { ok: true, message: `${c.hostname} dihapus.` } };
        }
        /* --- Hotspot: Profile / Jurusan CRUD --- */
        case 'add_profile': {
            const name = clean(payload.name, 60);
            if (!name) throw new Error('Nama jurusan wajib diisi.');
            const prefix = clean(payload.prefix, 10).toUpperCase();
            if (state.hotspotProfiles.some(p => p.name.toLowerCase() === name.toLowerCase())) throw new Error(`Jurusan ${name} sudah ada.`);
            const up = Number(payload.upMbps), down = Number(payload.downMbps);
            if (!Number.isFinite(up) || up < 0 || up > 1000) throw new Error('Max Upload 0–1000 Mbps.');
            if (!Number.isFinite(down) || down < 0 || down > 1000) throw new Error('Max Download 0–1000 Mbps.');
            const shared = Number(payload.sharedUsers) || 1;
            if (shared < 1 || shared > 999) throw new Error('Shared users 1–999.');
            const p = { id: uid('hp'), name, prefix, upMbps: up, downMbps: down, sharedUsers: shared, active: payload.active !== false, note: clean(payload.note, 120) };
            state.hotspotProfiles.push(p);
            addLog('info', actor, 'add_profile', p.name, `Up ${p.upMbps} / Down ${p.downMbps} Mbps · shared ${p.sharedUsers}`);
            await save();
            return { body: { ok: true, profile: p, message: `Jurusan ${p.name} ditambahkan.` } };
        }
        case 'update_profile': {
            const idx = state.hotspotProfiles.findIndex(p => p.id === payload.id);
            if (idx < 0) throw new Error('Jurusan tidak ditemukan.');
            const cur = state.hotspotProfiles[idx];
            const name = clean(payload.name, 60);
            if (!name) throw new Error('Nama jurusan wajib diisi.');
            if (state.hotspotProfiles.some(p => p.id !== cur.id && p.name.toLowerCase() === name.toLowerCase())) throw new Error(`Jurusan ${name} sudah ada.`);
            const up = Number(payload.upMbps), down = Number(payload.downMbps);
            if (!Number.isFinite(up) || up < 0 || up > 1000) throw new Error('Max Upload 0–1000 Mbps.');
            if (!Number.isFinite(down) || down < 0 || down > 1000) throw new Error('Max Download 0–1000 Mbps.');
            const shared = Number(payload.sharedUsers) || 1;
            const p = { ...cur, name, prefix: clean(payload.prefix, 10).toUpperCase() || cur.prefix, upMbps: up, downMbps: down, sharedUsers: shared, active: payload.active !== undefined ? !!payload.active : cur.active, note: clean(payload.note, 120) };
            state.hotspotProfiles[idx] = p;
            // Auto-update all hotspot clients in this profile
            let updated = 0;
            state.clients.forEach(c => {
                if (c.profileId === p.id && c.source === 'hotspot') {
                    c.upMbps = p.upMbps; c.downMbps = p.downMbps; updated++;
                }
            });
            addLog('info', actor, 'update_profile', p.name, `Up ${p.upMbps} / Down ${p.downMbps} Mbps${updated ? ` · ${updated} client diupdate` : ''}`);
            await save();
            return { body: { ok: true, profile: p, message: `Jurusan ${p.name} diperbarui${updated ? `, ${updated} client sync` : ''}.` } };
        }
        case 'delete_profile': {
            const p = state.hotspotProfiles.find(x => x.id === payload.id);
            if (!p) throw new Error('Jurusan tidak ditemukan.');
            const userCount = state.hotspotUsers.filter(u => u.profileId === p.id).length;
            if (userCount > 0) throw new Error(`Tidak bisa hapus: masih ada ${userCount} user di jurusan ini.`);
            state.hotspotProfiles = state.hotspotProfiles.filter(x => x.id !== payload.id);
            addLog('warning', actor, 'delete_profile', p.name, 'Jurusan dihapus');
            await save();
            return { body: { ok: true, message: `Jurusan ${p.name} dihapus.` } };
        }
        /* --- Hotspot: User WiFi CRUD + Generate --- */
        case 'add_hotspot_user': {
            const username = clean(payload.username, 30);
            if (!username) throw new Error('Username wajib diisi.');
            const password = clean(payload.password, 30);
            if (!password) throw new Error('Password wajib diisi.');
            if (state.hotspotUsers.some(u => u.username.toLowerCase() === username.toLowerCase())) throw new Error(`Username ${username} sudah ada.`);
            const profileId = clean(payload.profileId, 40);
            const prof = state.hotspotProfiles.find(p => p.id === profileId);
            if (!prof) throw new Error('Jurusan/profile tidak ditemukan.');
            const u = { id: uid('hu'), username, password, profileId, fullName: clean(payload.fullName, 60), nis: clean(payload.nis, 20), active: payload.active !== false, createdAt: nowIso(), sessionId: null };
            state.hotspotUsers.push(u);
            addLog('info', actor, 'add_hotspot_user', u.username, `${prof.name} · ${u.fullName}`);
            await save();
            return { body: { ok: true, user: { ...u, password: '********' }, message: `User ${u.username} ditambahkan ke ${prof.name}.` } };
        }
        case 'update_hotspot_user': {
            const idx = state.hotspotUsers.findIndex(u => u.id === payload.id);
            if (idx < 0) throw new Error('User tidak ditemukan.');
            const cur = state.hotspotUsers[idx];
            const username = clean(payload.username, 30);
            if (!username) throw new Error('Username wajib diisi.');
            if (state.hotspotUsers.some(u => u.id !== cur.id && u.username.toLowerCase() === username.toLowerCase())) throw new Error(`Username ${username} sudah ada.`);
            const profileId = clean(payload.profileId, 40);
            if (!state.hotspotProfiles.find(p => p.id === profileId)) throw new Error('Jurusan/profile tidak ditemukan.');
            const password = payload.password && payload.password !== '********' ? clean(payload.password, 30) : cur.password;
            const u = { ...cur, username, password, profileId, fullName: clean(payload.fullName, 60), nis: clean(payload.nis, 20), active: payload.active !== undefined ? !!payload.active : cur.active };
            state.hotspotUsers[idx] = u;
            addLog('info', actor, 'update_hotspot_user', u.username, `Profile: ${state.hotspotProfiles.find(p=>p.id===profileId)?.name}`);
            await save();
            return { body: { ok: true, user: { ...u, password: '********' }, message: `User ${u.username} diperbarui.` } };
        }
        case 'delete_hotspot_user': {
            const u = state.hotspotUsers.find(x => x.id === payload.id);
            if (!u) throw new Error('User tidak ditemukan.');
            // Logout if active
            if (u.sessionId) {
                state.clients = state.clients.filter(c => c.id !== u.sessionId);
            }
            state.hotspotUsers = state.hotspotUsers.filter(x => x.id !== payload.id);
            addLog('warning', actor, 'delete_hotspot_user', u.username, 'User dihapus');
            await save();
            return { body: { ok: true, message: `User ${u.username} dihapus.` } };
        }
        case 'generate_hotspot_users': {
            const profileId = clean(payload.profileId, 40);
            const prof = state.hotspotProfiles.find(p => p.id === profileId);
            if (!prof) throw new Error('Jurusan tidak ditemukan.');
            const count = Number(payload.count) || 0;
            if (count < 1 || count > 200) throw new Error('Jumlah 1–200.');
            const prefix = clean(payload.prefix, 10) || prof.prefix.toLowerCase();
            const passDefault = clean(payload.password, 30) || '12345';
            const startNum = Number(payload.startNum) || 1;
            const created = [];
            for (let i = 0; i < count; i++) {
                const num = String(startNum + i).padStart(3, '0');
                const username = `${prefix}${num}`;
                if (state.hotspotUsers.some(u => u.username.toLowerCase() === username.toLowerCase())) continue;
                const u = { id: uid('hu'), username, password: passDefault, profileId, fullName: `${prof.name} ${num}`, nis: '', active: true, createdAt: nowIso(), sessionId: null };
                state.hotspotUsers.push(u);
                created.push(u);
            }
            addLog('info', actor, 'generate_hotspot_users', prof.name, `${created.length} user dibuat (${prefix}001–${prefix}${String(startNum + created.length - 1).padStart(3, '0')})`);
            await save();
            return { body: { ok: true, count: created.length, message: `${created.length} user dibuat untuk ${prof.name}.` } };
        }
        /* --- Hotspot: Login/Logout (Captive Portal simulation) --- */
        case 'hotspot_login': {
            const username = clean(payload.username, 30);
            const password = clean(payload.password, 30);
            const u = state.hotspotUsers.find(x => x.username.toLowerCase() === username.toLowerCase());
            if (!u || u.password !== password) throw new Error('Username atau password salah.');
            if (!u.active) throw new Error('Akun dinonaktifkan.');
            const prof = state.hotspotProfiles.find(p => p.id === u.profileId);
            if (!prof || !prof.active) throw new Error('Jurusan tidak aktif.');
            if (u.sessionId) throw new Error('Sudah login. Logout dulu.');
            // Check shared users limit
            const activeInProfile = state.hotspotUsers.filter(x => x.profileId === prof.id && x.sessionId).length;
            if (activeInProfile >= prof.sharedUsers) throw new Error(`Kuota ${prof.name} penuh (${prof.sharedUsers} user).`);
            // Create client entry
            const ip = `10.10.${state.hotspotProfiles.indexOf(prof) + 1}.${100 + Math.floor(Math.random() * 150)}`;
            const mac = Array.from({ length: 6 }, () => Math.floor(Math.random() * 256).toString(16).padStart(2, '0').toUpperCase()).join(':');
            const client = {
                id: uid('cl'), hostname: u.fullName || u.username, ip, mac,
                apId: '', rssi: -50 - Math.floor(Math.random() * 30), tx: 0.5, rx: 2.0,
                upMbps: prof.upMbps, downMbps: prof.downMbps,
                blocked: false, online: true, lastSeen: Date.now(),
                source: 'hotspot', profileId: prof.id, note: `Hotspot: ${prof.name}`,
                hotspotUserId: u.id
            };
            state.clients.push(client);
            u.sessionId = client.id;
            addLog('info', actor, 'hotspot_login', u.username, `${prof.name} · ${ip} · Up ${prof.upMbps}/Down ${prof.downMbps} Mbps`);
            await save();
            return { body: { ok: true, client, message: `Login berhasil. ${u.fullName} (${prof.name}) — Up ${prof.upMbps}/Down ${prof.downMbps} Mbps.` } };
        }
        case 'hotspot_logout': {
            const u = state.hotspotUsers.find(x => x.id === payload.userId);
            if (!u) throw new Error('User tidak ditemukan.');
            if (!u.sessionId) throw new Error('User tidak sedang login.');
            const client = state.clients.find(c => c.id === u.sessionId);
            state.clients = state.clients.filter(c => c.id !== u.sessionId);
            u.sessionId = null;
            addLog('info', actor, 'hotspot_logout', u.username, client ? `${client.ip} logout` : 'Logout');
            await save();
            return { body: { ok: true, message: `${u.username} logout.` } };
        }
        case 'exam_mode': {
            const active = !!payload.active;
            const labs = Array.isArray(payload.labs) ? payload.labs.map((x) => clean(x, 60)).filter(Boolean) : [];
            state.exam = { active, labs, startedAt: active ? nowIso() : null, startedBy: active ? actor : null };
            addLog('warning', actor, 'exam_mode', active ? (labs.join(', ') || 'Semua lab') : 'OFF', active ? 'Mode ujian diaktifkan' : 'Mode ujian dimatikan');
            await save();
            return { body: { ok: true, message: active ? 'Exam Mode aktif.' : 'Exam Mode nonaktif.' } };
        }
        case 'update_settings': {
            const p = payload;
            if (p.pollingInterval != null) {
                const v = Number(p.pollingInterval);
                if (!Number.isInteger(v) || v < 5 || v > 3600) throw new Error('Interval polling harus 5–3600 detik.');
                state.settings.pollingInterval = v;
            }
            if (p.networkMode) state.settings.networkMode = p.networkMode === 'live' ? 'live' : 'simulation';
            if (p.schoolStart) state.settings.schoolStart = clean(p.schoolStart, 5);
            if (p.schoolEnd) state.settings.schoolEnd = clean(p.schoolEnd, 5);
            if (p.ssidStudent) state.settings.ssidStudent = clean(p.ssidStudent, 32);
            if (p.ssidStaff) state.settings.ssidStaff = clean(p.ssidStaff, 32);
            if (Array.isArray(p.cbtServers)) state.settings.cbtServers = p.cbtServers.map((x) => clean(x, 15)).filter(isIPv4);
            state.settings.alarmEnabled = p.alarmEnabled == null ? state.settings.alarmEnabled : !!p.alarmEnabled;
            if (p.router) {
                state.settings.router = {
                    ...state.settings.router,
                    host: clean(p.router.host, 60) || state.settings.router.host,
                    port: Number(p.router.port) || state.settings.router.port,
                    username: clean(p.router.username, 40) || state.settings.router.username,
                    api: ['rest', 'api', 'ssh'].includes(p.router.api) ? p.router.api : state.settings.router.api
                };
                if (p.router.password) state.settings.router.password = String(p.router.password).slice(0, 100);
            }
            if (p.snmp) {
                state.settings.snmp = {
                    community: clean(p.snmp.community, 40) || state.settings.snmp.community,
                    version: ['2c', '3'].includes(p.snmp.version) ? p.snmp.version : state.settings.snmp.version
                };
            }
            addLog('info', actor, 'update_settings', 'Konfigurasi', `Mode jaringan: ${state.settings.networkMode}; polling ${state.settings.pollingInterval}s`);
            await save();
            return { body: { ok: true, settings: sanitizedState(user).settings, message: 'Pengaturan disimpan.' } };
        }
        case 'security_scan': {
            const findings = [];
            const ipMap = new Map();
            state.aps.forEach((ap) => ipMap.set(ap.ip, [...(ipMap.get(ap.ip) || []), ap]));
            for (const [ip, list] of ipMap) {
                if (list.length > 1) findings.push({ id: uid('find'), type: 'ip_conflict', severity: 'high', title: 'IP Conflict', detail: `${ip} dipakai ${list.length} AP`, target: list.map((a) => a.name).join(', '), source: 'simulated', ts: nowIso() });
            }
            const macMap = new Map();
            state.clients.forEach((c) => macMap.set(c.mac, [...(macMap.get(c.mac) || []), c]));
            for (const [mac, list] of macMap) {
                if (list.length > 1) findings.push({ id: uid('find'), type: 'duplicate_mac', severity: 'high', title: 'MAC Duplikat', detail: `MAC ${mac} muncul ${list.length}x`, target: list.map((c) => c.hostname).join(', '), source: 'simulated', ts: nowIso() });
            }
            state.clients.filter((c) => c.online && /^[0-9A-F]{2}:[0-9A-F]{2}:[0-9A-F]{2}/.test(c.mac) && (parseInt(c.mac.slice(0, 2), 16) & 2)).forEach((c) => {
                findings.push({ id: uid('find'), type: 'suspicious_mac', severity: 'medium', title: 'MAC Lokal/Random', detail: `${c.mac} memakai locally administered address`, target: c.hostname, source: 'simulated', ts: nowIso() });
            });
            state.security.rogues.forEach((r) => findings.push({ id: uid('find'), type: 'rogue_ap', severity: 'high', title: 'Rogue AP', detail: `${r.ssid} (${r.bssid}) kanal ${r.channel}, RSSI ${r.rssi} dBm`, target: r.ssid, source: 'simulated', ts: r.seenAt }));
            state.security.findings = findings;
            state.security.lastScan = nowIso();
            addLog('warning', actor, 'security_scan', 'Jaringan', `${findings.length} temuan keamanan (simulasi analisis)`);
            await save();
            return { body: { ok: true, findings, source: 'simulated', message: `${findings.length} temuan keamanan.` } };
        }
        case 'add_ticket': {
            const ap = state.aps.find((x) => x.id === payload.apId);
            if (!ap) throw new Error('AP tidak ditemukan.');
            const ticket = {
                id: uid('tkt'),
                apId: ap.id,
                issue: clean(payload.issue, 60) || 'Lainnya',
                technician: clean(payload.technician, 60) || 'Belum ditentukan',
                startDate: clean(payload.startDate, 10) || new Date().toISOString().slice(0, 10),
                status: ['open', 'in_progress', 'resolved'].includes(payload.status) ? payload.status : 'open',
                notes: clean(payload.notes, 300),
                createdAt: nowIso()
            };
            state.tickets.unshift(ticket);
            if (ap.status !== 'maintenance') ap.status = 'maintenance';
            addLog('info', actor, 'ticket_add', ap.name, `Tiket ${ticket.issue} · ${ticket.technician}`);
            await save();
            return { body: { ok: true, ticket, message: 'Tiket maintenance dibuat.' } };
        }
        case 'update_ticket': {
            const ticket = state.tickets.find((x) => x.id === payload.id);
            if (!ticket) throw new Error('Tiket tidak ditemukan.');
            if (['open', 'in_progress', 'resolved'].includes(payload.status)) ticket.status = payload.status;
            if (payload.technician != null) ticket.technician = clean(payload.technician, 60);
            if (payload.notes != null) ticket.notes = clean(payload.notes, 300);
            addLog('info', actor, 'ticket_update', ticket.id, `Status: ${ticket.status}`);
            await save();
            return { body: { ok: true, ticket, message: 'Tiket diperbarui.' } };
        }
        case 'add_inventory': {
            const item = normalizeInventory(payload);
            if (state.inventory.some((x) => x.code === item.code)) throw new Error('Kode barang sudah dipakai.');
            item.id = uid('inv');
            state.inventory.unshift(item);
            addLog('info', actor, 'add_inventory', item.code, `${item.name} · ${item.qty} ${item.unit} · ${item.location}`);
            await save();
            return { body: { ok: true, item, message: 'Barang ditambahkan.' } };
        }
        case 'edit_inventory': {
            const idx = state.inventory.findIndex((x) => x.id === payload.id);
            if (idx < 0) throw new Error('Barang tidak ditemukan.');
            const item = normalizeInventory({ ...state.inventory[idx], ...payload }, state.inventory[idx]);
            if (state.inventory.some((x) => x.id !== payload.id && x.code === item.code)) throw new Error('Kode barang sudah dipakai.');
            item.id = state.inventory[idx].id;
            state.inventory[idx] = item;
            addLog('info', actor, 'edit_inventory', item.code, `${item.name} diperbarui · ${item.qty} ${item.unit} · ${item.location}`);
            await save();
            return { body: { ok: true, item, message: 'Barang diperbarui.' } };
        }
        case 'delete_inventory': {
            const item = state.inventory.find((x) => x.id === payload.id);
            if (!item) throw new Error('Barang tidak ditemukan.');
            state.inventory = state.inventory.filter((x) => x.id !== payload.id);
            addLog('warning', actor, 'delete_inventory', item.code, `${item.name} dihapus`);
            await save();
            return { body: { ok: true, message: 'Barang dihapus.' } };
        }
        case 'update_inventory_status': {
            const item = state.inventory.find((x) => x.id === payload.id);
            if (!item) throw new Error('Barang tidak ditemukan.');
            if (!INV_STATUSES.includes(payload.status)) throw new Error('Status barang tidak valid.');
            const old = item.status;
            item.status = payload.status;
            if (payload.pic !== undefined) item.pic = clean(payload.pic, 80);
            item.updatedAt = nowIso();
            addLog('info', actor, 'update_inventory_status', item.code, `Status ${old} -> ${item.status}`);
            await save();
            return { body: { ok: true, item, message: 'Status barang diperbarui.' } };
        }
        case 'import_inventory_from_ap': {
            let added = 0;
            let skipped = 0;
            for (const ap of state.aps) {
                const dup = state.inventory.some((x) => (x.serialNumber && ap.mac && x.serialNumber.toUpperCase() === ap.mac.toUpperCase()) || x.name === ap.name);
                if (dup) { skipped += 1; continue; }
                state.inventory.unshift({
                    id: uid('inv'), code: nextInventoryCode('Access Point'), name: ap.name, category: 'Access Point',
                    brand: ap.brand || 'Generic', serialNumber: ap.mac || '', qty: 1, unit: 'Unit',
                    location: ap.location || 'Gudang IT', condition: 'Baik', status: 'Terpasang', pic: '',
                    acquiredAt: new Date().toISOString().slice(0, 10), notes: `Impor dari AP ${ap.ip}`, updatedAt: nowIso()
                });
                added += 1;
            }
            addLog('info', actor, 'import_inventory_from_ap', 'Access Points', `${added} barang diimpor, ${skipped} duplikat dilewati`);
            await save();
            return { body: { ok: true, added, skipped, message: `${added} barang diimpor, ${skipped} duplikat dilewati.` } };
        }
        case 'add_user': {
            const username = clean(payload.username, 30).toLowerCase();
            const password = String(payload.password || '');
            if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw new Error('Username 3–30 karakter (huruf/angka/._-).');
            if (password.length < 6) throw new Error('Password minimal 6 karakter.');
            if (state.users.some((u) => u.username === username)) throw new Error('Username sudah dipakai.');
            const role = ['guru', 'tu'].includes(payload.role) ? payload.role : 'admin';
            const { salt, hash } = hashPassword(password);
            const user = { id: uid('u'), username, name: clean(payload.name, 60) || username, role, salt, hash };
            state.users.push(user);
            addLog('info', actor, 'add_user', username, `Role ${role}`);
            await save();
            return { body: { ok: true, user: publicUser(user), message: 'Pengguna ditambahkan.' } };
        }
        case 'update_user_role': {
            const target = state.users.find((u) => u.id === payload.id);
            if (!target) throw new Error('Pengguna tidak ditemukan.');
            const role = ['guru', 'tu'].includes(payload.role) ? payload.role : 'admin';
            if (target.role === 'admin' && role !== 'admin') {
                const admins = state.users.filter((u) => u.role === 'admin');
                if (admins.length <= 1) throw new Error('Tidak bisa menurunkan admin terakhir.');
            }
            if (target.id === user.id && role !== 'admin') throw new Error('Tidak bisa menurunkan role akun sendiri.');
            target.role = role;
            addLog('warning', actor, 'update_user_role', target.username, `Role menjadi ${role}`);
            await save();
            return { body: { ok: true, message: 'Role diperbarui.' } };
        }
        case 'delete_user': {
            if (payload.id === user.id) throw new Error('Tidak bisa menghapus akun sendiri.');
            const target = state.users.find((u) => u.id === payload.id);
            if (!target) throw new Error('Pengguna tidak ditemukan.');
            if (target.role === 'admin' && state.users.filter((u) => u.role === 'admin').length <= 1) throw new Error('Admin terakhir tidak bisa dihapus.');
            state.users = state.users.filter((u) => u.id !== payload.id);
            addLog('warning', actor, 'delete_user', target.username, 'Pengguna dihapus');
            await save();
            return { body: { ok: true, message: 'Pengguna dihapus.' } };
        }
        case 'clear_logs': {
            state.logs = [];
            addLog('warning', actor, 'clear_logs', 'Audit log', 'Semua log dibersihkan');
            await save();
            return { body: { ok: true, message: 'Log dibersihkan.' } };
        }
        case 'add_loan': {
            const itemName = clean(payload.itemName, 80);
            const borrowerName = clean(payload.borrowerName, 60);
            if (!itemName) throw new Error('Nama barang wajib diisi.');
            if (!borrowerName) throw new Error('Nama peminjam wajib diisi.');
            const qty = payload.qty == null ? 1 : Number(payload.qty);
            if (!Number.isInteger(qty) || qty < 1 || qty > 100) throw new Error('Jumlah pinjam harus 1-100.');
            const borrowTime = payload.borrowTime ? new Date(payload.borrowTime) : new Date();
            if (Number.isNaN(borrowTime.getTime())) throw new Error('Waktu pinjam tidak valid.');
            const dueTime = payload.dueTime ? new Date(payload.dueTime) : new Date(borrowTime.getTime() + 3 * 86400000);
            if (Number.isNaN(dueTime.getTime()) || dueTime <= borrowTime) throw new Error('Batas waktu kembali tidak valid.');
            const loan = {
                id: uid('loan'),
                itemId: clean(payload.itemId, 40),
                itemName,
                qty,
                borrowerName,
                borrowerClass: clean(payload.borrowerClass, 40),
                borrowTime: borrowTime.toISOString(),
                dueTime: dueTime.toISOString(),
                returnedAt: null,
                status: 'Dipinjam',
                notes: clean(payload.notes, 300)
            };
            state.loans.unshift(loan);
            addLog('info', actor, 'add_loan', loan.itemName, `${loan.qty}x dipinjam ${loan.borrowerName} (${loan.borrowerClass || '-'})`);
            await save();
            return { body: { ok: true, loan, message: 'Peminjaman dicatat.' } };
        }
        case 'return_loan': {
            const loan = state.loans.find((x) => x.id === payload.id);
            if (!loan) throw new Error('Data peminjaman tidak ditemukan.');
            if (loan.status === 'Dikembalikan') throw new Error('Barang sudah dikembalikan.');
            loan.returnedAt = nowIso();
            loan.status = 'Dikembalikan';
            addLog('info', actor, 'return_loan', loan.itemName, `Dikembalikan oleh ${loan.borrowerName}`);
            await save();
            return { body: { ok: true, loan, message: 'Barang dikembalikan.' } };
        }
        case 'delete_loan': {
            const loan = state.loans.find((x) => x.id === payload.id);
            if (!loan) throw new Error('Data peminjaman tidak ditemukan.');
            state.loans = state.loans.filter((x) => x.id !== payload.id);
            addLog('warning', actor, 'delete_loan', loan.itemName, `Riwayat pinjam ${loan.borrowerName} dihapus`);
            await save();
            return { body: { ok: true, message: 'Data peminjaman dihapus.' } };
        }
        case 'add_lab_schedule': {
            const sch = normalizeLabSchedule(payload);
            sch.id = uid('lab');
            state.labSchedules.push(sch);
            addLog('info', actor, 'add_lab_schedule', sch.labName, `${sch.day} ${sch.timeStart}-${sch.timeEnd} · ${sch.className}`);
            await save();
            return { body: { ok: true, schedule: sch, message: 'Jadwal lab ditambahkan.' } };
        }
        case 'edit_lab_schedule': {
            const idx = state.labSchedules.findIndex((x) => x.id === payload.id);
            if (idx < 0) throw new Error('Jadwal tidak ditemukan.');
            const sch = normalizeLabSchedule({ ...state.labSchedules[idx], ...payload });
            sch.id = state.labSchedules[idx].id;
            state.labSchedules[idx] = sch;
            addLog('info', actor, 'edit_lab_schedule', sch.labName, `${sch.day} ${sch.timeStart}-${sch.timeEnd} · ${sch.className}`);
            await save();
            return { body: { ok: true, schedule: sch, message: 'Jadwal lab diperbarui.' } };
        }
        case 'delete_lab_schedule': {
            const sch = state.labSchedules.find((x) => x.id === payload.id);
            if (!sch) throw new Error('Jadwal tidak ditemukan.');
            state.labSchedules = state.labSchedules.filter((x) => x.id !== payload.id);
            addLog('warning', actor, 'delete_lab_schedule', sch.labName, `${sch.day} ${sch.timeStart}-${sch.timeEnd} dihapus`);
            await save();
            return { body: { ok: true, message: 'Jadwal lab dihapus.' } };
        }
        case 'add_web_block': {
            const domain = extractDomain(payload.url || payload.domain);
            if (!domain) throw new Error('URL/domain tidak valid. Contoh: facebook.com atau https://tiktok.com');
            if (state.webBlocks.some((x) => x.domain === domain)) throw new Error(domain + ' sudah diblokir.');
            const name = 'block-' + domain.split('.')[0];
            const entry = { id: uid('wb'), domain, name, regexp: mkL7Regexp(domain), enabled: true, note: clean(payload.note, 100), createdAt: nowIso(), createdBy: actor };
            state.webBlocks.unshift(entry);
            addLog('warning', actor, 'add_web_block', domain, 'Layer7: ' + entry.regexp);
            await save();
            return { body: { ok: true, entry, message: domain + ' diblokir (Layer7).' } };
        }
        case 'remove_web_block': {
            const idx = state.webBlocks.findIndex((x) => x.id === payload.id);
            if (idx < 0) throw new Error('Block tidak ditemukan.');
            const removed = state.webBlocks.splice(idx, 1)[0];
            addLog('info', actor, 'remove_web_block', removed.domain, 'Layer7 block dihapus');
            await save();
            return { body: { ok: true, message: removed.domain + ' dihapus dari daftar blokir.' } };
        }
        case 'toggle_web_block': {
            const entry = state.webBlocks.find((x) => x.id === payload.id);
            if (!entry) throw new Error('Block tidak ditemukan.');
            entry.enabled = !entry.enabled;
            addLog('info', actor, 'toggle_web_block', entry.domain, entry.enabled ? 'Diaktifkan' : 'Dimatikan');
            await save();
            return { body: { ok: true, entry, message: entry.domain + ' ' + (entry.enabled ? 'diaktifkan' : 'dimatikan') + '.' } };
        }
        default:
            return { status: 400, body: { ok: false, error: 'Aksi tidak dikenal.' } };
    }
}

/* --------------------------------------------------------------- HTTP glue */

function readBody(req) {
    return new Promise((resolve, reject) => {
        let raw = '';
        req.on('data', (chunk) => {
            raw += chunk;
            if (raw.length > 1e6) { reject(new Error('Payload terlalu besar.')); req.destroy(); }
        });
        req.on('end', () => {
            if (!raw) return resolve({});
            try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error('JSON tidak valid.')); }
        });
        req.on('error', reject);
    });
}

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2'
};

function serveStatic(req, res) {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://local').pathname); }
    catch (e) { return apiError(res, 400, 'URL tidak valid.'); }
    if (pathname === '/') pathname = '/index.html';
    const file = path.resolve(ROOT, `.${pathname}`);
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return apiError(res, 403, 'Akses ditolak.');
    const relative = path.relative(ROOT, file).replace(/\\/g, '/');
    if (/^(data|api|lib|node_modules|\.git)(\/|$)/.test(relative) || relative === 'server.js' || relative.endsWith('.php') || relative.endsWith('.md') || relative.endsWith('.bat')) {
        return apiError(res, 404, 'Tidak ditemukan.');
    }
    fs.stat(file, (err, stat) => {
        if (err || !stat.isFile()) return apiError(res, 404, 'Tidak ditemukan.');
        const ext = path.extname(file).toLowerCase();
        res.writeHead(200, {
            'Content-Type': MIME[ext] || 'application/octet-stream',
            'Content-Length': stat.size,
            'Cache-Control': 'no-store'
        });
        fs.createReadStream(file).pipe(res);
    });
}


/* ----------------------------------------------------- pelanggaran (DNS) */

async function readViolations() {
    try {
        const [raw, stat] = await Promise.all([fs.promises.readFile(VIOLATIONS_FILE, 'utf8'), fs.promises.stat(VIOLATIONS_FILE)]);
        const data = JSON.parse(raw);
        return {
            ok: true,
            available: true,
            dibuat: data.dibuat || null,
            menit: data.menit || null,
            peristiwa: Array.isArray(data.peristiwa) ? data.peristiwa : [],
            ringkasan: data.ringkasan && typeof data.ringkasan === 'object' ? data.ringkasan : {},
            umurDetik: Math.max(0, Math.round((Date.now() - stat.mtimeMs) / 1000))
        };
    } catch (e) {
        return { ok: true, available: false, peristiwa: [], ringkasan: {}, umurDetik: null };
    }
}

/* ------------------------------------------- kontrol hotspot dan jadwal */

const ros = require('./lib/routeros');
const MT = {
    host: process.env.MT_HOST || '10.10.10.3',
    port: Number(process.env.MT_PORT) || 8728,
    user: process.env.MT_USER || 'pihole-bot',
    password: process.env.MT_PASS || ''
};
const SCHEDULE_FILE = process.env.SCHEDULE_FILE || path.join(DATA_DIR, 'schedule.json');
const DEFAULT_SCHEDULE = { aktif: true, hari: [1, 2, 3, 4, 5], mulai: '07:00', selesai: '15:00' };

async function kickHotspot(target) {
    if (!MT.password) throw new Error('Kata sandi API MikroTik belum diatur di server (MT_PASS).');
    const query = target.ip ? `?address=${target.ip}` : `?user=${target.user}`;
    return ros.session(MT, async (c) => {
        const rows = await c.run(['/ip/hotspot/active/print', query, '=.proplist=.id,user,address']);
        for (const r of rows) await c.run(['/ip/hotspot/active/remove', `=.id=${r['.id']}`]);
        return rows.map((r) => ({ user: r.user, address: r.address }));
    });
}

function normalizeSchedule(input) {
    const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
    const s = input && typeof input === 'object' ? input : {};
    const hari = Array.isArray(s.hari) ? [...new Set(s.hari.map(Number))].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7).sort() : null;
    if (!hari) throw new Error('Hari tidak valid.');
    if (!hhmm.test(String(s.mulai)) || !hhmm.test(String(s.selesai))) throw new Error('Format jam harus HH:MM.');
    if (String(s.mulai) >= String(s.selesai)) throw new Error('Jam mulai harus lebih awal dari jam selesai.');
    return { aktif: !!s.aktif, hari, mulai: String(s.mulai), selesai: String(s.selesai) };
}

async function readSchedule() {
    try {
        return normalizeSchedule(JSON.parse(await fs.promises.readFile(SCHEDULE_FILE, 'utf8')));
    } catch (e) {
        return { ...DEFAULT_SCHEDULE };
    }
}

async function writeSchedule(schedule) {
    const tmp = `${SCHEDULE_FILE}.tmp`;
    await fs.promises.writeFile(tmp, JSON.stringify({ ...schedule, diubah: nowIso() }, null, 2));
    await fs.promises.rename(tmp, SCHEDULE_FILE);
}

const handler = async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return apiError(res, 405, 'Metode tidak diizinkan.');
        return serveStatic(req, res);
    }

    try {
        if (url.pathname === '/api/login' && req.method === 'POST') {
            const ip = req.socket.remoteAddress || 'local';
            const attempt = loginAttempts.get(ip) || { count: 0, reset: Date.now() + 60000 };
            if (attempt.reset < Date.now()) { attempt.count = 0; attempt.reset = Date.now() + 60000; }
            if (attempt.count >= 10) return apiError(res, 429, 'Terlalu banyak percobaan. Coba lagi 1 menit.');
            attempt.count += 1;
            loginAttempts.set(ip, attempt);

            const body = await readBody(req);
            const username = clean(body.username, 30).toLowerCase();
            const user = state.users.find((u) => u.username === username);
            if (!user || !verifyPassword(body.password, user)) {
                addLog('warning', username || 'unknown', 'login_failed', 'server', 'Kredensial salah');
                await save();
                return apiError(res, 401, 'Username atau password salah.');
            }
            const token = crypto.randomBytes(24).toString('hex');
            sessions.set(token, { userId: user.id, expires: Date.now() + SESSION_TTL });
            addLog('info', user.username, 'login', 'server', `Login sebagai ${user.role}`);
            await save();
            res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL / 1000}`);
            return json(res, 200, { ok: true, user: publicUser(user) });
        }

        if (url.pathname === '/api/logout' && req.method === 'POST') {
            const token = parseCookies(req)[SESSION_COOKIE];
            if (token) sessions.delete(token);
            res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
            return json(res, 200, { ok: true });
        }

        if (url.pathname === '/api/me' && req.method === 'GET') {
            const user = requireAuth(req, res);
            if (!user) return;
            return json(res, 200, { ok: true, user: publicUser(user) });
        }

        if (url.pathname === '/api/violations' && req.method === 'GET') {
            const user = requireAuth(req, res);
            if (!user) return;
            if (user.role === 'tu') return apiError(res, 403, 'Akses ditolak: data pelanggaran hanya untuk Admin dan Guru.');
            return json(res, 200, await readViolations());
        }

        if (url.pathname === '/api/schedule' && req.method === 'GET') {
            const user = requireAuth(req, res);
            if (!user) return;
            if (user.role === 'tu') return apiError(res, 403, 'Akses ditolak: jadwal pembatasan hanya untuk Admin dan Guru.');
            return json(res, 200, { ok: true, schedule: await readSchedule() });
        }

        if (url.pathname === '/api/schedule' && req.method === 'POST') {
            const user = requireAdmin(req, res);
            if (!user) return;
            const schedule = normalizeSchedule(await readBody(req));
            await writeSchedule(schedule);
            addLog('warning', user.username, 'update_schedule', 'jam-pelajaran', `${schedule.aktif ? 'aktif' : 'nonaktif'} ${schedule.mulai}-${schedule.selesai} hari ${schedule.hari.join(',')}`);
            await save();
            return json(res, 200, { ok: true, schedule, message: 'Jadwal disimpan. Diterapkan ke Pi-hole dalam maksimal 5 menit.' });
        }

        if (url.pathname === '/api/violations/kick' && req.method === 'POST') {
            const user = requireAdmin(req, res);
            if (!user) return;
            const body = await readBody(req);
            const ip = clean(body.ip, 15);
            const account = clean(body.user, 40);
            if (!ip && !account) return apiError(res, 400, 'IP atau akun harus diisi.');
            if (ip && !isIPv4(ip)) return apiError(res, 400, 'IP tidak valid.');
            if (!ip && !/^[A-Za-z0-9._@-]{1,40}$/.test(account)) return apiError(res, 400, 'Nama akun tidak valid.');
            const kicked = await kickHotspot(ip ? { ip } : { user: account });
            addLog('warning', user.username, 'kick_hotspot', ip || account, `${kicked.length} sesi hotspot diputus`);
            await save();
            return json(res, 200, { ok: true, diputus: kicked, message: kicked.length ? `${kicked.length} sesi diputus.` : 'Tidak ada sesi aktif untuk target ini.' });
        }

        if (url.pathname === '/api/state' && req.method === 'GET') {
            const user = requireAuth(req, res);
            if (!user) return;
            return json(res, 200, { ok: true, state: sanitizedState(user) });
        }

        if (url.pathname === '/api/action' && req.method === 'POST') {
            const user = requireAuth(req, res);
            if (!user) return;
            const body = await readBody(req);
            const action = clean(body.action, 40);
            const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};
            const result = await handleAction(user, action, payload);
            return json(res, result.status || 200, result.body);
        }

        if (url.pathname === '/api/net' && req.method === 'POST') {
            const user = requireAdmin(req, res);
            if (!user) return;
            const body = await readBody(req);
            const action = clean(body.action, 20);
            const payload = body.payload || {};
            let result;
            if (action === 'ping') result = await pingHost(clean(payload.host, 60));
            else if (action === 'port') result = await portCheck(clean(payload.host, 60), payload.port, Number(payload.timeout) || 3000);
            else if (action === 'traceroute') result = await tracerouteHost(clean(payload.host, 60));
            else if (action === 'wol') result = await wakeOnLan(clean(payload.mac, 17).toUpperCase());
            else return apiError(res, 400, 'Aksi jaringan tidak dikenal.');
            addLog('info', user.username, `net_${action}`, clean(payload.host || payload.mac, 60), JSON.stringify(result).slice(0, 200));
            await save();
            return json(res, 200, { ok: true, result });
        }

        return apiError(res, 404, 'Endpoint tidak ditemukan.');
    } catch (err) {
        console.error('[api]', err);
        return apiError(res, 400, err.message || 'Terjadi kesalahan.');
    }
};

// ponytail: self-signed cert in certs/ → HTTPS. Swap for Let's Encrypt/Caddy when a domain exists.
const TLS_KEY = path.join(ROOT, 'certs', 'server.key');
const TLS_CERT = path.join(ROOT, 'certs', 'server.crt');
const USE_TLS = fs.existsSync(TLS_KEY) && fs.existsSync(TLS_CERT);
const server = USE_TLS
    ? https.createServer({ key: fs.readFileSync(TLS_KEY), cert: fs.readFileSync(TLS_CERT) }, handler)
    : http.createServer(handler);

loadState();
setInterval(() => {
    if (pruneOldRecords()) {
        console.log(`[state] auto-hapus log/tiket lebih dari ${RETENTION_DAYS} hari`);
        save().catch((err) => console.error('[prune]', err.message));
    }
}, 60 * 60 * 1000);
server.listen(PORT, () => {
    console.log(`AP Monitoring School siap di ${USE_TLS ? 'https' : 'http'}://localhost:${PORT}${USE_TLS ? ' (sertifikat self-signed — browser minta izin sekali)' : ''}`);
    console.log(`Data: ${STATE_FILE}`);
});
