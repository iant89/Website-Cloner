# Website Closer React frontend (spec §2, §60, §67).
# Multi-stage: Vite build → nginx serving the SPA + proxying API/WebSocket.
FROM node:22-slim AS build
WORKDIR /src
COPY package.json package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run build

FROM nginx:alpine
COPY --from=build /src/dist /usr/share/nginx/html
# Proxies /api, /ws, /preview, /sites to the website-closer-api service (§67)
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=5s --retries=5 \
  CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
