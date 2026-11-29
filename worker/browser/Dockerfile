# Website Closer Playwright browser worker (spec §10, §23, §43).
# Isolated Chromium renderer: JS execution + network interception happen only
# here — never in the API (§95 security boundary).
FROM node:22-slim
RUN useradd -r -u 10001 websitecloser \
 && apt-get update \
 && apt-get install -y --no-install-recommends chromium \
 && rm -rf /var/lib/apt/lists/*
ENV WEBSITE_CLOSER_BROWSER_PATH=/usr/bin/chromium \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund
COPY src ./src
RUN chown -R websitecloser /app
USER websitecloser
EXPOSE 8091
HEALTHCHECK --interval=15s --timeout=5s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:8091/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/index.js"]
