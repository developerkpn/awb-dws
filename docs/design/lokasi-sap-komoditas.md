# Lokasi SAP per komoditas (K1 dan K2)

Catatan desain, 10 Des 2026. Belum diimplementasikan.

## Latar belakang

- Di WB.NET, company EU punya dua kode lokasi, K1 dan K2. Keduanya pabrik yang sama: 3 timbangan, operator, master supir dan master truk sama. WB.NET menyalin master supir dan truk ke kedua lokasi dengan isi yang sama (12.070 supir dan 9.210 truk di tiap lokasi).
- K2 hanya untuk cangkang: `8030-10.11101` SHELL PALM dan `929.001.019` SHELL, PALM (CANGKANG SAWIT). K1 untuk semua komoditas lain.
- WB.NET produksi, Des 2025–Nov 2026: K1 122.235 truk, K2 1.381 truk.
- Pembagian ini hanya dipakai untuk lokasi WB di SAP (`ZwbLoc`) saat GR: K1 = `EU23`, K2 = `EU53`.
- WB.NET menyebut nilai ini `coySAP` ("SAP Kode Lokasi" di pengaturan SAP Koneksi). Nilainya bukan kode company, jadi nama itu tidak dipakai di awb-dws. awb-dws sudah memakai nilai yang sama di `SITE_WB_LOCATION` (`EU23`) untuk menyaring master dari SAP.

## Keputusan

- K1 dan K2 dilayani satu server awb-dws.
- Lokasi SAP ditentukan per komoditas, disimpan di `mst_commodity` pada kolom baru `sap_wb_location` (`NVarChar(10)`, boleh kosong).
  - Kosong berarti lokasi default plant, yaitu `SITE_WB_LOCATION` (`EU23`).
  - Komoditas cangkang diisi `EU53`.
- Kolom ini disimpan dulu untuk dipakai saat hasil timbang dikirim ke SAP (`ZWB_LOC`). Alur registrasi, timbang dan laporan tidak berubah.

## Yang perlu diperhatikan saat implementasi

- `SITE_LOCATION_CODE` masih satu nilai (K1). Kalau laporan perlu menampilkan K1/K2, ambil dari lokasi SAP komoditasnya, bukan dari env.
- Backfill WB.NET (`masters:backfill`) hanya membaca satu company/location:
  - `8030-10.11101` ada di master komoditas K1.
  - `929.001.019` belum ada di master komoditas salinan uji WB.NET (data sampai Feb 2026), padahal dipakai 186 truk K2 di produksi.
  - 349 kontrak K2 tidak ikut.
  - Jadi backfill perlu membaca K2 juga, atau komoditas dan kontrak cangkang ditarik dari SAP.
- DO dan PO dari SAP juga membawa plant (`ZSLIPSet`, plant di PO). Perlu dicek apakah nilainya sama dengan `EU23`/`EU53`; kalau sama, bisa dipakai untuk memeriksa `sap_wb_location` sebelum push.
- Nilai lokasi SAP sudah dicek di pengaturan lokasi WB.NET produksi (`wb_location.coySAP`): K1 "KIJING (CPO, POME)" = `EU23` dan K2 "KIJING (CANGKANG)" = `EU53`. Integrasi SAP aktif di keduanya.
