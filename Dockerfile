# Plain modules, nothing to build. Two processes from one image (compose.yml): src/server.mjs answers, src/builder.mjs builds the indexes.
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080 DATA_FILE=/data/search.db
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && rm -rf /root/.npm && mkdir /data && chown node:node /data
COPY src ./src
COPY store ./store
USER node
VOLUME /data
EXPOSE 8080
CMD ["node", "src/server.mjs"]
