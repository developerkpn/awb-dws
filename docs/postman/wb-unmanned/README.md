# Uji timbang tanpa operator dengan Postman

Collection `AWB-DWS_WB_unmanned.postman_collection.json` menguji timbang tanpa operator (tiga tap) di lane tes **WB8**: tap palang masuk, tap reader data di kiosk, tap reader timbang. Berat dibaca dari simulator indikator, bukan diketik. Tap kartu disimulasikan dengan `POST /api/gate/tap` beserta nomor reader.

## File

| File                                          | Isi                                                               |
| --------------------------------------------- | ----------------------------------------------------------------- |
| `AWB-DWS_WB_unmanned.postman_collection.json` | Collection Postman                                                |
| `setup.sql`                                   | Lane tes WB8 di IP penguji, cek tara FAME dan batas tara truk tes |

## Persiapan

1. Jalankan `docs/postman/tcs-e2e/setup.sql` (akun `pm_*`, DO tes), lalu `setup.sql` di folder ini. Keduanya di database pabrik `awb_site`, jangan di database produksi. `setup.sql` di folder ini:
   - membuat lane WB8 di `@tester_ip`: sisi A reader palang 1, reader data 2, reader timbang 3; sisi B reader palang 4; kamera di simulator kamera (port 8765);
   - menonaktifkan (bukan menghapus) controller WB lain di `@tester_ip` selain WB9, karena satu IP dianggap satu board dengan reader 1–9;
   - menyalakan cek tara untuk komoditi FAME dan mengisi batas tara truk tes 4000–6000 kg (untuk kasus over tare);
   - mengosongkan sesi lane WB8 dari run sebelumnya.
2. Tambahkan indikator WB8 ke `INDICATORS` di `.env` API, lalu nyalakan ulang API:
   ```
   INDICATORS=[{"lane":"WB8","host":"127.0.0.1","port":4108}]
   ```
   Juga `CCTV_ENABLED=true` dan `CCTV_TEST_ENDPOINTS=true`, seperti collection TCS.
3. Nyalakan dua simulator:
   ```
   npm run indicator:sim -w @awb/site-api -- 4108 4118
   npm run cctv:sim -w @awb/site-api
   ```
   Simulator indikator mengirim berat ke API lewat port 4108 dan diatur Postman lewat `http://127.0.0.1:4118` (`/set?kg=5000&settle=0`, `/pause?seconds=5`).
4. Import collection, pilih **No environment**. Variabel sama dengan collection TCS, ditambah `indicator_url` dan nomor reader (`entry_reader_a`, `entry_reader_b`, `data_reader`, `capture_reader`).

ID registrasi, kartu dan tiket terisi otomatis. Beberapa request menunggu 0,5–6 detik di script-nya, karena indikator perlu waktu untuk stabil atau tersambung lagi.

## Urutan dan hasil yang diharapkan

Jalankan **00 Persiapan** dulu, lalu **A** atau **B** (klik kanan, **Run folder**, centang juga 00 Persiapan di urutan pertama). Di dalam B, B6 harus setelah B5.

### A. Uji normal (berhasil)

| Folder                                           | Alur                                                                                                                                         | Diharapkan                                                                                              |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| A1 FAME tanpa operator: timbang masuk dan keluar | Timbangan kosong, tap palang A, tap reader data, berat 5000 kg, tap reader timbang; lalu sisi B dengan 30000 kg; registrasi keluar dan tiket | Setiap tap timbang `EXIT_AUTHORIZED` dengan nomor timbang; tahap `wb_out` lalu `regist_out`; keluar 200 |

### B. Uji kegagalan

| Folder                             | Kasus                                          | Diharapkan                                                                                                                              |
| ---------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| B1 Urutan tap salah                | Tap reader data sebelum palang masuk           | 403 "Tap kartu di palang masuk dulu"                                                                                                    |
|                                    | Tap reader timbang sebelum reader data         | 403 "Tap kartu di reader data dulu"                                                                                                     |
| B2 Palang masuk menolak            | Indikator 800 kg                               | 403 "timbangan belum kosong: 800 kg"                                                                                                    |
|                                    | Indikator diam lebih dari 3 detik              | 403 "Timbangan tidak terbaca"                                                                                                           |
|                                    | Truk kedua tap saat truk pertama di timbangan  | 403 "Timbangan sedang dipakai truk lain"                                                                                                |
| B3 Berat ditolak di reader timbang | Indikator 100 kg                               | 403 "Truk belum berada di atas timbangan", lane tetap `TAP1_VERIFIED`                                                                   |
|                                    | Berat masih bergoyang                          | 403 "Berat belum stabil", lane tetap `TAP1_VERIFIED`                                                                                    |
|                                    | Indikator sempat putus sejak truk masuk        | 403 "Indikator timbangan sempat terputus", lane `FAULT`, berat tidak disimpan                                                           |
| B4 Over tare saat timbang keluar   | Tara 9000 kg, di luar 4000–6000 kg             | 403 "over tare", lane `FAULT`; petugas menimbang di konsol dengan alasan, tersimpan `isOverTare`                                        |
| B5 CCTV gagal                      | Ada orang di timbangan saat tap reader timbang | 403, lane `FAULT` (CCTV hold); tap lagi "tunggu keputusan manajer"; truk lain ditolak sampai manajer approve, lalu truk lain bisa masuk |
| B6 Supir diblokir (setelah B5)     | SIM diblokir setelah registrasi                | 403 "Supir diblokir" di palang masuk; setelah buka blokir palang terbuka                                                                |

Truk yang berhenti di tengah (B2 truk kedua, B3) dibatalkan di akhir folder lewat keputusan reject manajer, supaya tidak tertinggal sebagai truk aktif.

## Catatan

- B6 memblokir SIM `license_number`. Bila berhenti di tengah, jalankan "Buka blokir" di B6; selama SIM diblokir, registrasi di kedua collection ditolak.
- Kasus "kartu dipakai di timbangan lain" dan alasan wajib untuk timbang dari konsol di jembatan tanpa operator butuh lane kedua atau PC yang dipetakan ke WB8; keduanya diuji oleh `apps/site/api/tests/wb-lane.test.ts`.

## Hasil uji di database lokal (2026-12-16)

Semua lolos (116 request, 174 assertion), juga saat diulang dan saat A dan B dijalankan terpisah.
