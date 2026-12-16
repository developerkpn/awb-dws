# Streamer CCTV jembatan timbang

`cctvtes.py` membaca kamera satu jembatan timbang dan menghitung orang, truk dan dirigen di zona timbang. Site API menjalankannya dan memakai hasilnya untuk cek CCTV saat timbang (K-96).

## Cara kerjanya

- **Satu proses per jembatan timbang.** Kamera diberikan sebagai `--cameras side_a=<ip>,side_b=<ip>`. Tiap kamera punya thread sendiri dengan stream RTSP (TCP, latensi rendah) dan model YOLO sendiri.
- **Deteksi** berjalan tiap frame ke-3 dari 12 fps, hanya untuk kotak yang titik tengahnya ada di zona: poligon `CAMERA_PERIMETERS`, atau persegi di tengah frame bila poligonnya belum ada. Jumlah baru dipakai setelah sama di dua deteksi berturut-turut.
- **Log deteksi:** setiap jumlah berubah, dan paling lambat tiap 5 detik, satu entri bertanda waktu (`person_count`, `truck_count`, `truck_bbox`, `jerrycan_count`) masuk `detection_log`, disertai foto bukti.

| Endpoint                   | Isi                                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /stream/<label>.mjpg` | MJPEG langsung satu kamera, dengan kotak deteksi dan zona                                                                                                                       |
| `GET /health`              | Per kamera: `stream_healthy`, `stream_status`, jumlah orang/truk/dirigen, `truck_bbox`, `detection_log`, `error`. `people_count` dan `chair_count` adalah alias yang dibaca API |
| `POST /shutdown`           | Menghentikan streamer. Sengaja POST, supaya tautan atau gambar di halaman lain tidak bisa mematikan kamera                                                                      |

`--mode detect` tidak membuka port: kamera dijalankan selama `--timeout` detik, lalu `detection_log` per kamera dicetak sebagai JSON.

## Dijalankan oleh site API

`src/devices/cctv/cctv.streamer.ts` memulai satu streamer saat tap WB, dengan `--wb-station wb_<usage>` (mis. `wb_wb1`) dan port `cctv_stream_port` atau port bebas mulai 8765.

- **`CCTV_RUNNER=docker`** (bawaan): `docker run` image `CCTV_STREAM_IMAGE`, port hanya di loopback, `public/hasil_deteksi` milik API di-mount ke `/public/hasil_deteksi`. Image dibuat dari folder ini (`docker build -t cctv-streamer:latest apps/site/api/cctv`); `yolo11s.pt` diunduh saat build.
- **`CCTV_RUNNER=native`:** `CCTV_PYTHON` menjalankan `CCTV_SCRIPT` di mesin API. Perlu paket di `requirements.txt` dan `yolo11s.pt` di folder ini, atau path lain di `CCTV_YOLO_MODEL`.
- **Login kamera hanya dari env** `CCTV_RTSP_USER` dan `CCTV_RTSP_PASSWORD`, diteruskan ke streamer sebagai env sehingga tidak terlihat di daftar proses. API tidak memakai `--rtsp-user`/`--rtsp-password`.
- **Docker hanya meneruskan env login.** Env streamer lain di bawah ini berlaku di mode native; di docker nilainya bawaan kecuali diatur di image.
- **Streamer always-on:** bila `CCTV_STREAM_HOST` bukan loopback atau port-nya ada di `CCTV_ALWAYS_ON_PORTS`, streamer dijalankan di luar API dengan `--idle-timeout 0 --max-runtime 0`. API hanya membaca `/health` dan stream-nya.

## Pengaturan dan alasannya

- **Batas log deteksi** (`DETECTION_LOG_MAXLEN` 4800, ±20 menit per kamera). API hanya butuh ±`CCTV_WINDOW_SECONDS` di sekitar waktu timbang, ditambah jeda sampai cek dijalankan. Tanpa batas, `/health` streamer always-on membesar sampai megabyte dan melambat, karena seluruh log di-encode di setiap panggilan.
- **Confidence** (`YOLO_CONF_THRESHOLD` `0.5`) berlaku untuk orang dan truk. Truk yang terlihat dari depan sering di bawah `0.75`; akibatnya deteksi orang sedikit lebih sensitif.
- **Kelas truk** (`TRUCK_CLASS_IDS`): model menyebut truk tangki `car`, `train` atau `truck` tergantung sudut, jadi ketiganya dihitung sebagai truk. Kotak yang bertumpuk (IoU > `0.4`) digabung agar satu truk tidak terhitung dua.
- **Dirigen:** COCO tidak punya kelas dirigen. Kelasnya dicari menurut nama (`JERRYCAN_CLASS_NAMES`) di model utama bila sudah dilatih dengan kelas itu, lalu di `jerrycan.pt` (`CCTV_JERRYCAN_MODEL`); bila tidak ada, deteksi dirigen mati. Saat mati `jerrycan_count` bernilai `null` dan tidak muncul di log, bukan `0`: `0` berarti sudah dilihat dan bersih.
- **Confidence dirigen** (`CCTV_JERRYCAN_CONF`, bawaan `0.5`): satu dirigen di atas nilai ini membuat timbangan tidak valid. Ukur ulang presisi dan recall pada nilai ini setiap kali model dilatih ulang.
- **Resolusi dirigen** (`CCTV_JERRYCAN_IMGSZ`, bawaan 640). Kamera mengirim 2688×1520, jadi dirigen setinggi ±100 px tinggal ±24 px di 640, dekat batas yang masih dikenali YOLO; kemungkinan perlu 1280. Tidak dinaikkan secara bawaan karena menambah beban GPU tiap frame dan mesin streamer tidak stabil di beban GPU terus-menerus: naikkan saat pengujian sambil memantau suhu.
- **Preview** diperkecil ke lebar 960 px. Frame penuh ±1 MB pada 12 fps terlalu berat untuk browser operator; deteksi tetap memakai frame penuh.
- **Frame basi** (`CCTV_STALE_AFTER_SECONDS`, bawaan 5, minimal 3). Server HTTP bisa tetap menjawab saat RTSP sudah putus, jadi kamera yang frame terakhirnya lebih tua dari batas ini `stream_healthy=false` dan stream-nya berhenti mengirim gambar lama. API meloloskan kamera seperti ini tanpa cek.
- **Idle dan lama jalan** (`--idle-timeout`, `--max-runtime`; dari API `CCTV_STREAM_IDLE_TIMEOUT_SECONDS` dan `CCTV_STREAM_MAX_RUNTIME_SECONDS`). Streamer berhenti sendiri walaupun `/shutdown` tidak pernah dipanggil, mis. saat API restart, sehingga tidak ada proses tertinggal yang memegang kamera dan port. Setiap panggilan `/health` dan frame stream dihitung sebagai aktivitas; `0` mematikan batasnya.

### Foto bukti

- **Lokasi:** `public/hasil_deteksi/<wb_station>/<tanggal>/<komoditas>/<gate_pass>/<gate>/<label>/deteksi_*.jpg`. Folder tanggal ditentukan setiap kali menyimpan karena streamer always-on berjalan melewati tengah malam.
- **Jarak simpan:** paling sering sekali per `CCTV_SAVE_FRAME_MIN_INTERVAL` detik (bawaan 5) per kamera, karena kotak deteksi yang berkedip mengubah jumlah setiap beberapa detik. Log deteksi tetap mencatat setiap perubahan.
- **Ukuran:** diperkecil ke `CCTV_SAVE_FRAME_MAX_WIDTH` (1280) dengan kualitas JPEG `CCTV_SAVE_FRAME_JPEG_QUALITY` (80). Frame penuh ±1,5 MB, dan streamer always-on bisa menulis beberapa GB per jam.
- **Pembersihan:** tiap 10 menit `deteksi_*.jpg` yang lebih tua dari `CCTV_SAVE_FRAME_RETENTION_HOURS` (12) dan folder kosong dihapus dari folder stasiun.
- **Salinan bukti:** foto yang dipakai sebuah timbangan disalin API ke `public/hasil_deteksi/evidence/<registrasi>/` dan tidak disentuh pembersihan di atas. Salinan dihapus `CCTV_EVIDENCE_RETENTION_DAYS` (90) hari setelah disalin; semua streamer membersihkan folder `evidence` yang sama, dan itu aman karena penghapusan menurut waktu file.

## Perimeter

Key `CAMERA_PERIMETERS` adalah `<wb_station>:<label>`, mis. `wb_wb1:side_a`. Titiknya dinormalisasi (0–1 dari lebar dan tinggi frame) agar tetap benar bila resolusi berubah, berurutan mengelilingi zona, minimal 3 titik. Key yang tidak ada memakai persegi tengah (`ROI_WIDTH_RATIO`, `ROI_HEIGHT_RATIO`).

## Alat bantu

- **`perimeter_tool.py`:** membuka satu kamera dan halaman di `http://127.0.0.1:8799` untuk menggeser titik zona di atas gambar langsung: `python perimeter_tool.py --camera <ip> --key wb_wb1:side_a`. Salin baris hasilnya ke `CAMERA_PERIMETERS`, lalu build ulang image. Hanya membaca kamera; login dari env yang sama dengan streamer.
- **`collect_frames.py`:** menyimpan gambar kamera jembatan timbang ke `dataset/images` untuk dilabeli kelas dirigen sebelum model dilatih ulang. Hanya gambar yang berbeda dari sebelumnya yang disimpan, dan alat ini tidak memakai YOLO atau GPU sehingga tidak mengganggu streamer yang berjalan. Login dari `--user`/`--password`, env, atau `.env` site API, tanpa nilai bawaan. Contoh: `python collect_frames.py --wb wb3 --interval 5 --duration 3600`.
