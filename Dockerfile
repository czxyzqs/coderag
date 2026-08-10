FROM node:22-bookworm-slim AS build

WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
RUN npm prune --omit=dev

FROM node:22-bookworm-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8790
ENV CODERAG_DATA_DIR=/data/coderag/data
ENV CODERAG_REPOS_DIR=/data/coderag/repos
ENV GRAPHIFY_PYTHON=/opt/graphify/bin/python

RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates python3 python3-venv \
  && rm -rf /var/lib/apt/lists/*

RUN python3 -m venv /opt/graphify \
  && /opt/graphify/bin/pip install --no-cache-dir graphifyy==0.9.37

RUN npm install --global gitnexus@1.6.9 @colbymchenry/codegraph@1.5.0 supergateway@3.4.3

COPY package*.json ./
COPY --from=build /app/node_modules ./node_modules

COPY --from=build /app/dist ./dist
COPY --from=build /app/server/graphify_index.py ./server/graphify_index.py
COPY --from=build /app/server/graphify_merge.py ./server/graphify_merge.py

VOLUME ["/data/coderag"]
EXPOSE 8790

CMD ["node", "dist/server/index.js"]
