# Website Closer — all-in-one image (spec §2, §67, §87).
#
# Builds the React frontend, then runs the API server which serves the SPA
# from the same origin (REST + WebSocket + preview + static hosting).
#
#   docker build -t website-closer .
#   docker run -p 8080:8080 -e WEBSITE_CLOSER_ADMIN_PASSWORD=change-me website-closer
#
# For the full multi-service production stack (postgres/redis/workers/browser)
# use docker-compose.yml instead.

# ---- stage 1: frontend build (React + TypeScript + Vite) ----
FROM node:22-slim AS frontend-build
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---- stage 2: runtime (API + SPA) ----
FROM node:22-slim
RUN useradd -r -u 10001 websitecloser \
 && mkdir -p /app/backend /app/public /data \
 && chown -R websitecloser:websitecloser /app /data

WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund \
 && chown -R websitecloser /app/backend
COPY backend/src ./src

# Built frontend → served by the API's static handler
COPY --from=frontend-build /src/frontend/dist /app/public

ENV WEBSITE_CLOSER_STATIC_DIR=/app/public \
    WEBSITE_CLOSER_DATA_PATH=/data \
    NODE_ENV=production
VOLUME ["/data"]
EXPOSE 8080
USER websitecloser
HEALTHCHECK --interval=15s --timeout=5s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||process.env.WEBSITE_CLOSER_PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/index.js"]
