// Pruebas en Chromium sobre lo compilado, con la política activa (06-plan-etapa-d.md, paso 8).
// Corren en el contenedor sin red (subcomando navegador) y en la CI: el servidor propio,
// scripts/servir.mjs, sirve dist en 127.0.0.1 en la misma máquina.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.mjs',
  // Subcarpeta del volumen: Playwright borra su carpeta de salida, y /app/test-results es un punto de montaje.
  outputDir: '../../test-results/playwright',
  reporter: 'list',
  workers: 1,
  fullyParallel: false,
  forbidOnly: true,
  // Falla si las pruebas dejan dist distinta de lo compilado (revisión ED-4).
  globalSetup: './dist-intacta.mjs',
  retries: 0,
  timeout: 30_000,
  use: {
    baseURL: 'http://127.0.0.1:8080',
    browserName: 'chromium',
    serviceWorkers: 'allow',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: {
    command: 'node scripts/servir.mjs',
    cwd: '../..',
    url: 'http://127.0.0.1:8080/',
    reuseExistingServer: false,
    timeout: 10_000,
  },
});
