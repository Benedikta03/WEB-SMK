FROM node:22-alpine
WORKDIR /app
COPY . .
ENV PORT=8098
EXPOSE 8098
USER node
CMD ["node", "server.js"]
