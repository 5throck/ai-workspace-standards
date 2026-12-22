FROM oven/bun:1.5.0
WORKDIR /app
COPY services/skill-graph/package.json services/skill-graph/bun.lock ./
RUN bun install --frozen-lockfile --production --ignore-scripts
COPY services/skill-graph/src ./src
USER 10000:10000
CMD ["bun", "src/server.ts"]
USER root
WORKDIR /opt/graph-deps
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production --ignore-scripts
USER 10000:10000
WORKDIR /app
