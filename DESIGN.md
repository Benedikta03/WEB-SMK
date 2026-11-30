# DESIGN.md — Sistem Desain Website Monitoring AP

Proyek ini memakai sistem desain bersih dan simpel dengan palet warna **PutihBiru** (Clean White-Blue). Semua warna didefinisikan sebagai CSS variables di `:root` (`style.css`) dan diterapkan konsisten pada seluruh UI.

Catatan: revisi ini hanya mengubah **tampilan (UI/styling)** — tidak ada penambahan atau perubahan fitur dan logika pada `index.html`, `app.js`, `floorplan.js`, `particles.js`, maupun `api/`.

---

## 1. Palet Warna

### Warna Prasarana
| Token | Nilai | Digunakan untuk |
|-------|-------|-----------------|
| `--bg` | `#F4F7FB` | Latar halaman utama (putih kebiruan lembut) |
| `--surface` | `#FFFFFF` | Latar kartu AP, panel, header, modal |
| `--surface-subtle` | `#EFF4FB` | Latar hover chip, item info, area sekunder ringan |
| `--surface-deep` | `#E8EEF7` | Stage denah, area sekunder gelap lembut |
| `--border` | `#E2E8F0` | Pemisah tipis antar elemen |
| `--border-strong` | `#CBD5E1` | Border tombol, input, garis yang lebih tegas |

### Teks
| Token | Nilai | Digunakan untuk |
|-------|-------|-----------------|
| `--text` | `#0F172A` | Teks utama, judul, nama AP, data penting |
| `--text-2` | `#475569` | Label, deskripsi ringan |
| `--muted` | `#64748B` | Metadata, timestamp |

### Aksen Interaktif
| Token | Nilai | Digunakan untuk |
|-------|-------|-----------------|
| `--accent` | `#2563EB` | Tombol utama (Add AP / Simpan AP), chip aktif, focus ring, border aktif |
| `--accent-hover` | `#1D4ED8` | Hover tombol utama dan link |
| `--accent-soft` | `rgba(37,99,235,0.10)` | Bayangan fokus tombol utama |
| `--sky` | `#0EA5E9` | Aksen ikon logo, badge `CUSTOM`, `.code-tag`, state aktif Edit Mode |
| `--sky-fg` | `#0369A1` | Teks badge / tag biru lembut |
| `--sky-soft` | `rgba(14,165,233,0.12)` | Latar badge / tag biru lembut |

### Warna Status Semantik
| Token | Nilai | Digunakan untuk |
|-------|-------|-----------------|
| `--success` | `#10B981` | Titik status Online, border kiri kartu Online |
| `--success-fg` | `#047857` | Teks status Online |
| `--success-soft` | `#ECFDF5` | Latar lembut status Online |
| `--danger` | `#EF4444` | Titik status Offline, border kiri kartu Offline |
| `--danger-fg` | `#B91C1C` | Teks status Offline |
| `--danger-soft` | `#FEF2F2` | Latar lembut status Offline |
| `--warning` | `#F59E0B` | Titik status Maintenance, border kiri kartu Maintenance |
| `--warning-fg` | `#B45309` | Teks status Maintenance |
| `--warning-soft` | `#FFFBEB` | Latar lembut status Maintenance |

Peta warna status:
- Online → hijau (`#10B981`)
- Offline → merah (`#EF4444`)
- Maintenance → amber (`#F59E0B`)
- Unknown → abu (`#64748B`)

Elevasi (shadow) bernuansa navy: `rgba(15, 23, 42, 0.05–0.12)`.

---

## 2. Komponen & Aturan Visual

### Header & Panel
- Latar `var(--surface)` (`#FFFFFF`), border `var(--border)`, shadow tipis bernuansa navy.
- Logo: latar `--sky-soft`, border lembut `--sky`, ikon `--sky`.

### Tombol
- `.btn-primary`: latar `--accent` dengan teks `#FFFFFF`, hover `--accent-hover`.
- `.btn-secondary`: latar `--surface`, border `--border-strong`, hover `--surface-subtle` dan border `--accent`.
- `.btn-ghost`: teks `--text-2`, hover `--surface-subtle`.
- Chips: latar `--surface`, border `--border-strong`; `--surface-subtle` + border `--accent` saat hover; `.chip-active` latar `--accent` teks putih.
- State aktif Edit Mode (`.btn.active`): latar `--sky`.

### Kartu AP
- Latar putih, border tipis, border kiri 4px menyesuaikan warna status, shadow tipis navy.
- Indikator bundar di sisi kiri nama AP menyesuaikan warna status.

### Filter & Info
- Filter chip di bar kontrol; chip aktif warna `--accent`.
- Item info latar `--surface-subtle`; label teks `--text-2`.
- Nilai status berwarna menurut semantik (`--success-fg` / `--danger-fg` / `--warning-fg`).
- Tag `CUSTOM`: latar `--sky-soft`, border `--sky-soft` lembut, teks `--sky-fg`.

### Skeleton Loading
- Gradien `#E2E8F0` → `#EFF4FB`.

### Floor Plan
- Stage denah latar `--surface-deep` (`#E8EEF7`).
- Marker: titik dengan border `#FFFFFF` dan bayangan halus agar kontras di atas `Denah.jpg`; label latar putih teks `--text`; preview pin pakai `--accent`.
- Hover marker: skalakan ringan dan border label `--sky`.

### Modal Add AP
- Backdrop `rgba(15, 23, 42, 0.45)` dengan blur lembut.
- Modal latar `--surface`, border atas `--accent`, input putih dengan border `--border-strong`, focus ring `--accent-soft`.
- Simpan Batal di kanan bawah.

### Toast
- Latar putih, border `--border`, garis kiri `--accent`.

### Responsif
- Grid kartu menyesuaikan: satu kolom mobile, multi kolom desktop; header bertumpuk di layar kecil; tombol full width di mobile.

---

## 3. Alur Tambah AP (UI-Only Tokens)

Tombol `Add AP` di Control Panel dan toolbar denah. Klik → denah muncul, kursor `crosshair`, hint di `#editHint`. Klik denah → pin preview + modal input. Simpan → marker permanen di `#apMarkersLayer` dan kartu AP dengan tag `CUSTOM`.

`#floorPlanImage` berkelas `floor-plan-image add-ap-cursor` saat mode penempatan; `#floorPlanWrapper` berkelas `adding-ap` (border `--accent` + ring `--accent-soft`).

---

## 4. Kontrak Data (storage, tidak diubah UI)

- `apFloorPlanPositions` di `localStorage`: `{"<ip>": {x, y, timestamp}}` — posisi marker dalam rasio 0–1 terhadap ukuran gambar denah.
- `customAPList` di `localStorage`: array objek `{ip, name, location, site, mac, status: "offline", ...}` — AP yang ditambahkan melalui modal.
- `app.js` menggabungkan status API dengan `customAPList` setiap polling 30 detik agar AP kustom tidak hilang.

---

## 5. File yang Terlibat

| File | Peran |
|------|-------|
| `style.css` | Semua variabel palet dan komponen di atas |
| `DESIGN.md` | Dokumentasi palet dan aturan visual |
| `demo.html` | Halaman demo; banner `.demo-banner` disesuaikan ke palet putih-biru |
| `index.html` | Tidak berubah (struktur DOM dan id handler tetap sama) |
| `app.js`, `floorplan.js` | Tidak berubah (logika tetap sama) |

Palet lama (`#16115E`, `#3730AA`, `#FF653F`, `#FFC85C`) telah dihapus dari semua file dan digantikan palet PutihBiru di atas.
