FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 TESSDATA_PREFIX=/usr/share/tesseract-ocr/5/tessdata SYNTRIX_FONT_PATH=/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf SYNTRIX_FONT_BOLD_PATH=/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf SYNTRIX_OLLAMA_URL=http://ollama:11434 SYNTRIX_OLLAMA_MODEL=qwen2.5:3b
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng tesseract-ocr-hin tesseract-ocr-tam tesseract-ocr-kan tesseract-ocr-mal tesseract-ocr-tel tesseract-ocr-guj tesseract-ocr-ben tesseract-ocr-pan tesseract-ocr-ori tesseract-ocr-ara tesseract-ocr-deu tesseract-ocr-fra tesseract-ocr-spa tesseract-ocr-por tesseract-ocr-rus tesseract-ocr-ita tesseract-ocr-vie tesseract-ocr-tha tesseract-ocr-ind tesseract-ocr-jpn tesseract-ocr-kor tesseract-ocr-chi-sim tesseract-ocr-chi-tra fonts-noto-core fonts-noto-extra fonts-noto-cjk && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/syntrix
COPY backend/requirements.txt backend/requirements-language.txt backend/requirements-ocr.txt ./backend/
RUN pip install -r backend/requirements.txt && pip install -r backend/requirements-language.txt && pip install -r backend/requirements-ocr.txt
COPY backend ./backend
COPY frontend ./frontend
COPY scripts ./scripts
RUN mkdir -p /opt/syntrix/data /opt/syntrix/data/reports && useradd --create-home --uid 10001 syntrix && chown -R syntrix:syntrix /opt/syntrix
ENV PYTHONPATH=/opt/syntrix/backend
USER syntrix
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=45s --retries=3 CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=3)" || exit 1
CMD ["sh","-c","python scripts/install_argos_models.py && exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1"]
