# Owntube Phone in its own small container. Built from the repository's root
# folder, because it reads a few of the web app's modules (public/js).
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3020 HOST=0.0.0.0
COPY public/js ./public/js
COPY phone/server.mjs ./phone/server.mjs
COPY phone/public ./phone/public
USER node
EXPOSE 3020
CMD ["node", "phone/server.mjs"]
