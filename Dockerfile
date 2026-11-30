# Practice Numbers for the office server (TrueNAS SCALE / Docker).
# Published as ghcr.io/mullet156/tdc-practice-numbers (:<version> and :latest).
#
# It runs scripts/runner.js, which starts Practice Numbers with the settings in
# /config/.env and, once a day, installs newer regular releases from GitHub (checked,
# with automatic rollback). Set AUTO_UPDATE=off to stay on the version in the image.
#
#   docker run --rm -v /srv/numbers:/config ghcr.io/mullet156/tdc-practice-numbers node scripts/init.js /config
#   docker run -d --name numbers --network host --restart unless-stopped -v /srv/numbers:/config ghcr.io/mullet156/tdc-practice-numbers
#
# See docs/truenas.md. Same pattern as the gateway and the Daysheet.
FROM node:22-alpine
LABEL org.opencontainers.image.source="https://github.com/MULLET156/TDC-Practice-Numbers" \
      org.opencontainers.image.description="TDC Office module: Practice Numbers (read only, built-ins only, self-updating)"
WORKDIR /app
COPY package.json server.js ./
COPY lib ./lib
COPY public ./public
COPY vendor ./vendor
COPY scripts/runner.js scripts/init.js ./scripts/
ENV NODE_ENV=production AUTO_UPDATE=on UPDATE_HOUR=3 PORT=3104
USER node
EXPOSE 3104
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3104)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "scripts/runner.js", "/config"]
