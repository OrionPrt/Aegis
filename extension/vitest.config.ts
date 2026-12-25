import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
    plugins: [react()],
    define:  { __AEGIS_ORIGIN__: JSON.stringify("https://aegis.test") },
    test: {
        environment: "jsdom",
        globals:     false,
        setupFiles:  ["./test/setup.ts"],
        include:     ["src/**/*.test.{ts,tsx}", "test/**/*.test.ts"],
        testTimeout: 20_000, // Argon2id réel, comme côté site
    },
});
