FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production

# Aplikasi ini tanpa dependency npm; salin source saja.
COPY package.json ./
COPY server.js store.js pdf.js ./
COPY public ./public
COPY supabase-schema.sql ./
COPY scripts ./scripts

EXPOSE 3000
CMD ["node", "server.js"]
