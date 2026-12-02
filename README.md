# Lost & Found

Aplikasi Lost & Found menggunakan PHP 8.3, PHP-FPM, MySQL 8.4, dan Nginx. Antarmuka statis memanggil REST API same-origin; sesi PHP dan otorisasi server menggantikan Supabase Auth/RLS. Laporan baru menunggu moderasi, sementara persetujuan klaim menandai laporan selesai.

- [Panduan menjalankan dan deploy](./HowToRun.md)
- [Schema MySQL non-destruktif](./database/schema.sql)

Kontak pelapor hanya dikirim kepada pemilik laporan; informasi klaim hanya terlihat oleh pemohon, pemilik laporan, dan admin. Perubahan data dilindungi CSRF token, validasi server, prepared statements, dan pemeriksaan peran/kepemilikan.

Jalankan pengujian domain dengan `node tests/unit/run-node.js`, pengujian utilitas PHP dengan `php tests/api/unit.php`, dan lint PHP dengan `php -l public/api/index.php`. `tests/api/integration.mjs` mencakup alur API end-to-end tetapi hanya boleh dijalankan pada database tes terisolasi dengan akun admin tes.

Image web dan PHP-FPM adalah layanan Compose terpisah. Compose memakai jaringan external yang sudah ada (`infra-proxy`, `infra-database`) dan menghubungkan API ke `infra-mysql`; tidak ada port MySQL/PHP yang dipublikasikan.
