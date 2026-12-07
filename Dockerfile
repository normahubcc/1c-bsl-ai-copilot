# 1C Copilot MCP Server — 18 offline deterministic stdio tools for 1C:Enterprise / BSL.

FROM node:22.12-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
RUN npm ci --ignore-scripts
COPY src/ ./src/
COPY bin/ ./bin/
RUN npx esbuild ./src/mcp/server.ts --bundle --outfile=dist/mcp-server.js --format=cjs --platform=node --charset=utf8

FROM node:22.12-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production

COPY --chown=node:node --from=builder /app/dist/mcp-server.js ./dist/mcp-server.js
COPY --chown=node:node --from=builder /app/bin/mcp-server-1c.js ./bin/mcp-server-1c.js

LABEL io.modelcontextprotocol.server.name="io.github.normahubcc/1c-copilot"

USER node

ENTRYPOINT ["node", "/app/bin/mcp-server-1c.js"]
