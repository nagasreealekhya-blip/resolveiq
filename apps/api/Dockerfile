# Use official Node LTS
FROM node:18-alpine AS builder

# Set working directory
WORKDIR /app

# Install dependencies (including dev dependencies for building)
COPY package*.json ./
RUN npm ci

# Copy source code
COPY . .

# Build the NestJS app
RUN npm run build

# ---------- Production image ----------
FROM node:18-alpine

WORKDIR /app

# Install only production dependencies
COPY package*.json ./
RUN npm ci --only=production

# Copy built output from builder stage
COPY --from=builder /app/dist ./dist

# Expose the port the NestJS app runs on (default 3000)
EXPOSE 3000

# Run the compiled app
CMD ["node", "dist/main.js"]