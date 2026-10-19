FROM node:26-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

EXPOSE 8787
CMD ["npx", "--no-install", "wrangler", "dev", "--config", "wrangler.toml", "--ip", "0.0.0.0", "--port", "8787"]
