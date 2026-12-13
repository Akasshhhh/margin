# One image for both processes: the API needs a long-lived process and an
# outbound call that can take seconds, which a serverless host cannot give.
FROM node:22-slim

WORKDIR /app

COPY package.json ./
COPY shared ./shared
COPY server/package.json server/package-lock.json ./server/
COPY web/package.json web/package-lock.json ./web/

RUN cd server && npm ci --no-audit --no-fund && cd ../web && npm ci --no-audit --no-fund

COPY server ./server
COPY web ./web
COPY scripts ./scripts

RUN cd web && npm run build

# Set after install/build: dev deps are needed at runtime (tsx) and at build
# (tailwind/next tooling), and NODE_ENV=production would omit them.
ENV NODE_ENV=production
ENV PORT=3001
EXPOSE 3001

CMD ["node", "scripts/serve.mjs"]
