# Orion Media Server. Build from the top folder:  docker build -f Orion_Server/Docker/build_files/Dockerfile -t orion .
FROM node:20-bookworm-slim AS web
WORKDIR /build
COPY Source_Code/package.json Source_Code/package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY Source_Code/public ./public
COPY Source_Code/src ./src
RUN GENERATE_SOURCEMAP=false BROWSER=none npm run react-build

FROM node:20-bookworm-slim AS modules
WORKDIR /build
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY Source_Code/package.json Source_Code/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm rebuild better-sqlite3

FROM node:20-bookworm-slim
# ffmpeg converts video, the font writes channel text, ping looks at the way out for Outside Access, tini passes stop signals on
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates ffmpeg fonts-dejavu-core iputils-ping procps tini tzdata \
 && if [ "$(dpkg --print-architecture)" = amd64 ]; then apt-get install -y --no-install-recommends intel-media-va-driver mesa-va-drivers; fi \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/orion/Source_Code
COPY --from=modules /build/node_modules ./node_modules
COPY --from=web /build/build ./build
COPY Source_Code/package.json ./
COPY Source_Code/server ./server
COPY Orion_Server/Docker/build_files/entrypoint.sh /usr/local/bin/orion-entrypoint
RUN chmod 755 /usr/local/bin/orion-entrypoint
ENV NODE_ENV=production ORION_DATA_DIR=/var/lib/orion ORION_MEMORY_MB=4096 PUID=1000 PGID=1000
VOLUME /var/lib/orion
EXPOSE 3001 3010
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s CMD node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["tini", "-g", "--", "orion-entrypoint"]
