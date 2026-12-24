# Dockerfile for the CTAI portal (Next.js + better-sqlite3).

############### build stage ###############
FROM node:24-alpine AS builder

# better-sqlite3 is a native module. It normally downloads a ready-made
# binary; these tools let it compile on machines that have none.
RUN apk add --no-cache python3 make g++

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# The build opens a database and creates a sign-in key. Point it at a
# throw-away folder so neither ends up inside the image.
RUN CTAI_DATA_DIR=/tmp/build-data npm run build \
 && npm prune --omit=dev \
 && rm -rf .next/cache

############### runtime stage ###############
FROM node:24-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000

COPY --from=builder --chown=node:node /app ./

# Database and school logos. docker-compose.yml points CTAI_DATA_DIR at a
# folder mounted from the host instead, so they survive rebuilds.
VOLUME ["/app/data"]

EXPOSE 3000
# Starts as root to sort out the data folder's owner, then drops root.
CMD ["node", "docker-entrypoint.js"]
