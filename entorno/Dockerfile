# Imagen de desarrollo de la app. Ver 03-herramientas.md §3 en el repositorio de documentos.
# La construye solo el envoltorio (subcomando construir). El contexto es la raíz de la app,
# filtrada por entorno/Dockerfile.dockerignore.
# Dos etapas (revisión EC-6): el código de Playwright corre como node en una etapa desechable, y a la
# imagen final solo pasan Chromium y la lista de paquetes del sistema que pide. Como root solo corre
# apt-get, con esa lista validada. Las huellas de todo /ms-playwright y la lista quedan en
# /opt/navegador/huellas.txt, que el envoltorio compara con entorno/chromium.txt.

# Node 24.23.0 sobre Debian 13, fijado por el digest del índice (Docker Hub, etiqueta del 2026-12-01).
FROM node:24.23.0-trixie-slim@sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143 AS base

# El .npmrc de la app como configuración global, antes de cualquier npm: rige también fuera de /app.
COPY .npmrc /usr/local/etc/npmrc
RUN test "$(npm config get ignore-scripts)" = true \
 && test "$(npm config get min-release-age)" = 3 \
 && test "$(npm config get allow-git)" = none \
 && test "$(npm config get allow-remote)" = none \
 && test "$(npm config get allow-file)" = none

# Etapa desechable: nada de lo que escribe pasa a la imagen final, salvo /ms-playwright y dos listas.
FROM base AS navegador
# Como root, antes de cualquier código de Playwright: las carpetas para node y los índices de apt,
# que install-deps --dry-run necesita para simular la instalación (apt-get install -s).
RUN mkdir /opt/playwright /ms-playwright && chown node:node /opt/playwright /ms-playwright \
 && apt-get update
USER node
WORKDIR /opt/playwright
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY package-lock.json bloqueo.json
COPY entorno/playwright.mjs entorno/sonda.mjs scripts/revisar-bloqueo.mjs ./
# EC-9: el demonio de Docker sin TLS no responde desde la construcción, y qué servicios del PC sí.
RUN node sonda.mjs 2375 -- 135 445 5040
# playwright-core en la versión e integridad exactas del bloqueo de la app, revisado antes de npm ci.
RUN node playwright.mjs \
 && node revisar-bloqueo.mjs package-lock.json \
 && npm ci --no-audit --no-fund \
 && node -p "require('playwright-core/package.json').version" > version.txt \
 && cat version.txt
RUN node node_modules/playwright-core/cli.js install chromium
# Los paquetes del sistema que faltan, según la simulación de apt que hace Playwright. Con faltantes,
# --dry-run sale con 1 e imprime "Missing system dependencies (N):" y un paquete por línea.
RUN node node_modules/playwright-core/cli.js install-deps --dry-run chromium > faltantes.txt; \
    estado=$?; cat faltantes.txt; \
    if [ "$estado" -ne 0 ] && ! grep -q '^Missing system dependencies ([0-9]*):$' faltantes.txt; then exit "$estado"; fi
RUN sed -n 's/^  \([^ ][^ ]*\)$/\1/p' faltantes.txt | LC_ALL=C sort -u > paquetes.txt \
 && anunciados=$(sed -n 's/^Missing system dependencies (\([0-9]*\)):$/\1/p' faltantes.txt) \
 && test "$(wc -l < paquetes.txt)" -eq "$anunciados"

# Imagen final.
FROM base
COPY --from=navegador /opt/playwright/version.txt /opt/playwright/paquetes.txt /opt/navegador/
# Como root, solo apt-get con nombres de paquetes Debian: cualquier otra línea hace fallar la construcción.
RUN test -s /opt/navegador/paquetes.txt \
 && if grep -qvxE '[a-z0-9][a-z0-9.+-]*' /opt/navegador/paquetes.txt; then echo 'Lista de paquetes no válida' >&2; exit 1; fi \
 && apt-get update \
 && apt-get install -y --no-install-recommends $(cat /opt/navegador/paquetes.txt) \
 && rm -rf /var/lib/apt/lists/*
# COPY deja los archivos a nombre de root: el usuario node no los puede cambiar.
COPY --from=navegador /ms-playwright /ms-playwright
RUN { printf 'playwright-core %s\n' "$(cat /opt/navegador/version.txt)"; \
      sed 's/^/paquete /' /opt/navegador/paquetes.txt; \
      cd /ms-playwright && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum; } > /opt/navegador/huellas.txt

# Puntos de montaje con dueño node, para que los volúmenes nuevos hereden ese dueño.
RUN mkdir -p /app/node_modules /app/dist /app/test-results /home/node/.npm \
 && chown -R node:node /app /home/node/.npm

ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
USER node
