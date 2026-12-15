FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git tini \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --chown=node:node . .
RUN node scripts/build.mjs && chown -R node:node /app

# Pre-provision the pinned backend source, uv, Python 3.13 and dependencies at
# build time so container startup needs no network access.
ARG CHATGPT2API_DOWNLOAD_PROXY=
ARG UV_DEFAULT_INDEX=
RUN set -eu; \
    if [ -n "${UV_DEFAULT_INDEX:-}" ]; then export UV_DEFAULT_INDEX; fi; \
    if [ -n "${CHATGPT2API_DOWNLOAD_PROXY:-}" ]; then export CHATGPT2API_DOWNLOAD_PROXY; fi; \
    node scripts/manage-backend.mjs repair --data-dir /data \
 && mkdir -p /opt \
 && mv /data /opt/seed \
 && mkdir -p /data \
 && chown -R node:node /opt/seed /data

COPY --chown=node:node docker/entrypoint.sh /entrypoint.sh
RUN chmod 755 /entrypoint.sh

USER node
ENV CHATGPT2API_HOME=/data \
    CHATGPT2API_WEB_HOST=0.0.0.0 \
    CHATGPT2API_API_HOST=0.0.0.0
EXPOSE 38650 38651
VOLUME ["/data"]
ENTRYPOINT ["/usr/bin/tini", "--", "/entrypoint.sh"]
