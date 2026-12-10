'use strict';
/* Klien API RouterOS (port 8728) minimal tanpa dependensi.
   Mendukung login RouterOS >= 6.43 (plaintext), perintah dengan query, dan !trap. */
const net = require('net');

function encodeLength(n) {
    if (n < 0x80) return Buffer.from([n]);
    if (n < 0x4000) return Buffer.from([(n >> 8) | 0x80, n & 0xff]);
    if (n < 0x200000) return Buffer.from([(n >> 16) | 0xc0, (n >> 8) & 0xff, n & 0xff]);
    if (n < 0x10000000) return Buffer.from([(n >> 24) | 0xe0, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
    return Buffer.from([0xf0, (n >> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
}

function encodeSentence(words) {
    const parts = [];
    for (const w of words) {
        const b = Buffer.from(String(w), 'utf8');
        parts.push(encodeLength(b.length), b);
    }
    parts.push(Buffer.from([0]));
    return Buffer.concat(parts);
}

/* Mengurai buffer menjadi kalimat utuh. Kata setengah jadi dibiarkan di "rest"
   dan diurai ulang saat data berikutnya tiba. */
function parseSentences(buf) {
    const sentences = [];
    let pos = 0;
    let sentenceStart = 0;
    let words = [];
    while (pos < buf.length) {
        const first = buf[pos];
        let len, hdr;
        if (first < 0x80) { len = first; hdr = 1; }
        else if (first < 0xc0) { if (pos + 2 > buf.length) break; len = ((first & 0x3f) << 8) | buf[pos + 1]; hdr = 2; }
        else if (first < 0xe0) { if (pos + 3 > buf.length) break; len = ((first & 0x1f) << 16) | (buf[pos + 1] << 8) | buf[pos + 2]; hdr = 3; }
        else if (first < 0xf0) { if (pos + 4 > buf.length) break; len = ((first & 0x0f) << 24) | (buf[pos + 1] << 16) | (buf[pos + 2] << 8) | buf[pos + 3]; hdr = 4; }
        else { if (pos + 5 > buf.length) break; len = buf.readUInt32BE(pos + 1); hdr = 5; }
        if (pos + hdr + len > buf.length) break;
        if (len === 0) {
            sentences.push(words);
            words = [];
            pos += hdr;
            sentenceStart = pos;
        } else {
            words.push(buf.slice(pos + hdr, pos + hdr + len).toString('utf8'));
            pos += hdr + len;
        }
    }
    return { sentences, rest: buf.slice(sentenceStart) };
}

class RouterOS {
    constructor({ host, port = 8728, user, password, timeout = 6000 }) {
        Object.assign(this, { host, port, user, password, timeout });
        this.buf = Buffer.alloc(0);
        this.queue = [];
        this.waiters = [];
        this.error = null;
    }

    connect() {
        return new Promise((resolve, reject) => {
            const sock = net.createConnection({ host: this.host, port: this.port });
            this.sock = sock;
            const timer = setTimeout(() => { sock.destroy(); reject(new Error('Koneksi ke router habis waktu.')); }, this.timeout);
            sock.once('connect', async () => {
                clearTimeout(timer);
                try {
                    await this.run(['/login', `=name=${this.user}`, `=password=${this.password}`]);
                    resolve(this);
                } catch (e) { sock.destroy(); reject(e); }
            });
            sock.on('data', (chunk) => {
                this.buf = Buffer.concat([this.buf, chunk]);
                const { sentences, rest } = parseSentences(this.buf);
                this.buf = rest;
                this.queue.push(...sentences);
                this._flush();
            });
            sock.on('error', (e) => { clearTimeout(timer); this.error = e; this._flush(); reject(new Error(`Router tidak terjangkau: ${e.message}`)); });
            sock.on('close', () => { this.closed = true; this._flush(); });
        });
    }

    _flush() {
        while (this.waiters.length && (this.queue.length || this.closed || this.error)) {
            const w = this.waiters.shift();
            if (this.queue.length) w.resolve(this.queue.shift());
            else w.reject(this.error || new Error('Koneksi router terputus.'));
        }
    }

    _next() {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('Router tidak menjawab (habis waktu).')), this.timeout);
            this.waiters.push({ resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
            this._flush();
        });
    }

    /* Menjalankan satu perintah; mengembalikan array objek atribut dari baris !re. */
    async run(words) {
        this.sock.write(encodeSentence(words));
        const rows = [];
        for (;;) {
            const s = await this._next();
            const kind = s[0];
            const attrs = {};
            for (const w of s.slice(1)) {
                if (w.startsWith('=')) {
                    const i = w.indexOf('=', 1);
                    if (i > 0) attrs[w.slice(1, i)] = w.slice(i + 1);
                }
            }
            if (kind === '!re') rows.push(attrs);
            else if (kind === '!done') return rows;
            else if (kind === '!trap') throw new Error(attrs.message || 'Perintah ditolak router.');
            else if (kind === '!fatal') throw new Error('Router menutup koneksi (fatal).');
        }
    }

    close() { try { this.sock.end(); } catch (e) { /* abaikan */ } }
}

async function session(cfg, fn) {
    const c = new RouterOS(cfg);
    await c.connect();
    try { return await fn(c); } finally { c.close(); }
}

module.exports = { RouterOS, session, encodeSentence, parseSentences };
