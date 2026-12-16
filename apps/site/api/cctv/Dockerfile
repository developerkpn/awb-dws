FROM python:3.10-slim

ENV TZ=Asia/Jakarta

# OpenCV needs these system libraries on Linux.
RUN apt-get update && apt-get install -y libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .

# CPU-only PyTorch first, so pip does not pull the GPU wheels.
RUN pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
RUN pip install --no-cache-dir -r requirements.txt

# The stock model is downloaded at build time; it is not kept in git.
RUN python -c "from ultralytics import YOLO; YOLO('yolo11s.pt')"

COPY cctvtes.py .

ENTRYPOINT ["python", "cctvtes.py"]
