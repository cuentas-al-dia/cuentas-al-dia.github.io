# Imagen de desarrollo de la app. Ver 03-herramientas.md §3 en el repositorio de documentos.
# La construye solo el envoltorio (subcomando construir). El contexto es la raíz de la app,
# filtrada por entorno/Dockerfile.dockerignore.

# Node 24.23.0 sobre Debian 13, fijado por el digest del índice (Docker Hub, etiqueta del 2026-12-01).
FROM node:24.23.0-trixie-slim@sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143

# El .npmrc de la app como configuración global, antes de cualquier npm: rige también fuera de /app.
COPY .npmrc /usr/local/etc/npmrc
RUN test "$(npm config get ignore-scripts)" = true \
 && test "$(npm config get min-release-age)" = 3 \
 && test "$(npm config get allow-git)" = none \
 && test "$(npm config get allow-remote)" = none \
 && test "$(npm config get allow-file)" = none

# Puntos de montaje con dueño node, para que los volúmenes nuevos hereden ese dueño.
RUN mkdir -p /app/node_modules /app/dist /app/test-results /home/node/.npm \
 && chown -R node:node /app /home/node/.npm

# Chromium de Playwright, con playwright-core en la versión y la integridad exactas del archivo
# de bloqueo (npm ci las verifica). Si el bloqueo todavía no lo trae, la imagen queda sin navegador.
# Cada construcción deja en /ms-playwright/huellas.txt la versión y el SHA-256 de los ejecutables.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /opt/playwright
COPY package-lock.json bloqueo.json
COPY entorno/playwright.mjs playwright.mjs
RUN node playwright.mjs \
 && if [ -f package-lock.json ]; then \
      npm ci --no-audit --no-fund \
      && node node_modules/playwright-core/cli.js install --with-deps chromium \
      && { printf 'playwright-core %s\n' "$(node -p "require('playwright-core/package.json').version")"; \
           find /ms-playwright -type f \( -name chrome -o -name chrome-headless-shell -o -name headless_shell \) -exec sha256sum {} + | sort -k2; } \
         > /ms-playwright/huellas.txt \
      && cat /ms-playwright/huellas.txt; \
    fi

WORKDIR /app
USER node
