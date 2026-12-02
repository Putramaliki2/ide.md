# Lost & Found

Aplikasi web untuk melaporkan barang hilang/temuan, mengajukan klaim, dan memoderasi laporan melalui dashboard admin. Aplikasi utama menggunakan Supabase Auth, PostgreSQL, Row Level Security (RLS), dan Realtime.

- [Petunjuk menjalankan aplikasi](./HowToRun.md)
- [Checklist MVP dan status pengujian](./checklist_mvp.md)
- [Skema database Supabase](./database/supabase-schema.sql)

## Ringkasan alur

1. Pengguna membuat akun atau masuk.
2. Pengguna mengirim laporan; laporan baru menunggu verifikasi admin.
3. Admin memverifikasi atau menolak laporan.
4. Laporan terverifikasi muncul di daftar publik dan dapat dicari/filter.
5. Pengguna lain mengirim klaim; klaim menunggu persetujuan admin.
6. Admin menyetujui atau menolak klaim. Persetujuan menandai laporan sudah kembali.

Laporan publik tidak menampilkan kontak pelapor. Kontak klaim hanya tersedia bagi pemohon, pemilik laporan, dan admin. Akses data juga dibatasi oleh kebijakan RLS Supabase.

## Pengujian

Jalankan unit test dengan `node tests/unit/run-node.js`. Laporan checklist memisahkan hasil unit test dari validasi browser/database yang memerlukan project Supabase terkonfigurasi.

## Hosting

Situs statis dideploy otomatis ke GitHub Pages setiap ada push ke branch `main`. URL-nya `https://putramaliki2.github.io/ide.md/`. Agar login, laporan, dan fitur lain terhubung ke database, isi repository variables `SUPABASE_URL` dan `SUPABASE_ANON_KEY` di **Settings → Secrets and variables → Actions → Variables**. Gunakan publishable/anon key saja, bukan `service_role`.

Fitur di luar MVP: chat, peta/pelacakan lokasi, pembayaran, pencocokan AI, verifikasi KTP, notifikasi pihak ketiga, aplikasi native, dan pengiriman barang.

## Struktur kode

- `index.html`, `login.html`, dan `admin.html` adalah halaman aplikasi utama; Supabase dipanggil langsung dari browser.
- `assets/lostfound-domain.js` memuat aturan domain yang tidak bergantung pada DOM atau Supabase, seperti validasi, pencarian, dan kelayakan klaim.
- `supabase-config.js` menyimpan konfigurasi publik untuk koneksi frontend. Kunci rahasia server tidak boleh diletakkan di sini.
- `database/supabase-schema.sql` mendefinisikan tabel, RLS, fungsi moderasi, dan view publik. Otorisasi penting tetap ditegakkan di database, bukan hanya di UI.
- `tests/unit/` menguji aturan domain yang sama di Node.js dan browser.
- `HowToRun.md` menjelaskan konfigurasi dan alur menjalankan aplikasi; `checklist_mvp.md` mencatat status fitur dan bukti pengujian.
- `config/`, `templates/`, `admin/`, `pengguna/`, serta `database/schema.sql` adalah sisa prototipe PHP/MySQL. Bagian tersebut terpisah dari alur aplikasi Supabase yang aktif.

Struktur ini dipilih agar antarmuka statis mudah dijalankan tanpa proses build, aturan bisnis dapat diuji terpisah dari layanan eksternal, dan kontrol akses tetap berada di database. Pemisahan prototipe lama juga mencegah konfigurasi PHP/MySQL disalahartikan sebagai bagian dari aplikasi aktif.
