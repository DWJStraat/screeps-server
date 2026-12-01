FROM node:22-alpine

WORKDIR /app

# Install production dependencies first for layer caching
COPY package*.json ./
RUN npm ci --omit=dev || npm install --omit=dev

# Copy application code and static frontend (never COPY .env into the image)
COPY server.js ./server.js
COPY backend ./backend
COPY public ./public

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000

EXPOSE 3000

CMD ["node", "server.js"]
