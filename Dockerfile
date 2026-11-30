# syntax=docker/dockerfile:1
# Hazri — static, dependency-free site ledger served by unprivileged nginx.
# Small image, gzip on, security headers on, non-root, healthcheck built in.
FROM nginxinc/nginx-unprivileged:1.27-alpine

LABEL org.opencontainers.image.title="Hazri" \
      org.opencontainers.image.description="Voice-first attendance and safety ledger for Indian construction sites" \
      org.opencontainers.image.licenses="MIT"

USER root
RUN rm -rf /usr/share/nginx/html/* /etc/nginx/conf.d/default.conf

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/40-hazri-banner.sh /docker-entrypoint.d/40-hazri-banner.sh
RUN chmod 0755 /docker-entrypoint.d/40-hazri-banner.sh

COPY index.html styles.css premium.css boot.js parser.js app.js enhance.js sw.js manifest.webmanifest /usr/share/nginx/html/
COPY assets /usr/share/nginx/html/assets
RUN chmod -R a+rX /usr/share/nginx/html

USER 101
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
