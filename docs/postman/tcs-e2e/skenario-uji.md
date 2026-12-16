# Skenario uji TCS dengan Postman

Urutan uji untuk collection `AWB-DWS_TCS_per_flow.postman_collection.json`. Persiapan (setup.sql, `.env`, variabel) ada di `README.md`. Setiap request sudah punya test; hasilnya terlihat di tab **Test Results** Postman atau di ringkasan newman.

Jalankan semua sekaligus dengan **Run collection**, atau per folder dari atas ke bawah. Folder 00 selalu dijalankan pertama karena mengisi cookie konsol dan token TCS.

## A. Uji normal (berhasil)

Setiap folder membawa satu truk dari registrasi masuk sampai registrasi keluar. Hasil akhir yang diharapkan di semua folder: timbang kedua mengisi netto, registrasi keluar 200, dan timeline manajer berstatus `completed`.

| Urutan | Folder                  | Alur yang diuji                                                                                  | Titik cek penting                                                                                    |
| ------ | ----------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| 1      | 00 Persiapan            | Health, login konsol, login akun TCS                                                             | Semua 200; token tersimpan                                                                           |
| 2      | 01 BEL (pembelian)      | Timbang masuk, sampling, lab hold out spec, lab leader setujui, unloading, timbang keluar, tiket | Lab hold menerbitkan nomor BA; setelah lab leader setuju truk ke `unloading`                         |
| 3      | 02 JUL (penjualan)      | Timbang masuk kosong, inspection, loading, sampling dan lab paralel, timbang keluar isi          | Setelah loading truk ke `sampling`, setelah lab ke `wb_out`                                          |
| 4      | 03 LSK tanpa QC         | Inspection `run_qc = false`, loading, langsung timbang keluar                                    | Setelah loading truk ke `wb_out` (sampling dan lab dilewati)                                         |
| 5      | 07 LSK dengan QC        | Inspection `run_qc = true`, loading, sampling, lab, timbang keluar                               | Setelah loading truk ke `sampling`                                                                   |
| 6      | 04 LSM dengan QC        | Inspection `run_qc = true`, sampling, lab, unloading, timbang keluar                             | Setelah inspection truk ke `sampling`                                                                |
| 7      | 08 LSM tanpa QC         | Inspection `run_qc = false`, langsung unloading                                                  | Setelah inspection truk ke `unloading`                                                               |
| 8      | 05 FAME (hanya timbang) | Timbang masuk dan keluar saja                                                                    | Setelah timbang pertama truk ke `wb_out`                                                             |
| 9      | 06a CCTV: sesi manual   | Start, status, detect, force-validate dan stop sesi kamera                                       | Force-validate memberi `cctv_validation = true`; detect 502 bila tanpa kamera asli memang diharapkan |

Setiap timbang di folder ini didahului `CCTV force-validate`, pengganti kamera saat tes.

## B. Uji kegagalan

Kasus yang harus **ditolak** atau **ditahan**. Kolom "Diharapkan" adalah hasil yang benar; bila API menerima, berarti ada bug.

### B1. Folder 11 Uji kegagalan

Satu truk BEL dibawa sampai keluar; di setiap tahap dicoba dulu permintaan yang salah, lalu yang benar.

| Kasus                                        | Diharapkan                                                       |
| -------------------------------------------- | ---------------------------------------------------------------- |
| Registrasi dengan kartu yang masih dipakai   | 422, kartu masih dipegang registrasi lain                        |
| Tap kartu yang tidak terdaftar               | 403, `outcome: rejected`, "No active registration for this card" |
| Timbang dengan berat 0 kg                    | 422, "The weight must be more than 0 kg"                         |
| Timbang pertama dua kali                     | 409, "is not waiting for the first weight"                       |
| Registrasi keluar sebelum timbang keluar     | 409, "is not waiting for registration out"                       |
| Submit tahap tanpa token                     | 401, "Unauthenticated"                                           |
| Submit sampling tanpa foto                   | 422, "At least 1 photos are required"                            |
| Submit lab tanpa hasil uji (FFA dan lainnya) | 422, isian wajib lab disebut satu per satu                       |
| Timbang kedua sama dengan timbang pertama    | 422, "the net would be 0"                                        |
| Buka palang dari konsol tanpa alasan         | 422, `reason` wajib (K-99)                                       |

### B2. Kasus gagal di folder lain

| Folder dan request                                      | Diharapkan                                                                                                                                           |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01 BEL / Negatif: WB IN dari aplikasi ditolak           | 422: tahap timbang hanya dimajukan dari konsol                                                                                                       |
| 01 BEL / Negatif: sampling sebelum tap ditolak          | 403, "not tapped"                                                                                                                                    |
| 01 BEL / Negatif: finish sebelum start ditolak          | 422: unloading harus start dulu                                                                                                                      |
| 01 BEL / Negatif: tap kartu yang sudah keluar ditolak   | 403, `outcome: rejected`                                                                                                                             |
| 09 BEL ditolak di lab                                   | Lab reject: truk langsung ke `wb_out` tanpa unloading, keluar dengan muatannya (netto 0)                                                             |
| 06b CCTV: orang di timbangan (butuh `npm run cctv:sim`) | Berat disimpan tetapi truk ditahan di `wb_in`; timbang ulang 409; masuk daftar CCTV gagal manajer; setelah manajer approve truk lanjut ke `sampling` |
| 10 Blacklist supir (setelah 06b)                        | Setelah SIM diblokir, registrasi baru dengan SIM itu 422 "blacklist"; setelah buka blokir status kembali `flagged`                                   |

## C. Hasil uji terakhir dan temuan

Database lokal, 2026-12-16: 216 request, 328 assertion, satu gagal yang memang temuan:

1. **Role TCS per komoditi ditolak** (01 BEL / Temuan): `sampling_operator_cpo` mendapat "Access denied for this station and commodity", karena role VCF memakai kode komoditi pendek sedangkan registrasi memakai kode SAP. Rinciannya di `README.md`.
2. **Timbang di konsol tidak mewajibkan tap WB.** Timbang pertama sebelum tap WB IN diterima. Dengan CCTV aktif, kamera belum berjalan sehingga truk ditahan dan supir ditandai; tanpa CCTV, berat langsung tersimpan. Belum ada aturan yang mewajibkan tap sebelum timbang dari konsol, jadi kasus ini tidak dimasukkan ke folder 11.

Timbang tanpa operator (tiga tap: palang masuk, reader data, reader timbang) belum ada di collection; alur dan validasinya diuji oleh `apps/site/api/tests/wb-lane.test.ts`.
