# Runs the MCP server over stdio. Listing the tools works without a key.
FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY bin ./bin
COPY src ./src
USER node
ENTRYPOINT ["node", "bin/sosial.js", "mcp"]
