# Node 24: node:sqlite finns inbyggd utan experimentflagga, till skillnad från Node 22.
FROM node:24-alpine

# Tävlingstider tolkas i svensk tid; utan tzdata blir containern UTC.
RUN apk add --no-cache tzdata
ENV TZ=Europe/Stockholm

WORKDIR /app

# Beroendena först, så lagret kan återanvändas när bara koden ändras.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY index.js server.js ./
COPY lib/ ./lib/
COPY public/ ./public/
COPY tools/ ./tools/

# Spegeln ligger på en volym så den överlever omdeployment.
ENV DATA_DIR=/data
ENV PORT=3457
EXPOSE 3457

# Enkel livskontroll mot API:ets health-endpoint.
HEALTHCHECK --interval=60s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:3457/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "index.js"]
