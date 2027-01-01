// Feedback relay Worker (docs/feedback-relay.md), configured for the cf CLI. It is the one
// endpoint that posts student problems and ideas to the public GitHub issues of AlanSynn/ms.
// `cf deploy` uses the production configuration below; `cf dev` uses the development one, whose
// local secret values come from the ignored `.dev.vars.development` file. Secret values
// (GITHUB_FEEDBACK_TOKEN, FEEDBACK_RECEIPT_SECRET) never go in this file: set them with
// `cf workers secrets update` or a deploy's `--secrets-file`.
import { bindings, defineConfig, triggers } from 'cf/config';
import * as entrypoint from './index.ts' with { type: 'cf-worker' };
import { KEEPER_MAIL_FROM } from '../keeperMail.ts';

const ACCOUNT_ID = '5af02c4a8b7da8e437893615cdb42b87';
const COMPATIBILITY_DATE = '2026-07-21';
const REPOSITORY = {
  GITHUB_OWNER: bindings.text('AlanSynn'),
  GITHUB_REPO: bindings.text('ms'),
  GITHUB_REPOSITORY_ID: bindings.text('1283287676'),
};

// GitHub tells nobody about an issue that they posted themselves, and the relay posts as the owner. So the relay writes to this
// address, the only one that it can write to.
const KEEPER = 'hello@motioncraft.org';
const MAIL = {
  REPORTS_TO: bindings.text(KEEPER),
  MAIL: bindings.sendEmail({ destinationAddress: KEEPER, allowedSenderAddresses: [KEEPER_MAIL_FROM] }),
};

export default defineConfig(({ mode }) => {
  if (mode === 'development') {
    // Local development only (`cf dev`): the app's local preview and dev server origins.
    return {
      accountId: ACCOUNT_ID,
      worker: {
        name: 'motionsmith-feedback-development',
        compatibilityDate: COMPATIBILITY_DATE,
        entrypoint,
        observability: { enabled: false },
        env: {
          ...REPOSITORY,
          ...MAIL,
          ALLOWED_ORIGINS: bindings.text('http://localhost:4175,http://127.0.0.1:4175,http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174,http://localhost:5177,http://127.0.0.1:5177'),
          GITHUB_FEEDBACK_TOKEN: bindings.secret(),
          FEEDBACK_RECEIPT_SECRET: bindings.secret(),
          NETWORK_RATE_LIMITER: bindings.rateLimit({ namespace: '128328767603', simple: { limit: 120, period: 60 } }),
          REPORT_RATE_LIMITER: bindings.rateLimit({ namespace: '128328767604', simple: { limit: 6, period: 60 } }),
        },
      },
    };
  }
  return {
    accountId: ACCOUNT_ID,
    worker: {
      name: 'motionsmith-feedback',
      compatibilityDate: COMPATIBILITY_DATE,
      entrypoint,
      // The public endpoint is https://motioncraft.org/feedback, in front of the class space Worker that has the rest of the
      // site: schools often block workers.dev. Apps that were opened before 0.0.36 still send to
      // https://motionsmith-feedback.alansynn.workers.dev/feedback.
      triggers: [triggers.fetch({ pattern: 'motioncraft.org/feedback', zone: 'motioncraft.org' })],
      workersDev: true,
      previewUrls: true,
      observability: { enabled: false },
      env: {
        ...REPOSITORY,
        ...MAIL,
        // The sites that may send feedback: motioncraft.org, and the two old addresses
        // for when their app is open for a backup (docs/deployment.md).
        ALLOWED_ORIGINS: bindings.text('https://alansynn.com,https://motionsmith.org,https://motioncraft.org'),
        GITHUB_FEEDBACK_TOKEN: bindings.secret(),
        FEEDBACK_RECEIPT_SECRET: bindings.secret(),
        NETWORK_RATE_LIMITER: bindings.rateLimit({ namespace: '128328767601', simple: { limit: 120, period: 60 } }),
        REPORT_RATE_LIMITER: bindings.rateLimit({ namespace: '128328767602', simple: { limit: 6, period: 60 } }),
      },
    },
  };
});
