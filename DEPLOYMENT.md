# Panduan Deployment — Asset Bidding

Runbook untuk DevOps: **satu host Linux, Docker Engine + Compose v2, dan Nginx di host sebagai terminasi HTTPS/WSS**. Contoh domain: `auctions.example.com`; direktori source: `/opt/asset-bidding`. Ganti keduanya sesuai lingkungan.

Dokumen mengikuti [compose.yaml](compose.yaml), [Dockerfile](Dockerfile), dan [.env.example](.env.example). Tidak ada perubahan logic aplikasi dalam dokumentasi ini. Eksekusi container Linux, konfigurasi Nginx/TLS, serta kapasitas produksi masih harus diverifikasi di staging.

## 1. Arsitektur dan data persisten

```text
Browser HTTPS / WSS
  -> Nginx host :443
    -> 127.0.0.1:3001 -> app :3000 (Next.js)
                         -> realtime :3002 (Socket.IO, jaringan Compose)
                         -> bidding_data:/app/data
```

- Jalankan **satu instance `app` dan satu `realtime`**. Konfigurasi SQLite dan broadcast saat ini belum untuk beberapa replika/host.
- Hanya port app yang dipublikasikan, pada loopback host. Jangan expose port 3002. Firewall publik hanya membuka 80/443 dan akses administrasi yang dibutuhkan.
- Volume `bidding_data` berisi `app.db`, file SQLite WAL/SHM bila ada, serta `uploads/`. Backup/migrasi harus mencakup **seluruh `/app/data`**, bukan hanya `app.db`.
- Nama volume aktual mengikuti project Compose, misalnya `asset-bidding_bidding_data`. Pertahankan project name antar release; menggantinya dapat membuat aplikasi terlihat memiliki database kosong.
- Kedua service berjalan sebagai user `node` (UID/GID 1000), root filesystem read-only, capabilities dihapus. Hanya data app dan tmpfs yang dapat ditulis.
- Jangan gunakan `docker compose down -v` atau menghapus volume produksi. Rebuild image tidak memindahkan data lokal `data/` ke container.

## 2. Persiapan host dan environment

Prasyarat: Docker Engine aktif, plugin Compose v2, Nginx dengan dukungan `proxy_cookie_flags` (minimal 1.19.3), DNS domain menuju host, sertifikat TLS valid beserta mekanisme renewal, `openssl`, `curl`, `tar`, dan `sha256sum`. Host harus memiliki waktu yang tersinkronisasi karena jadwal dan penutupan lelang memakai waktu server. Akses Docker dan file `.env` hanya untuk operator terpercaya.

Salin source release lengkap, termasuk kedua lockfile npm, ke direktori deployment. Jangan ikut menyalin `node_modules`, `.next`, atau data produksi ke build context. Node.js host tidak diperlukan untuk deployment Docker; image menggunakan Node.js 22.

```sh
cd /opt/asset-bidding
docker version
docker compose version
if [ ! -e .env ]; then
  (umask 077; cp .env.example .env)
fi
chmod 600 .env
```

Isi `.env` melalui editor aman atau secret management. Jangan menimpa `.env` release sebelumnya atau menampilkan isinya di log CI. Pada **deployment baru**, tambahkan `COMPOSE_PROJECT_NAME=asset-bidding`. Untuk instalasi yang sudah berjalan, gunakan project name yang sudah memiliki volume data; jangan langsung menggantinya dengan contoh ini.

| Variable | Nilai / aturan |
| --- | --- |
| `COMPOSE_PROJECT_NAME` | Identitas stabil stack dan volume. Contoh `asset-bidding`. |
| `AUTH_SECRET` | Secret acak minimal 32 karakter untuk session signing. Pertahankan antar release; rotasi membatalkan session lama. |
| `REALTIME_SECRET` | Secret acak minimal 32 karakter, **berbeda dari `AUTH_SECRET`**. Dipakai app dan gateway untuk komunikasi internal. |
| `INITIAL_ADMIN_PASSWORD` | Minimal 12 karakter, unik dan kuat. Tetap wajib di setiap startup Docker, tetapi hanya dipakai membuat admin pada database tanpa user. |
| `APP_PORT` | `3001` secara default; port host loopback yang juga harus sesuai upstream Nginx. |
| `APP_ORIGIN` | Origin browser persis, misalnya `https://auctions.example.com`, tanpa trailing slash/path. Protokol, hostname, dan port harus sesuai. Beberapa origin yang disetujui dapat dipisahkan koma. |
| `REALTIME_URL`, `APP_URL` | Nilai di `.env.example` untuk development lokal. Compose menetapkan sendiri `http://realtime:3002` dan `http://app:3000`; tidak perlu diubah untuk domain publik. |

Jalankan perintah berikut **dua kali**, simpan hasil berbeda untuk kedua secret. Jangan memakai contoh password atau memasukkan secret ke repository/client bundle.

```sh
openssl rand -hex 32
```

Validasi interpolasi Compose tanpa mencetak secret, kemudian build:

```sh
docker compose config --quiet
docker compose build --pull
```

`config --quiet` memvalidasi konfigurasi dan variable wajib; validasi panjang secret/password serta kesamaan kedua secret dilakukan saat app startup. Catat identitas release source dan image untuk rollback.

## 3. Pilih database baru atau migrasi sebelum startup pertama

### A. Instalasi baru

Lewati langkah migrasi. Database kosong akan dibuat saat app mulai, dengan username **`admin`** dan password dari `INITIAL_ADMIN_PASSWORD`. Simpan kredensial di secret manager.

### B. Migrasi dari folder `data/` yang sudah ada

1. Hentikan aplikasi sumber dan seluruh writer/scheduler. Buat salinan cadangan sumber terlebih dahulu; jangan menyalin SQLite yang masih ditulis.
2. Sediakan seluruh direktori sumber sebagai `/opt/asset-bidding/data`, termasuk uploads dan WAL/SHM bila ada.
3. Pastikan volume tujuan benar-benar baru/kosong. Jangan start app sebelum copy ini.
4. File sumber harus dapat dibaca UID 1000. Copy berikut menolak source tanpa database dan tujuan yang sudah berisi data.

```sh
docker compose run --rm --no-deps -T \
  --volume "$PWD/data:/source:ro" app \
  sh -ec 'test -f /source/app.db; test -z "$(ls -A /app/data)"; cp -R /source/. /app/data/'
```

Jika copy terputus, jangan melanjutkan startup atau mengulang di volume berisi salinan parsial. Periksa hasilnya dan gunakan volume baru untuk percobaan berikutnya; pertahankan sumber dan backup.

User/password hasil migrasi tetap berlaku. `INITIAL_ADMIN_PASSWORD` **tidak mereset** password admin lama. Ganti password akun lama yang lemah, termasuk default development bila pernah digunakan.

Perintah one-off di runbook memakai konfigurasi volume service, mengganti command startup, serta `--no-deps` agar scheduler tidak ikut berjalan saat copy/backup. Lihat [referensi Docker Compose run](https://docs.docker.com/reference/cli/docker/compose/run/).

## 4. Start service

```sh
docker compose up -d
docker compose ps
docker compose logs --tail=100 app realtime
curl --fail --silent --show-error http://127.0.0.1:3001/login > /dev/null
```

Sesuaikan port curl jika `APP_PORT` berubah. Tunggu kedua container `healthy`. App menunggu health gateway sebelum mulai; gateway dapat mencatat kegagalan tick sementara app masih startup. Kegagalan yang terus berulang perlu diperiksa.

Health app memeriksa `/login`; health realtime memeriksa `/health`. Status healthy belum membuktikan login, database write, scheduler, atau WebSocket bekerja. Lanjutkan smoke test setelah proxy terpasang.

## 5. Nginx, HTTPS, dan WebSocket

Contoh berikut ditempatkan pada file yang di-include dalam konteks `http`, misalnya `/etc/nginx/conf.d/asset-bidding.conf`. Sertifikat harus sudah tersedia sebelum mengaktifkan blok TLS; provisioning/renewal mengikuti prosedur DevOps organisasi. Ganti domain, path sertifikat, dan port upstream.

```nginx
map $http_upgrade $bidding_connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 80;
    server_name auctions.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name auctions.example.com;

    ssl_certificate /etc/letsencrypt/live/auctions.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/auctions.example.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;

    client_max_body_size 20m;
    proxy_cookie_flags session secure httponly samesite=lax;

    location ^~ /api/internal/ {
        return 404;
    }

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $bidding_connection_upgrade;
        proxy_read_timeout 75s;
        proxy_send_timeout 75s;
        proxy_buffering off;
        proxy_cache off;
    }
}
```

`20m` adalah contoh batas request proxy, bukan perubahan validasi upload aplikasi. Sesuaikan dengan kebijakan upload. Bila memakai ACME HTTP-01, sediakan location challenge sesuai sistem renewal sebelum redirect umum.

Contoh mengasumsikan Nginx menerima koneksi pengguna langsung dan menimpa `X-Forwarded-For`, karena rate limit login membaca IP pertama pada header tersebut. Jika ada CDN/load balancer, konfigurasikan real IP hanya dari proxy terpercaya sebelum meneruskan `$remote_addr`; jangan mempercayai header IP dari semua client.

Pertahankan URI WebSocket **`/socket.io` tanpa trailing slash** dari browser; jangan menambahkan redirect atau rewrite menjadi `/socket.io/`. Next.js sudah menangani path upstream internal. Forward header Upgrade/Connection pada semua proxy/load balancer di depan aplikasi; lihat [panduan WebSocket Nginx](https://nginx.org/en/docs/http/websocket.html).

Saat ini aplikasi memasang cookie session HttpOnly dan SameSite=Lax, tetapi belum memasang atribut Secure sendiri. Konfigurasi TLS di atas menambahkan Secure melalui [`proxy_cookie_flags`](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_cookie_flags). Jika memakai proxy lain, terapkan aturan setara dan verifikasi di browser. Jangan cache response login, API, atau halaman authenticated. Gateway mengakses endpoint internal langsung lewat jaringan Compose sehingga blok publik `/api/internal/` tidak menghalangi scheduler.

```sh
sudo nginx -t
sudo systemctl reload nginx
curl --fail --silent --show-error https://auctions.example.com/login > /dev/null
```

## 6. Smoke test sebelum menerima trafik

Lakukan perubahan data/bid hanya pada akun dan lelang uji di staging. Jangan menguji bid pada lelang produksi aktif.

- Login admin dan bidder lewat HTTPS. Pastikan cookie `session` memiliki **Secure, HttpOnly, SameSite=Lax**.
- Browser DevTools → Network → WS: koneksi `/socket.io?EIO=4&transport=websocket` mendapatkan **101 Switching Protocols**, tanpa redirect dan tanpa reconnect berulang.
- Dua browser/profile berbeda: perubahan asset, status lelang, bid/outbid, dan hasil tampil pada halaman terkait tanpa reload manual. Cek jadwal mulai/selesai dan perpanjangan anti-snipe bila digunakan.
- Form yang belum disimpan tetap mempertahankan input saat data berubah di tab lain. Import Excel, foto, export/report, dan pagination tetap bekerja.
- Logout dan penonaktifan user memutus koneksi terkait. Perubahan password mengikuti kebijakan session aplikasi yang ada; jangan mengasumsikan semua token lama dicabut.
- Uji disconnect/reconnect gateway di staging. REST tetap menjadi jalur write; browser mengambil snapshot saat reconnect dan memiliki refresh rekonsiliasi 30 detik. Gangguan notifikasi tidak membatalkan bid yang telah tersimpan.
- Pada maintenance window, restart container dan pastikan database/foto tetap ada. Healthcheck harus pulih, lalu ulangi login dan koneksi WS.

Pemeriksaan endpoint tanpa kredensial (ekspektasi berurutan: **401, 401, 404**):

```sh
curl --silent --output /dev/null --write-out '%{http_code}\n' \
  https://auctions.example.com/api/auth/me
curl --silent --output /dev/null --write-out '%{http_code}\n' \
  --request POST http://127.0.0.1:3001/api/internal/realtime/tick
curl --silent --output /dev/null --write-out '%{http_code}\n' \
  --request POST https://auctions.example.com/api/internal/realtime/tick
```

Catat release, hasil smoke test, lokasi backup, dan operator sebelum membuka akses pengguna.

## 7. Backup konsisten

Backup berikut membutuhkan maintenance singkat: **hentikan kedua service**, arsipkan seluruh data, verifikasi arsip/checksum, kemudian start container yang sama. Siapkan direktori backup yang dapat ditulis operator. Simpan di luar source/build context agar database tidak ikut terkirim saat build.

Jalankan dari direktori deployment dengan `.env` dan project name produksi yang benar. Jalankan blok sebagai satu script/shell. Jika perintah gagal, hentikan prosedur dan investigasi; service sengaja tidak otomatis dinyalakan sebelum backup terverifikasi.

```sh
(
  set -eu
  BACKUP_DIR=/var/backups/asset-bidding
  umask 077
  mkdir -p "$BACKUP_DIR"
  chmod 700 "$BACKUP_DIR"
  BACKUP_NAME="data-$(date -u +%Y%m%dT%H%M%SZ).tar.gz"
  docker compose stop app realtime
  docker compose run --rm --no-deps -T app \
    sh -ec 'test -f /app/data/app.db; cd /app/data; tar -czf - .' \
    > "$BACKUP_DIR/$BACKUP_NAME"
  tar -tzf "$BACKUP_DIR/$BACKUP_NAME" > /dev/null
  (cd "$BACKUP_DIR"; sha256sum "$BACKUP_NAME" > "$BACKUP_NAME.sha256")
  docker compose start realtime app
  docker compose ps
)
```

Arsip parsial dari prosedur gagal bukan backup valid. Simpan juga `.env` melalui secret manager serta identitas source/image yang sesuai, terpisah dari arsip data. Enkripsi salinan off-host, batasi akses, tetapkan retensi sesuai kebutuhan bisnis, dan uji restore berkala. Backup menghentikan write tetapi tidak menghentikan waktu jadwal lelang; pilih window tanpa lelang aktif.

## 8. Restore ke volume baru

Jangan menimpa volume produksi untuk mencoba restore. Gunakan release aplikasi yang sesuai backup dan `.env` dengan secret yang benar. Contoh membuat project recovery terpisah pada port loopback `3101`; pastikan port kosong. `APP_ORIGIN=http://localhost:3101` untuk pengujian lewat SSH tunnel/local browser.

Ganti nama arsip di bawah. Verifikasi checksum dari salinan backup terpercaya sebelum ekstraksi. Recovery menjalankan scheduler dan dapat mengubah status lelang salinan sesuai waktu sekarang; lakukan smoke test hanya pada data recovery.

```sh
(
  set -eu
  BACKUP_DIR=/var/backups/asset-bidding
  BACKUP_NAME=data-YYYYMMDDTHHMMSSZ.tar.gz
  (cd "$BACKUP_DIR"; sha256sum --check "$BACKUP_NAME.sha256")
  export COMPOSE_PROJECT_NAME="asset-bidding-recovery-$(date -u +%Y%m%d%H%M%S)"
  export APP_PORT=3101
  export APP_ORIGIN=http://localhost:3101
  docker compose build
  docker compose run --rm --no-deps -T app \
    sh -ec 'test -z "$(ls -A /app/data)"; tar -xzf - --no-same-owner -C /app/data; test -f /app/data/app.db' \
    < "$BACKUP_DIR/$BACKUP_NAME"
  docker compose up -d
  docker compose ps
  printf 'Recovery project: %s\n' "$COMPOSE_PROJECT_NAME"
)
```

Catat project name recovery dari output; operasi berikutnya harus menyebut project yang sama dengan `docker compose -p NAMA_PROJECT ...`. Periksa login, jumlah data, foto, dan hasil lelang. Jika restore akan dipromosikan: jadwalkan cutover, hentikan stack lama, tetapkan origin produksi di konfigurasi recovery, recreate kedua service, arahkan Nginx ke port recovery, lalu ulangi smoke test. Pastikan hanya stack yang dipilih menerima write pengguna; pertahankan volume lama sampai verifikasi selesai. Restore backup mengembalikan keadaan saat backup dan tidak membawa bid/perubahan setelahnya.

## 9. Update release dan rollback

1. Siapkan release yang bisa ditelusuri dan pertahankan source/image release sebelumnya. Jangan menyalin `.env` kosong dari release baru.
2. Gunakan `.env` dan project name yang sama. Build image baru dengan `docker compose build --pull` sementara container lama masih berjalan.
3. Pada window tanpa lelang aktif, lakukan backup terverifikasi sesuai bagian 7.
4. Jalankan perintah berikut lalu ulangi seluruh smoke test. Ada downtime saat container diganti; runbook ini tidak menjanjikan zero downtime.

```sh
docker compose up -d --force-recreate
docker compose ps
docker compose logs --tail=100 app realtime
```

Rollback aplikasi: gunakan source/image release sebelumnya dengan project name, secret, dan volume yang sama, kemudian recreate kedua service. Pastikan schema database masih kompatibel; startup aplikasi dapat menjalankan inisialisasi/migrasi database. Jika harus memulihkan database juga, ikuti restore ke volume baru dan sepakati kehilangan perubahan setelah backup sebelum cutover. Jangan menghapus volume untuk memperbaiki kegagalan startup.

## 10. Monitoring dan troubleshooting

Pantau health/restart container, HTTP 5xx/latency, error SQLite, kapasitas disk/volume, keberhasilan backup, masa berlaku TLS, koneksi WS, dan error scheduler pada log realtime. Jadwal restart/backup tidak membekukan deadline lelang. Tetapkan rotasi log Docker sesuai kebijakan host agar disk tidak penuh; Compose saat ini belum menetapkan batas log khusus.

```sh
docker compose ps
docker compose logs --tail=200 app realtime
docker compose exec -T realtime node -e "fetch('http://127.0.0.1:3002/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
docker system df
df -h
```

| Gejala | Pemeriksaan |
| --- | --- |
| App restart terus | Secret/password wajib, panjang minimum, kedua secret berbeda; baca log app. Jangan menghapus volume. |
| WebSocket gagal/reconnect | `APP_ORIGIN` harus persis origin browser; cek Upgrade/Connection, URI tanpa redirect trailing slash, kesamaan secret app/gateway, dan log realtime. |
| Tick gagal terus / status tidak maju | Periksa app dapat diakses dari gateway, `APP_URL` internal, secret, serta log kedua service. Health gateway saja tidak memvalidasi scheduler. |
| Database terlihat kosong | Periksa project name dan volume terpasang sebelum import atau membuat data baru. Jangan mengganti nama project stack lama. |
| SQLite readonly / upload gagal | Mount data harus writable oleh UID/GID 1000. Perbaiki ownership volume melalui prosedur host; pertahankan root filesystem read-only. |
| SQLite busy / disk penuh | Pastikan tidak ada app/writer tambahan, periksa kapasitas disk dan log. Jangan menjalankan beberapa replika. |
| HTTP 413 saat upload | Sesuaikan batas body Nginx/load balancer dengan kebutuhan dan batas aplikasi. |
| Build `better-sqlite3` gagal | Build memakai Dockerfile Node 22 dengan toolchain native; jangan mount/copy `node_modules` macOS ke image Linux. |
| Password admin tidak berubah | Variable bootstrap hanya berlaku saat users table kosong. Gunakan flow perubahan password aplikasi untuk akun yang ada. |

## 11. Batas validasi dan tindak lanjut sebelum production

Pemeriksaan lokal sebelumnya mencakup typecheck, build, 14 test otomatis, serta alur realtime pada aplikasi standalone/proxy lokal. **Container Linux, Nginx/TLS produksi, restore melalui Docker, dan load test belum dijalankan pada lingkungan pengembangan ini karena Docker tidak tersedia.** Verifikasi bagian tersebut di staging; status healthy bukan pengganti pengujian alur pengguna.

Audit dependency sebelumnya masih melaporkan advisory pada Next.js/PostCSS dan XLSX. DevOps bersama developer perlu meninjau versi/advisory dan remediation sebelum exposure publik. Hardening Docker dalam repo tidak berarti seluruh aplikasi sudah lulus audit keamanan. Dependency gateway Socket.IO tidak melaporkan advisory pada pemeriksaan saat implementasi; hasil itu bukan jaminan untuk release berikutnya.

Flow bisnis, endpoint REST, routing, struktur data, dan kebijakan session yang sudah ada tidak diubah oleh runbook ini.
