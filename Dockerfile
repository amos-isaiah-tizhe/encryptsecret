FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production TRUST_PROXY=1
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server ./server
COPY web ./web
USER node
EXPOSE 8888
HEALTHCHECK CMD wget -qO- http://localhost:8888/api/health || exit 1
CMD ["node", "server/standalone.mjs"]
