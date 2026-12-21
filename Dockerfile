FROM node:22-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 EVIDENCE_DIR=/app/data/evidence
ARG INTENTSYNC_REVISION=unknown
LABEL org.opencontainers.image.revision=$INTENTSYNC_REVISION
WORKDIR /app
RUN groupadd --gid 10001 studio && useradd --uid 10001 --gid 10001 --no-create-home studio && mkdir -p /app/data && chown 10001:10001 /app/data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY scripts/ ./scripts/
COPY src/ ./src/
COPY public/ ./public/
COPY contracts/release/ ./contracts/release/
COPY contracts/private-release/ ./contracts/private-release/
RUN node scripts/t3-register-bundled.mjs && printf '%s\n' "$INTENTSYNC_REVISION" > /app/.build-revision && node scripts/t3-private-review.mjs --verify
RUN chmod -R a+rX,go-w scripts src public contracts package.json .build-revision
USER 10001:10001
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","src/server.mjs"]
