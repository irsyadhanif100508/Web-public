# HAM Maktabah Cloud Web

Web publik untuk Vercel. Web ini tidak mengakses ESP32 langsung. Semua kontrol lewat Supabase:

1. Web insert command ke `device_commands`.
2. ESP32 polling Supabase saat online.
3. ESP32 menjalankan command dan update `device_status`.
4. Kalau internet mati, gunakan web lokal ESP32 (`192.168.x.x` atau AP `192.168.4.1`).

## Setup

1. Buat project Supabase.
2. Jalankan SQL di `../supabase/schema.sql`.
3. Copy `config.example.js` menjadi `config.js`.
4. Isi:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `DEFAULT_DEVICE_ID`
5. Deploy folder `public-web` ke Vercel sebagai static site.

## Command Yang Didukung

- `toggle`
- `play` dengan payload `{ "path": "/Al-Quran/file.mp3" }`
- `next`
- `prev`
- `stop`
- `resumeLast`
- `vol` dengan payload `{ "value": 10 }`
- `scan_wifi`
- `save_wifi` dengan payload `{ "ssid": "...", "password": "..." }`
- `switch_ap`
- `restart`
- `download_file` dengan payload `{ "storage_bucket": "audio-files", "storage_path": "...", "name": "...", "category": "...", "size": 123 }`

## Upload Audio

Web publik menolak upload file di atas 20 MB.

Upload masuk ke Supabase Storage bucket `audio-files`, lalu command `download_file` dikirim untuk ESP32. ESP32 harus men-download file itu secara streaming ke SD card.

## Catatan Wi-Fi

Scan Wi-Fi hanya bisa dilakukan ESP32. Web publik cuma meminta ESP32 scan.

Mengubah Wi-Fi dari internet berisiko membuat device offline kalau SSID/password salah. Karena itu ESP32 harus tetap punya fallback AP lokal.
