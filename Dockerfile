# ---------- ขั้นตอนที่ 1: สร้างไฟล์หน้าเว็บ ----------
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --no-audit --no-fund || npm install --no-audit --no-fund
COPY . .
RUN npm run build

# ---------- ขั้นตอนที่ 2: ตัวรันจริง ----------
FROM node:24-bookworm-slim AS run
ENV NODE_ENV=production \
    PORT=3001 \
    DATA_DIR=/app/data \
    UPLOADS_DIR=/app/data/uploads

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --from=build /app/dist ./dist
COPY server ./server

RUN mkdir -p /app/data/uploads && chown -R node:node /app
USER node

VOLUME ["/app/data"]
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/index.mjs"]
