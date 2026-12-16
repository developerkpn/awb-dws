# Uji TCS per flow dengan Postman

Collection `AWB-DWS_TCS_per_flow.postman_collection.json` menguji alur TCS di AWB-DWS dari registrasi masuk sampai registrasi keluar, satu folder per flow: BEL, JUL, LSK, LSM dan FAME. Tap kartu disimulasikan dengan `POST /api/gate/tap`, tanpa reader asli.

## File

| File                                           | Isi                                                                                                            |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `AWB-DWS_TCS_per_flow.postman_collection.json` | Collection Postman                                                                                             |
| `setup.sql`                                    | Akun tes `pm_*`, controller tes di IP penguji (WB9 dengan dua kamera simulator), tangki dan lubang tes, DO tes |
| `skenario-uji.md`                              | Urutan uji normal dan uji kegagalan, dengan hasil yang diharapkan                                              |

## Persiapan

1. Jalankan `setup.sql` di database pabrik (`awb_site`) dengan SSMS atau sqlcmd. Jangan jalankan di database produksi.
   - API di PC yang sama dengan Postman: biarkan `@tester_ip = '127.0.0.1'`.
   - API di server lain: isi `@tester_ip` dengan IP PC yang menjalankan Postman. `POST /api/gate/tap` mengenali controller dari IP pemanggil, dan timbang mengambil jembatan timbang dari `pc_ip` PC pemanggil.
   - `@pc_weighbridge`: jembatan timbang yang tercatat saat menimbang; harus ada di `SITE_WEIGHBRIDGES` API.
   - Biarkan `CONTROLLERS_ENABLED=false` selama baris tes ini ada, karena API akan mencoba menyambung ke controller tes.
2. Isi `.env` API dengan `CCTV_ENABLED=true` dan `CCTV_TEST_ENDPOINTS=true`. Folder 01–05 memanggil `CCTV force-validate` sebelum setiap timbang, jadi berjalan tanpa kamera. Folder 06 butuh simulator kamera: `npm run cctv:sim -w @awb/site-api` (port 8765).
3. Import collection ke Postman. Pilih **No environment** di kanan atas.
4. Sesuaikan variabel collection bila perlu:
   - `base_url`: alamat API, misalnya `http://localhost:4000`.
   - `cctv_sim_url`: alamat simulator kamera, bawaan `http://127.0.0.1:8765`.
   - `origin`: sama persis dengan `APP_ORIGIN` di `.env` API. Request konsol ditolak 403 bila berbeda.
   - `console_username` dan `console_password`: akun konsol.
   - `plate_number`, `license_number`, `driver_name`, `transporter_code`, `destination_code`: data master yang ada di database.
5. Semua akun `pm_*` memakai password `password123`.

Nomor kartu, tiket antrean, ID dan nomor registrasi tiap flow terisi otomatis (`card_bel`, `reg_id_bel`, `reg_no_bel`, dan seterusnya). Nomor kartu dan tiket dibuat acak setiap kali "Registrasi masuk" dikirim, jadi collection bisa diulang tanpa mengganti variabel.

## Urutan

Jalankan **00 Persiapan** dulu, lalu folder flow mana saja. Setiap timbang didahului `CCTV force-validate` (WB IN atau WB OUT), pengganti kamera seperti tes manual di sistem lama. Setiap folder flow berdiri sendiri; jalankan request di dalamnya dari atas ke bawah.

| Folder                                          | Tahap                                                                                                                                                                           | DO tes       |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| 00 Persiapan                                    | Health, login konsol (cookie), login akun TCS (token)                                                                                                                           |              |
| 01 BEL (pembelian)                              | wb_in, sampling, lab (hold lalu disetujui lab leader), unloading, wb_out, plus tes negatif                                                                                      | `PM-DO-BEL`  |
| 02 JUL (penjualan)                              | wb_in, inspection, loading, sampling, lab, wb_out. Hanya inspection yang wajib tap                                                                                              | `PM-DO-JUL`  |
| 03 LSK (langsir keluar, tanpa QC)               | wb_in, inspection (`run_qc = false`), loading, wb_out. Sampling dan lab dilewati                                                                                                | `PM-DO-LSK`  |
| 04 LSM (langsir masuk, dengan QC)               | wb_in, inspection (`run_qc = true`), sampling, lab, unloading, wb_out                                                                                                           | `PM-DO-LSM`  |
| 05 FAME (hanya timbang)                         | wb_in, wb_out                                                                                                                                                                   | `PM-DO-FAME` |
| 06a CCTV: sesi manual                           | Start, status, detect (502 tanpa kamera asli), force-validate, stop, lalu manajer reject untuk membersihkan                                                                     | `PM-DO-BEL`  |
| 06b CCTV: orang di timbangan, keputusan manajer | Tap WB IN memulai kamera, simulator diisi 1 orang, timbang pertama: berat disimpan dan truk ditahan di `wb_in`, timbang ulang 409, manajer approve memajukan truk ke `sampling` | `PM-DO-BEL`  |
| 07 LSK dengan QC                                | Seperti 03, tetapi inspection `run_qc = true`: loading, sampling dan lab lalu wb_out                                                                                            | `PM-DO-LSK`  |
| 08 LSM tanpa QC                                 | Seperti 04, tetapi inspection `run_qc = false`: sampling dan lab dilewati, langsung unloading                                                                                   | `PM-DO-LSM`  |
| 09 BEL ditolak di lab                           | Lab reject: truk langsung ke wb_out tanpa unloading, timbang keluar dengan muatannya (netto 0), registrasi keluar                                                               | `PM-DO-BEL`  |
| 10 Blacklist supir                              | Jalankan setelah 06b. Manajer memblokir SIM yang ditandai CCTV di 06b, registrasi baru dengan SIM itu ditolak, lalu blokir dibuka                                               |              |
| 11 Uji kegagalan                                | Satu truk BEL sampai keluar; di setiap tahap permintaan yang salah harus ditolak dulu (lihat `skenario-uji.md`)                                                                 | `PM-DO-BEL`  |

`setup.sql` boleh dijalankan ulang. Akun `pm_*` yang sudah ada hanya disetel ulang password dan role-nya. DO tes dibuka lagi dengan kuantitas besar, jadi tidak habis.

## Catatan

- Satu IP penguji dianggap satu board controller. Nomor reader hanya memilih baris controller dan tidak membatasi sisi, jadi tes "tap di sisi yang salah" tidak bisa diuji dengan setup ini.
- Setiap submit tahap mengirim `stage_code`. Di JUL, sampling dan lab aktif bersamaan, jadi tanpa `stage_code` server bisa memilih tahap yang salah dan menolak dengan `Access denied`.
- `reference_data` di config unloading kosong karena field `tank_id` dan `hole_id` tidak punya `source`. Collection memakai tangki tes dari `setup.sql`.
- Inspection diisi akun sampling: role `sampling_operator` juga melayani stasiun inspection.
- Folder 10 memblokir SIM `license_number`. Bila berhenti di tengah, jalankan request "Buka blokir" di folder itu; selama SIM masih diblokir, registrasi di folder lain ditolak.
- Setiap timbang mengirim `manualReason`. Timbang dari konsol di jembatan timbang yang punya `kiosk_reader` (tanpa operator) wajib beralasan (K-99); di jembatan biasa isian ini diabaikan.

## Hasil uji di database lokal (2026-12-16)

Semua flow lolos (216 request, 328 assertion), kecuali satu tes yang menunjukkan temuan (nama request diawali "Temuan:"):

1. **Role TCS per komoditi ditolak.** `pm_sampling_cpo` (role `sampling_operator_cpo`) mendapat `Access denied for this station and commodity`. Role per komoditi dari VCF memakai kode pendek (`cpo`), sedangkan registrasi AWB-DWS memakai kode komoditi SAP (`8010-10.11102`). Akibatnya hanya role umum (`sampling_operator`, `lab_operator`, `loading_operator`) dan `admin` yang bisa submit. Hal yang sama terjadi di `mst_flow_rule`: aturan per komoditi (`BEL-CPO`, `JUL-PK`, dan seterusnya) tidak pernah cocok, sehingga semua truk memakai flow umum `BEL`, `JUL`, `LSK` atau `LSM`. Hanya FAME yang cocok karena aturannya memakai kode SAP.
   Temuan lama "override CCTV approve di WB IN melewati timbangan" sudah selesai: berat kini disimpan saat CCTV gagal, sehingga approve memajukan truk yang sudah ditimbang (K-96).
