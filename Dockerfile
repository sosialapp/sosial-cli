# The sosial command. Without arguments it runs the MCP server over stdio.
# Listing the tools works without a key.
FROM node:22-alpine
LABEL org.opencontainers.image.title="Sosial CLI and MCP server" \
      org.opencontainers.image.description="Post and schedule to ten social networks from your terminal or AI app." \
      org.opencontainers.image.url="https://api.sosial.app" \
      org.opencontainers.image.documentation="https://api.sosial.app/docs#cli" \
      org.opencontainers.image.source="https://github.com/sosialapp/sosial-cli" \
      org.opencontainers.image.vendor="Sosial" \
      org.opencontainers.image.licenses="AGPL-3.0-only" \
      io.modelcontextprotocol.server.name="io.github.sosialapp/sosial-cli"
WORKDIR /app
COPY package.json LICENSE ./
COPY bin ./bin
COPY src ./src
USER node
ENTRYPOINT ["node", "/app/bin/sosial.js"]
CMD ["mcp"]
