# Menjalankan dan deploy Lost & Found

## Persyaratan

- Docker Engine dan Docker Compose v2.
- MySQL 8.4 eksternal yang sudah berjalan di jaringan Docker `infra-database`.
- Jaringan Docker external `infra-proxy` dan `infra-database`.
- User database khusus `lostfound_app` dengan akses ke `lost_found`; jangan gunakan `root`.

## Migrasi database

Schema di `database/schema.sql` hanya membuat tabel/index jika belum ada dan tidak menghapus atau mengubah tabel lama. Ambil backup database sebelum migrasi, lalu jalankan dari VPS:

Pastikan `.env` sudah dibuat dari `.env.example` dan berisi password user khusus. Dari VPS:

```bash
cd /home/malik/apps/lostfound
set -a
. ./.env
set +a
docker run --rm -i --network infra-database -e MYSQL_PWD="$DB_PASS" mysql:8.4 \
  mysql --host=infra-mysql --user="$DB_USER" "$DB_NAME" < database/schema.sql
```

Jalankan ulang aman untuk tabel yang sudah dibuat. Tabel prototipe lama `laporan` tidak disentuh. Data dan akun yang hanya ada di Supabase belum diekspor; ekspor/impor laporan memerlukan akses ke project lama. Password Supabase tidak dipindahkan, jadi pengguna perlu mendaftar ulang dan akun admin perlu dipromosikan kembali.

Promosikan akun admin yang sudah terdaftar menggunakan akun database berizin:

```sql
UPDATE profiles SET role = 'admin' WHERE email = 'admin@example.com';
```

## Konfigurasi dan deploy di VPS

Pastikan checkout repo berada di `/home/malik/apps/lostfound` dan jaringan eksternal sudah tersedia. Jangan buat ulang MySQL, volumes, atau jaringan global.

```bash
cd /home/malik/apps/lostfound
git status --short
git pull --ff-only
if [ ! -f .env ]; then cp .env.example .env; fi
chmod 600 .env
nano .env
```

Periksa status repo terlebih dahulu dan jangan pull jika ada perubahan lokal yang belum disimpan. Perintah ini tidak menimpa `.env` yang sudah ada. Isi `DB_PASS` dengan password user khusus yang sudah ada. Jika password memiliki karakter khusus seperti `$`, kutip nilainya dengan single quotes dalam `.env`. Nilai contoh lainnya:

```dotenv
DB_HOST=infra-mysql
DB_PORT=3306
DB_NAME=lost_found
DB_USER=lostfound_app
DB_PASS=<password-user-lostfound_app>
```

Build dan jalankan hanya dua service aplikasi:

```bash
docker compose build lostfound-api lostfound-web
docker compose up -d lostfound-api lostfound-web
docker compose ps
docker compose logs --tail=100 lostfound-api lostfound-web
```

Konfigurasi Nginx global tetap dikelola reverse proxy yang sudah ada. Pastikan route/host `lost.ikeda.cloud` di proxy yang ada meneruskan ke service `lostfound-web` pada port `8080` melalui `infra-proxy`; file Compose ini tidak memublikasikan port ke host.

## Verifikasi

```bash
docker inspect infra-mysql --format '{{json .NetworkSettings.Networks}}'
docker network inspect infra-proxy
docker network inspect infra-database
docker compose ps
docker compose exec lostfound-api php -r 'new PDO("mysql:host=".getenv("DB_HOST").";port=".getenv("DB_PORT").";dbname=".getenv("DB_NAME"), getenv("DB_USER"), getenv("DB_PASS")); echo "DB OK\n";'
curl -fsS https://lost.ikeda.cloud/healthz
curl -fsS https://lost.ikeda.cloud/api/me
node tests/unit/run-node.js
php tests/api/unit.php
```

Endpoint API memakai cookie sesi HttpOnly/SameSite dan token CSRF. Endpoint mutasi tanpa `X-CSRF-Token` harus merespons `403`; `/api/admin/items` tanpa login merespons `401`, dan login non-admin merespons `403`.

## Pengujian API lengkap

Gunakan staging/database `lost_found_test` terpisah dan akun admin khusus sebelum menerima trafik. Integration runner membuat akun pengguna tes, laporan dan klaim; ia menghapus laporan tes setelah selesai, tetapi profil pengguna tes tetap tersimpan. Jangan jalankan pada `lost_found` produksi.

Siapkan database `lost_found_test` secara terpisah dengan schema yang sama, lalu jalankan API sementara pada loopback saja (jangan memakai database produksi):

```bash
docker compose run --rm --no-deps \
  -p 127.0.0.1:8080:8080 \
  -e DB_NAME=lost_found_test \
  lostfound-api \
  php -S 0.0.0.0:8080 -t /var/www/app/public /var/www/app/public/api/index.php
```

Jalankan runner dari terminal kedua:

```bash
API_TEST_DATABASE=lost_found_test \
API_BASE_URL=http://127.0.0.1:8080 \
API_TEST_ADMIN_EMAIL=admin-test@example.test \
API_TEST_ADMIN_PASSWORD='<password-akun-admin-tes>' \
node tests/api/integration.mjs
```

Tes otomatis menguji koneksi API/database, register/login/logout, listing, CSRF, ownership saat menghapus, claim, verifikasi/penolakan laporan, keputusan approve/reject klaim, dan penolakan akses admin. Jalankan juga tes unit `php tests/api/unit.php` dan `node tests/unit/run-node.js`.

## Troubleshooting

- **API 502 / upstream unavailable:** periksa status dan log `lostfound-api`; keduanya harus berada di `infra-proxy`.
- **API 500 / database gagal:** pastikan `infra-mysql` tetap berjalan dan terhubung ke `infra-database`, cek `.env`, serta verifikasi `lostfound_app` dapat mengakses `lost_found`.
- **Service unhealthy:** `lostfound-api` healthcheck melakukan koneksi MySQL; periksa DNS container `infra-mysql:3306` dan kredensial.
- **Cookie tidak tersimpan di HTTPS:** pastikan reverse proxy mengirim `X-Forwarded-Proto: https`.
- **Admin ditolak:** periksa `profiles.role`; hanya nilai `admin` yang memiliki akses moderasi.
- **Foto ditolak:** gambar dikompres browser; payload JPEG/PNG/WebP harus di bawah batas API 450 KB.

## Rollback

Schema bersifat additive; rollback kode tidak memerlukan penghapusan tabel/data. Catat commit aktif sebelum deploy. Jika rilis bermasalah, buat revert commit untuk perubahan rilis tersebut lalu rebuild dan jalankan kembali dua service:

```bash
git revert <commit-rilis>
docker compose build lostfound-api lostfound-web
docker compose up -d lostfound-api lostfound-web
```

Jangan gunakan `DROP TABLE`, menghapus volume, atau recreate `infra-mysql`. Migrasi schema/data balik manual hanya setelah backup dan review terpisah.
