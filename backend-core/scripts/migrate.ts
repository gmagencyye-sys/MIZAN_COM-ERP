/**
 * Development entry wrapper for `npm run db:migrate` (via `tsx`).
 * Canonical CLI lives in `src/migrate.ts` and compiles to `dist/migrate.js`
 * for production/staging containers (`npm run db:migrate:dist`).
 */
import "../src/migrate.js";

