FROM node:22-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 EVIDENCE_DIR=/app/data/evidence
ARG INTENTSYNC_REVISION=unknown
LABEL org.opencontainers.image.revision=$INTENTSYNC_REVISION
WORKDIR /app
RUN groupadd --gid 10001 studio && useradd --uid 10001 --gid 10001 --no-create-home studio && mkdir -p /app/data && chown 10001:10001 /app/data
COPY --chown=10001:10001 package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY --chown=10001:10001 scripts/ ./scripts/
COPY --chown=10001:10001 src/ ./src/
COPY --chown=10001:10001 public/ ./public/
COPY --chown=10001:10001 contracts/release/ ./contracts/release/
COPY --chown=10001:10001 contracts/private-release/ ./contracts/private-release/
RUN node scripts/t3-register-bundled.mjs && printf '%s\n' "$INTENTSYNC_REVISION" > /app/.build-revision && node scripts/t3-private-review.mjs --verify
USER 10001:10001
EXPOSE 3000
CMD ["node","src/server.mjs"]
