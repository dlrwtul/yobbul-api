FROM node:20-alpine

WORKDIR /app

# Install dependencies needed for some native modules and Prisma
RUN apk add --no-cache python3 make g++ openssl libc6-compat curl

COPY package*.json ./
COPY prisma ./prisma/

RUN npm install

COPY . .

RUN npx prisma generate

# Microservices ports
EXPOSE 3001 3002 3003 3004 3005 3006 3008

# Default command (will be overridden)
CMD ["npm", "run", "start"]
