import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Vite dev server runs on http://localhost:5173 by default, which is the
// origin whitelisted in the FastAPI CORS configuration (api/main.py).
// The API base URL itself is read from VITE_API_BASE_URL (see .env.example).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
  },
  build: {
    sourcemap: false,
    target: "es2020",
  },
});
