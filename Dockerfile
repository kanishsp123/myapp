FROM node:22-slim

# Native build tools for better-sqlite3
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000
ENV DATABASE_PATH=/app/data/messops.db

RUN mkdir -p /app/data/uploads

EXPOSE 3000

CMD ["npx", "tsx", "server.ts"]
