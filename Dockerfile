FROM node:20-alpine

WORKDIR /app

# Copy package files first for better layer caching
COPY package*.json ./

# Install ALL dependencies (including devDependencies for nodemon)
RUN npm install

# Copy the rest of the source
COPY . .

# Expose port (will be overridden by .env / compose)
EXPOSE 3000

# Start with nodemon for hot-reload in development
CMD ["node_modules/.bin/nodemon", "--inspect=0.0.0.0:9229", "index.js"]
