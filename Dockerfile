# One container: builds the web app, then a single Node process serves the app and the API.
FROM node:24-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 LUMINA_DATA_DIR=/data
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY server ./server
COPY src/engine ./src/engine
COPY tools ./tools
VOLUME /data
EXPOSE 8787
CMD ["node", "server/index.mjs"]
