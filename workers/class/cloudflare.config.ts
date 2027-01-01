// Class space Worker (docs/class-space.md, Operations), configured for the cf CLI. It is the whole
// class space site at https://motioncraft.org/: the site build (`bun run build:class-site`,
// VITE_BASE_PATH=/ with VITE_CLASS_SPACE=1) is its static assets (vite.config.ts), and only /api/*
// runs the Worker code, so the app, the teacher page, the policy pages, and the API always deploy
// together. `cf deploy` uses the production configuration below; `cf dev` uses the development one,
// a local Worker whose static assets are public/. Secret values (CLASS_SECRET, GOOGLE_CLIENT_SECRET)
// never go in this file: deploy them with `cf deploy --secrets-file` or `cf workers secrets update`.
// D1 migrations are in migrations/ (`cf d1 migrations apply <database id> --dir migrations`).
// Any teacher with a Google account signs up by signing in (docs/adr/2026-12-19-public-class-space.md).
import { bindings, defineConfig, exports, triggers } from 'cf/config';
import * as entrypoint from './index.ts' with { type: 'cf-worker' };
import { KEEPER_MAIL_FROM } from '../keeperMail.ts';

const ACCOUNT_ID = '5af02c4a8b7da8e437893615cdb42b87';
const COMPATIBILITY_DATE = '2026-07-21';
// The bounded cleanup (retention.ts) runs every ten minutes.
const CLEANUP_SCHEDULE = '*/10 * * * *';
// The rooms where several computers work in one project (liveRoom.ts). The first deploy with this entry creates them. To
// take them away, leave the class out of the code and declare `exports.durableObject({ state: 'deleted' })` here: a
// rollback cannot go back to a version from before the entry.
const ROOMS = { LiveRoom: exports.durableObject({ storage: 'sqlite' }) };

// The teacher account with this Google address looks after the gallery (docs/class-space.md, Gallery), and gets a mail when a
// work is reported. It is the only address that the Worker can write to.
const KEEPER = 'hello@motioncraft.org';

export default defineConfig(({ mode }) => {
  if (mode === 'development') {
    // Local development only (`cf dev`): local D1, R2, and rate limits; both API prefixes run the Worker.
    return {
      accountId: ACCOUNT_ID,
      worker: {
        name: 'motioncraft-class-development',
        compatibilityDate: COMPATIBILITY_DATE,
        entrypoint,
        workersDev: false,
        previewUrls: false,
        observability: { enabled: false },
        assets: { notFoundHandling: 'none', runWorkerFirst: ['/ms/api/*', '/api/*'] },
        triggers: [triggers.scheduled({ schedule: CLEANUP_SCHEDULE })],
        exports: ROOMS,
        env: {
          GOOGLE_CLIENT_ID: bindings.text('local-development-client'),
          ALLOWED_ORIGINS: bindings.text('http://127.0.0.1:4173,http://localhost:4173,http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:5320,http://localhost:5320'),
          API_PREFIXES: bindings.text('/ms/api,/api'),
          CLASS_SECRET: bindings.secret(),
          GOOGLE_CLIENT_SECRET: bindings.secret(),
          DB: bindings.d1({ name: 'motioncraft-class-dev', id: '00000000-0000-4000-8000-000000000001' }),
          BUCKET: bindings.r2({ name: 'motioncraft-class-dev' }),
          JOIN_RATE_LIMITER: bindings.rateLimit({ namespace: '128328767614', simple: { limit: 60, period: 60 } }),
          AUTH_RATE_LIMITER: bindings.rateLimit({ namespace: '128328767615', simple: { limit: 20, period: 60 } }),
          API_RATE_LIMITER: bindings.rateLimit({ namespace: '128328767616', simple: { limit: 600, period: 60 } }),
          GALLERY_RATE_LIMITER: bindings.rateLimit({ namespace: '128328767618', simple: { limit: 3000, period: 60 } }),
          LIVE_RATE_LIMITER: bindings.rateLimit({ namespace: '128328767620', simple: { limit: 30_000, period: 60 } }),
          GALLERY_KEEPER: bindings.text(KEEPER),
          // `cf dev` writes each mail into a file and sends none.
          MAIL: bindings.sendEmail({ destinationAddress: KEEPER, allowedSenderAddresses: [KEEPER_MAIL_FROM] }),
        },
      },
    };
  }
  return {
    accountId: ACCOUNT_ID,
    worker: {
      name: 'motioncraft-class',
      compatibilityDate: COMPATIBILITY_DATE,
      entrypoint,
      workersDev: false,
      previewUrls: false,
      observability: { enabled: false },
      assets: { htmlHandling: 'auto-trailing-slash', notFoundHandling: '404-page', runWorkerFirst: ['/api/*'] },
      domains: ['motioncraft.org'],
      triggers: [triggers.scheduled({ schedule: CLEANUP_SCHEDULE })],
      exports: ROOMS,
      env: {
        GOOGLE_CLIENT_ID: bindings.text('415854468029-tbiccvnkd7ub2skuac9l1u2qmfshr4jm.apps.googleusercontent.com'),
        ALLOWED_ORIGINS: bindings.text('https://motioncraft.org'),
        API_PREFIXES: bindings.text('/api'),
        // Calls one cleanup run may make (D1 queries and R2 calls together). The account is on
        // Workers Paid (1,000 per run); the code falls back to 40, which fits the Free plan's 50.
        CLEANUP_CALLS: bindings.text('400'),
        CLASS_SECRET: bindings.secret(),
        GOOGLE_CLIENT_SECRET: bindings.secret(),
        DB: bindings.d1({ name: 'motioncraft-class', id: 'e6f28537-201f-4c41-a929-0db005560fdd' }),
        BUCKET: bindings.r2({ name: 'motioncraft-class' }),
        JOIN_RATE_LIMITER: bindings.rateLimit({ namespace: '128328767611', simple: { limit: 60, period: 60 } }),
        AUTH_RATE_LIMITER: bindings.rateLimit({ namespace: '128328767612', simple: { limit: 20, period: 60 } }),
        API_RATE_LIMITER: bindings.rateLimit({ namespace: '128328767613', simple: { limit: 600, period: 60 } }),
        // A class of 30 that opens the gallery asks for about 400 pictures and lists at once, from one address.
        GALLERY_RATE_LIMITER: bindings.rateLimit({ namespace: '128328767617', simple: { limit: 3000, period: 60 } }),
        // A class of 30 that works together without a WebSocket makes about 2,500, and 20,000 while everybody drags something.
        LIVE_RATE_LIMITER: bindings.rateLimit({ namespace: '128328767619', simple: { limit: 30_000, period: 60 } }),
        GALLERY_KEEPER: bindings.text(KEEPER),
        MAIL: bindings.sendEmail({ destinationAddress: KEEPER, allowedSenderAddresses: [KEEPER_MAIL_FROM] }),
      },
    },
  };
});
