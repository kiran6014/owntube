# Owntube in a small container, for a Raspberry Pi, a NAS or a mini PC.
# Works on x86-64 and ARM (Raspberry Pi 4/5, most NAS boxes).
# Usually started with docker-compose.yml; see README, "Self-hosting".
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production \
    DATA_DIR=/data \
    PORT=3000 \
    OWNTUBE_DOCKER=1

# npm ci installs exactly what package-lock.json lists and never changes it.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY server.js ./
COPY lib ./lib
COPY public ./public
# For Settings › Download the extension.
COPY extension ./extension

# Library, uploads, thumbnails and subtitles live in /data (a volume), so
# rebuilding or updating the container never touches them.
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000

# --lan listens on the network inside the container. docker-compose.yml
# requires ACCESS_PIN, so other devices must enter your PIN.
CMD ["node", "server.js", "--lan"]
