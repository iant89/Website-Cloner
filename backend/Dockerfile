# Website Closer API / crawler / asset / processor worker (spec §2, §67).
# Runs the reference Node backend: REST /api/v1, WebSocket /ws, crawl pipeline.
FROM node:22-slim
RUN useradd -r -u 10001 websitecloser \
 && mkdir -p /data \
 && chown -R websitecloser:websitecloser /data
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY src ./src
RUN chown -R websitecloser /app
USER websitecloser
ENV WEBSITE_CLOSER_DATA_PATH=/data
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.WEBSITE_CLOSER_PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/index.js"]
