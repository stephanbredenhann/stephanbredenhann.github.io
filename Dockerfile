FROM node:26-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:26-alpine
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY server ./server
COPY public ./public
# Created here so the named volume starts out owned by the app's user.
RUN mkdir -p /data && chown node:node /data
USER node
ENV NODE_ENV=production DATA_DIR=/data HOST=0.0.0.0 PORT=8080
EXPOSE 8080
# Straight to node, not through npm, so SIGTERM reaches the server and the database closes cleanly.
CMD ["node", "server/index.mjs"]
