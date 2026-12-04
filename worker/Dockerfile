# Standalone FFmpeg + Remotion Motion Graphics Worker Dockerfile
FROM node:22-bookworm-slim

# System libraries required by FFmpeg and Remotion Chrome Headless Shell
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    fontconfig \
    fonts-noto-core \
    ca-certificates \
    libnss3 \
    libgbm1 \
    libdrm2 \
    libatk1.0-0 \
    libatk-bridge2.0-0 \
    libcups2 \
    libasound2 \
    libxcomposite1 \
    libxdamage1 \
    libxrandr2 \
    libxkbcommon0 \
    libpango-1.0-0 \
    libcairo2 \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev || npm install --omit=dev

# Pre-download Remotion's Chrome Headless Shell into the container image
RUN npx remotion browser ensure

COPY assets ./assets
COPY shared ./shared
COPY remotion ./remotion
COPY server ./server
COPY tsconfig.json ./

ENV NODE_ENV=production
ENV WORKER_CONCURRENCY=1

# Runs the dedicated worker process polling the persistent job queue
CMD ["npx", "tsx", "server/worker/standalone.ts"]
