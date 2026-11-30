# One image: the built web app, the built game and the server. Migrations run on boot.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
COPY game/package.json game/
RUN npm ci
COPY web web
COPY game game
RUN npm run build

FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
COPY game/package.json game/
RUN npm ci --omit=dev --workspace=server && npm cache clean --force
COPY server server
COPY --from=build /app/web/dist web/dist
COPY --from=build /app/game/dist game/dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/src/index.js"]
