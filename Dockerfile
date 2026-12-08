# ---- build the web app ----
FROM node:22-bookworm-slim AS web
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY shared/ /app/shared/
COPY web/ ./
RUN npx vite build --outDir /app/public

# ---- server dependencies (native modules: better-sqlite3, argon2) ----
FROM node:22-bookworm-slim AS deps
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev

# ---- runtime ----
FROM node:22-bookworm-slim
# ffmpeg: AI voice to Opus · poppler-utils: PDF pages to images · tesseract: OCR for scanned PDFs
RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg poppler-utils tesseract-ocr tesseract-ocr-eng tesseract-ocr-dan tesseract-ocr-deu tesseract-ocr-nld \
      tesseract-ocr-swe tesseract-ocr-nor tesseract-ocr-fra tesseract-ocr-spa tesseract-ocr-por tesseract-ocr-ita tesseract-ocr-pol \
      ca-certificates tini \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app/server
COPY --from=deps /app/server/node_modules ./node_modules
COPY server/ ./
COPY shared/ /app/shared/
COPY --from=web /app/public ./public
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN mkdir -p /data && chown node:node /data
ENV NODE_ENV=production DATA_DIR=/data PORT=8080
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--", "docker-entrypoint.sh"]
CMD ["node", "src/index.js"]
