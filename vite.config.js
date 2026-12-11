import fs from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';

// Dentro de Docker la API y el broker se llaman por su nombre de servicio;
// fuera de Docker, por localhost.
const inDocker = fs.existsSync('/.dockerenv');
const API_TARGET = process.env.PROXY_API || (inDocker ? 'http://api:4000' : 'http://localhost:4000');
const MQTT_TARGET = process.env.PROXY_MQTT || (inDocker ? 'ws://mosquitto:9001' : 'ws://localhost:9001');

// Con HTTPS=1 el servidor usa https con un certificado de prueba: lo necesitan los
// celulares para abrir la cámara en vivo del lector QR (puerto 5174 en Docker).
const useHttps = process.env.HTTPS === '1';

// Dos páginas: la plataforma web (index.html) y el gemelo digital 3D (gemelo.html).
// El servidor de Vite reenvía /api a la API y /mqtt al broker, así el navegador
// usa un solo origen (puerto 5173) para todo.
export default defineConfig({
  base: './',
  plugins: useHttps ? [react(), basicSsl()] : [react()],
  server: {
    host: true,
    allowedHosts: true,
    // En Docker sobre Windows los cambios de archivos no siempre llegan al contenedor.
    watch: inDocker ? { usePolling: true, interval: 500 } : undefined,
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: true },
      '/mqtt': { target: MQTT_TARGET, ws: true, changeOrigin: true },
    },
  },
  preview: {
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: true },
      '/mqtt': { target: MQTT_TARGET, ws: true, changeOrigin: true },
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        gemelo: resolve(__dirname, 'gemelo.html'),
      },
    },
  },
});
