import cloudflare from "@astrojs/cloudflare";
import react from "@astrojs/react";
import { lingui, linguiTransformerBabelPreset } from "@lingui/vite-plugin";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import { lessonIsolation } from "./lesson-isolation.mjs";

export default defineConfig({
  site: "https://lymi.app",
  trailingSlash: "never",
  i18n: { defaultLocale: "en", locales: ["en", "uk", "ru"] },
  // Pages prerender unless they opt out; only published deck pages render per request. ADR 0016.
  // `astro dev` reads the product's migrated local D1, as `wrangler dev --persist-to` does.
  adapter: cloudflare({
    imageService: "passthrough",
    persistState: { path: "../web/.wrangler/state" },
  }),
  session: false,
  integrations: [react()],
  vite: {
    build: { sourcemap: false },
    // Pages prerender in workerd, whose clock reads 1970, so the changelog takes its day from here.
    define: {
      "import.meta.env.BUILD_DAY": JSON.stringify(new Date().toISOString().slice(0, 10)),
      // The pull request preview shows changelog drafts so they can be reviewed there.
      "import.meta.env.CHANGELOG_DRAFTS": JSON.stringify(process.env.CHANGELOG_DRAFTS === "1"),
    },
    plugins: [
      tailwindcss(),
      lessonIsolation(),
      lingui({ failOnMissing: true }),
      babel({ include: [/\/src\/.*\.tsx?(\?.*)?$/], presets: [linguiTransformerBabelPreset()] }),
    ],
  },
});
