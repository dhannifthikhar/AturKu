# AturKu

Pencatat pengeluaran harian yang berjalan sepenuhnya di browser. Catat pengeluaran, lihat total dan grafik per kategori (Makan, Transport, Hiburan), hapus atau urungkan catatan kapan saja, dan atur jatah bulanan dari gaji. Data disimpan di Local Storage, tanpa server dan tanpa akun.

## Menjalankan

Buka `index.html` di browser (atau jalankan `python3 -m http.server` lalu buka `http://localhost:8000`).
Grafik memakai Chart.js dan huruf memakai Plus Jakarta Sans, keduanya dimuat dari internet.

## Struktur

- `index.html` landing page yang menjelaskan AturKu
- `aplikasi.html` aplikasi pencatat
- `css/styles.css` satu stylesheet untuk kedua halaman
- `js/app.js` logika aplikasi (hanya dipakai `aplikasi.html`)
- `favicon.svg` ikon

## Fitur Atur pengeluaran

Masukkan gaji per bulan, lalu AturKu membagi gaji dengan rumus `jatah = gaji x persentase`:

| Rumus | Kebutuhan | Keinginan | Tabungan |
| --- | --- | --- | --- |
| 50/30/20 (default) | 50% | 30% | 20% |
| 60/20/20 | 60% | 20% | 20% |

Contoh gaji Rp 3.000.000 dengan 50/30/20: kebutuhan Rp 1.500.000, keinginan Rp 900.000, tabungan Rp 600.000.
Jatah kebutuhan dibandingkan dengan catatan Makan dan Transport bulan ini, jatah keinginan dengan Hiburan, lengkap dengan sisa per hari sampai akhir bulan. Tabungan dihitung sebagai sisa pembagian supaya ketiganya selalu pas dengan gaji. Gaji dan rumus yang dipilih disimpan di Local Storage dengan kunci `aturku_budget`.

## Catatan teknis

- Kunci Local Storage (`expense_transactions`) dan nama kategori internal (`Food`, `Transport`, `Fun`) tidak diubah, jadi data dari versi sebelumnya tetap terbaca.
- Setiap catatan baru menyimpan `createdAt` untuk pengelompokan per hari. Catatan lama tanpa tanggal tampil di grup "Tanpa tanggal".
- Warna dan ukuran diatur lewat variabel CSS di bagian atas `css/styles.css`, termasuk tema gelap otomatis mengikuti sistem.
