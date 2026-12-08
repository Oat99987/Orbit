# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json* ./
COPY packages/shared/package.json packages/shared/package.json
COPY bot/package.json bot/package.json
COPY dashboard/package.json dashboard/package.json
RUN npm install

FROM deps AS build
COPY . .
RUN npm run build -w dashboard

FROM node:22-bookworm-slim AS bot
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/package.json ./package.json
COPY --from=deps /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=deps /app/bot/package.json ./bot/package.json
COPY packages/shared ./packages/shared
COPY bot ./bot
WORKDIR /app/bot
CMD ["node", "src/index.js"]

FROM node:22-bookworm-slim AS dashboard
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dashboard/.next ./dashboard/.next
COPY --from=build /app/dashboard/public ./dashboard/public
COPY dashboard/package.json ./dashboard/package.json
COPY dashboard/next.config.mjs ./dashboard/next.config.mjs
COPY packages/shared/package.json ./packages/shared/package.json
COPY packages/shared ./packages/shared
COPY dashboard ./dashboard
WORKDIR /app/dashboard
EXPOSE 3000
CMD ["npm", "run", "start"]
