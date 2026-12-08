FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY scripts ./scripts
COPY src ./src
RUN npm run build
ENTRYPOINT ["node", "dist/mcp-app-dashboard/server/index.mjs"]
