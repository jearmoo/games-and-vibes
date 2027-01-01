import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const serverPort = process.env.INTERFERENCE_SERVER_PORT || '4100';

export default defineConfig({
  // '/interference/' in the Cloudflare build (games/interference/worker), which serves the game from a path of arpitr.com.
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react()],
  server: {
    port: parseInt(process.env.VITE_PORT || '5179', 10),
    proxy: {
      '/socket.io': {
        target: `http://localhost:${serverPort}`,
        ws: true,
      },
      '/api': {
        target: `http://localhost:${serverPort}`,
      },
    },
  },
});
