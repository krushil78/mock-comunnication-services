FROM node:20-alpine

WORKDIR /app

# Install dependencies first (layer cache optimization)
COPY package.json ./
RUN npm install --production

# Copy source
COPY *.js ./

EXPOSE 3000

CMD ["node", "index.js"]
