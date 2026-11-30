FROM python:3.13-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    ROADVISION_MODEL_DIR=/models \
    ROADVISION_CONFIG_PATH=/app/configs/deployment.json \
    ROADVISION_DEVICE=cpu \
    OMP_NUM_THREADS=2 \
    MKL_NUM_THREADS=2 \
    PORT=8000

WORKDIR /app

COPY --chmod=0644 requirements-inference.txt requirements-backend.txt ./
RUN --mount=type=secret,id=package_ca_bundle \
    if [ -f /run/secrets/package_ca_bundle ]; then export PIP_CERT=/run/secrets/package_ca_bundle; fi \
    && python -m pip install --no-cache-dir \
        --index-url https://download.pytorch.org/whl/cpu \
        torch==2.14.1+cpu torchvision==0.29.1+cpu \
    && python -m pip install --no-cache-dir \
        --index-url https://pypi.org/simple -r requirements-backend.txt \
    && python -m pip check

RUN python - <<'PY'
import torch
import torchvision
from torchvision.ops import nms, roi_align

assert torch.__version__ == "2.14.1+cpu"
assert torchvision.__version__ == "0.29.1+cpu"
assert torch.version.cuda is None
assert torch.get_num_threads() == 2
boxes = torch.tensor([[0., 0., 3., 3.], [0., 0., 3., 3.]])
assert nms(boxes, torch.tensor([0.9, 0.5]), 0.5).tolist() == [0]
pooled = roi_align(torch.ones(1, 1, 4, 4), [boxes[:1]], (2, 2))
assert pooled.shape == (1, 1, 2, 2)
print(f"CPU detection operators passed with torch {torch.__version__} and torchvision {torchvision.__version__}")
PY

COPY --chmod=0644 backend/__init__.py backend/main.py backend/admission.py ./backend/
COPY --chmod=0644 src/inference.py ./src/
COPY --chmod=0644 configs/deployment.json ./configs/

RUN groupadd --gid 10001 roadvision \
    && useradd --uid 10001 --gid 10001 --create-home roadvision \
    && mkdir -p /models \
    && chmod 0755 /app/backend /app/src /app/configs /models

USER 10001:10001
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:' + os.environ['PORT'] + '/ready', timeout=4).close()"

CMD ["sh", "-c", "exec python -m uvicorn backend.main:app --host 0.0.0.0 --port \"$PORT\" --workers 1 --no-proxy-headers --timeout-keep-alive 5"]
