# Website Closer test website suite (spec §79).
# Serves the fixture site used by scripts/smoke-test.sh and demo crawls,
# including a real HTTP redirect (/old → /about) per §79.
FROM nginx:alpine
COPY . /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=5s --retries=5 \
  CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
