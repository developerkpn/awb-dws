# Skenario uji TCS dengan Postman

Urutan uji untuk collection `AWB-DWS_TCS_per_flow.postman_collection.json`. Persiapan (setup.sql, `.env`, variabel) ada di `README.md`. Setiap request sudah punya test; hasilnya terlihat di tab **Test Results** Postman atau di ringkasan newman.

Collection punya tiga bagian:

1. **00 Persiapan**: selalu dijalankan pertama, karena mengisi cookie konsol dan token TCS.
2. **A. Uji normal (berhasil)**: setiap truk berjalan dari registrasi masuk sampai registrasi keluar tanpa penolakan.
3. **B. Uji kegagalan**: permintaan yang harus ditolak atau ditahan.

Cara menjalankan satu bagian di Postman: klik kanan folder **A** atau **B**, pilih **Run folder**, lalu centang juga **00 Persiapan** di urutan pertama. Dengan newman:

```
npx newman run AWB-DWS_TCS_per_flow.postman_collection.json --folder "00 Persiapan" --folder "A. Uji normal (berhasil)"
npx newman run AWB-DWS_TCS_per_flow.postman_collection.json --folder "00 Persiapan" --folder "B. Uji kegagalan"
```

## A. Uji normal (berhasil)

Hasil akhir yang diharapkan di setiap folder: timbang kedua mengisi netto, registrasi keluar 200, dan timeline manajer berstatus `completed`.

| Folder                  | Alur yang diuji                                                                                  | Titik cek penting                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| A1 BEL (pembelian)      | Timbang masuk, sampling, lab hold out spec, lab leader setujui, unloading, timbang keluar, tiket | Lab hold menerbitkan nomor BA; setelah lab leader setuju truk ke `unloading`                    |
| A2 JUL (penjualan)      | Timbang masuk kosong, inspection, loading, sampling dan lab paralel, timbang keluar isi          | Setelah loading truk ke `sampling`, setelah lab ke `wb_out`                                     |
| A3 LSK tanpa QC         | Inspection `run_qc = false`, loading, langsung timbang keluar                                    | Setelah loading truk ke `wb_out` (sampling dan lab dilewati)                                    |
| A4 LSK dengan QC        | Inspection `run_qc = true`, loading, sampling, lab, timbang keluar                               | Setelah loading truk ke `sampling`                                                              |
| A5 LSM dengan QC        | Inspection `run_qc = true`, sampling, lab, unloading, timbang keluar                             | Setelah inspection truk ke `sampling`                                                           |
| A6 LSM tanpa QC         | Inspection `run_qc = false`, langsung unloading                                                  | Setelah inspection truk ke `unloading`                                                          |
| A7 FAME (hanya timbang) | Timbang masuk dan keluar saja                                                                    | Setelah timbang pertama truk ke `wb_out`                                                        |
| A8 CCTV: sesi manual    | Start, status, detect, force-validate dan stop sesi kamera                                       | Force-validate memberi `cctv_validation = true`; detect 502 tanpa kamera asli memang diharapkan |

## B. Uji kegagalan

Kolom "Diharapkan" adalah hasil yang benar. Bila API menerima permintaan yang seharusnya ditolak, berarti ada bug.

### B1 Penolakan per tahap

Satu truk BEL dibawa sampai keluar; di setiap tahap dicoba dulu permintaan yang salah, lalu yang benar.

| Tahap          | Kasus                                           | Diharapkan                                                          |
| -------------- | ----------------------------------------------- | ------------------------------------------------------------------- |
| Registrasi     | WB IN dimajukan dari aplikasi Android           | 422: tahap timbang hanya dimajukan dari konsol                      |
| Registrasi     | Registrasi lain dengan kartu yang masih dipakai | 422, kartu masih dipegang registrasi lain                           |
| Tap            | Tap kartu yang tidak terdaftar                  | 403, `outcome: rejected`, "No active registration for this card"    |
| Timbang masuk  | Berat 0 kg                                      | 422, "The weight must be more than 0 kg"                            |
| Timbang masuk  | Timbang pertama dua kali                        | 409, "is not waiting for the first weight"                          |
| Keluar         | Registrasi keluar sebelum timbang keluar        | 409, "is not waiting for registration out"                          |
| Sampling       | Submit sebelum tap di stasiun                   | 403, "not tapped"                                                   |
| Sampling       | Submit dengan role per komoditi (temuan)        | Seharusnya 403 karena belum tap; saat ini "Access denied" (lihat C) |
| Sampling       | Submit tanpa token                              | 401, "Unauthenticated"                                              |
| Sampling       | Submit tanpa foto                               | 422, "At least 1 photos are required"                               |
| Lab            | Submit tanpa hasil uji (FFA dan lainnya)        | 422, isian wajib lab disebut satu per satu                          |
| Unloading      | Finish sebelum start                            | 422: unloading harus start dulu                                     |
| Timbang keluar | Berat sama dengan timbang pertama               | 422, "the net would be 0"                                           |
| Setelah keluar | Tap kartu yang sudah keluar                     | 403, `outcome: rejected`                                            |
| Konsol         | Buka palang tanpa alasan                        | 422, `reason` wajib (K-99)                                          |

### B2–B4

| Folder                                         | Diharapkan                                                                                                                                                                  |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B2 BEL ditolak di lab                          | Lab reject: truk langsung ke `wb_out` tanpa unloading, keluar dengan muatannya (netto 0, tanpa potongan)                                                                    |
| B3 CCTV: orang di timbangan, keputusan manajer | Butuh `npm run cctv:sim`. Berat disimpan tetapi truk ditahan di `wb_in`; timbang ulang 409; truk masuk daftar CCTV gagal; setelah manajer approve truk lanjut ke `sampling` |
| B4 Blacklist supir (setelah B3)                | Setelah SIM diblokir, registrasi baru dengan SIM itu 422 "blacklist"; setelah buka blokir status kembali `flagged`                                                          |

## C. Hasil uji terakhir dan temuan

Database lokal, 2026-12-16: A lolos semua (152 request, 226 assertion); B 72 request, 110 assertion, satu gagal yang memang temuan:

1. **Role TCS per komoditi ditolak** (B1 / Temuan): `sampling_operator_cpo` mendapat "Access denied for this station and commodity", karena role VCF memakai kode komoditi pendek sedangkan registrasi memakai kode SAP. Rinciannya di `README.md`.
2. **Timbang di konsol tidak mewajibkan tap WB.** Timbang pertama sebelum tap WB IN diterima. Dengan CCTV aktif, kamera belum berjalan sehingga truk ditahan dan supir ditandai; tanpa CCTV, berat langsung tersimpan. Belum ada aturan yang mewajibkan tap sebelum timbang dari konsol, jadi kasus ini tidak dimasukkan ke B1.

Timbang tanpa operator (tiga tap: palang masuk, reader data, reader timbang) belum ada di collection; alur dan validasinya diuji oleh `apps/site/api/tests/wb-lane.test.ts`.
