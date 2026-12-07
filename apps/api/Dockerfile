# Build context: repository root
# docker build -f apps/api/Dockerfile .
FROM node:24-alpine AS build

RUN corepack enable

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc nx.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY libs/contracts/package.json libs/contracts/
COPY libs/domain/package.json libs/domain/
COPY libs/core-db/package.json libs/core-db/

RUN corepack pnpm install --frozen-lockfile

COPY libs libs
COPY apps/api apps/api

RUN corepack pnpm --filter @faa/api build

FROM node:24-alpine

WORKDIR /app

COPY --from=build /app ./

EXPOSE 3000

CMD ["node", "apps/api/dist/main.js"]
