import { expect, test, type CDPSession, type Page } from "@playwright/test";
import { Buffer } from "node:buffer";

import { createLessonProject, serializeProject } from "../../utils/project";
import {
  buildChromebookFeatureAudit,
  type FeatureActionAudit,
  type FeatureAudit,
  type FeatureRuntimeProbe,
} from "./chromebookFeatureAuditReport";
import { runChromebookFeatureAudit } from "./chromebookFeatureAuditRunner";
import {
  collectStableFeatureProbe,
  elapsedFeatureTime,
  finishFeatureAction,
  measureExternalActionToNextPaint,
  readFeatureRuntimeProbe,
  waitForLifecycleBaseline,
} from "./chromebookAuditHarness";

const ENABLED = process.env.CHROMEBOOK_AUDIT === "1";
const FORBIDDEN_RUNTIME = /(?:onnx|u2net|ort-wasm|rapier)/i;

const projectPayload = (name: string, paddingBytes = 0) => {
  const project = createLessonProject("waving-arm");
  project.settings = { ...project.settings, autosave: false };
  if (paddingBytes > 0) {
    const partId = project.partOrder[0];
    project.parts[partId] = {
      ...project.parts[partId],
      originalSvgPath: `memory://${"x".repeat(paddingBytes)}`,
    };
  }
  return {
    name,
    mimeType: "application/json",
    buffer: Buffer.from(serializeProject(project)),
  };
};

type BrowserFileSeed = {
  name: string;
  mimeType: string;
  base64: string;
};

const armSupersedingImport = (page: Page, file: BrowserFileSeed) => page.evaluate((file) => {
  const input = document.querySelector<HTMLInputElement>('[data-testid="project-file-input"]');
  if (!input) throw new Error("Could not arm project-file-input");
  const bytes = Uint8Array.from(atob(file.base64), (character) => character.charCodeAt(0));
  const nextFile = new File([bytes], file.name, { type: file.mimeType });
  const supersede = (event: Event) => {
    const detail = (event as CustomEvent<{ name?: string; type?: string }>).detail;
    if (
      detail?.name !== "motionsmith-project-import" ||
      detail.type !== "import"
    ) return;
    window.removeEventListener(
      "motionsmith:chromebook-worker-request",
      supersede,
    );
    const transfer = new DataTransfer();
    transfer.items.add(nextFile);
    input.files = transfer.files;
    input.setAttribute("data-audit-superseded-on-dispatch", "true");
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };
  window.addEventListener(
    "motionsmith:chromebook-worker-request",
    supersede,
  );
}, file);

const textSeed = (name: string, mimeType: string, text: string): BrowserFileSeed => ({
  name,
  mimeType,
  base64: Buffer.from(text).toString("base64"),
});

const openWavingArm = async (page: Page) => {
  const dialog = page.getByTestId("getting-started-dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByTestId("getting-started-card-guided").click();
  await dialog.getByTestId("guided-project-card-waving-arm").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("character-screen")).toBeVisible();
  await page.getByTestId("workflow-stage-options").click();
  await expect(page.getByRole("heading", { name: "Options" })).toBeVisible();
  const autosave = page.getByLabel("Enable autosave");
  if (await autosave.isChecked()) await autosave.uncheck();
  await page.getByTestId("workflow-stage-character").click();
  await expect(page.getByTestId("character-screen")).toBeVisible();
};

const activeWorkers = async (page: Page) =>
  (await readFeatureRuntimeProbe(page)).lifecycle.workers.active;

const waitForPuppetTopologyPlateau = async (page: Page) => {
  let previous = -1;
  let stableSamples = 0;
  await expect.poll(async () => {
    await page.evaluate(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
    const current = (await readFeatureRuntimeProbe(page)).puppetTopologyCount;
    stableSamples = current === previous ? stableSamples + 1 : 0;
    previous = current;
    return stableSamples;
  }, { message: "import begins after initial character topology reaches a plateau" })
    .toBeGreaterThanOrEqual(2);
};

const finalProbe = async (
  page: Page,
  client: CDPSession,
  baseline: FeatureRuntimeProbe,
) => {
  await waitForLifecycleBaseline(page, baseline.lifecycle);
  return collectStableFeatureProbe(page, client);
};

const auditProjectImport = async (
  page: Page,
  client: CDPSession,
): Promise<FeatureAudit> => {
  await expect.poll(() => activeWorkers(page), {
    message: "project import begins after prior disposable workers settle",
  }).toBe(0);
  await waitForPuppetTopologyPlateau(page);
  const baseline = await collectStableFeatureProbe(page, client);
  const input = page.getByTestId("project-file-input");
  const actions: FeatureActionAudit[] = [];
  // Opening a file over open work asks first.
  page.once("dialog", (dialog) => dialog.accept());

  await armSupersedingImport(page, textSeed(
    "classroom.json",
    "application/json",
    projectPayload("classroom.json").buffer.toString(),
  ));
  const completedBefore = await readFeatureRuntimeProbe(page);
  const completedTiming = await measureExternalActionToNextPaint(
    page,
    () => input.setInputFiles(projectPayload("superseded.json", 12 * 1024 * 1024)),
  );
  await expect(input).toHaveAttribute("data-audit-superseded-on-dispatch", "true");

  await expect(page.locator('[data-stage="path"]')).toBeVisible();
  await expect(page.getByTestId("status-bar")).toContainText(
    "Loaded project classroom.json",
  );
  const jobCompletionMs = await elapsedFeatureTime(page, completedTiming);
  await waitForLifecycleBaseline(page, baseline.lifecycle);
  actions.push(await finishFeatureAction(page, {
    label: "project-import-supersede-complete",
    cycle: 1,
    outcome: "completed",
    timing: completedTiming,
    before: completedBefore,
    jobCompletionMs,
  }));

  return buildChromebookFeatureAudit(
    "projectImport",
    actions,
    baseline,
    await finalProbe(page, client, baseline),
    {
      minimumWorkerCreations: 2,
      requireCompletedCycle: true,
    },
  );
};

test.describe("Chromebook bounded import audit", () => {
  test.skip(!ENABLED, "run with CHROMEBOOK_AUDIT=1 against a production preview");
  test.describe.configure({ mode: "serial" });

  test("projectImport stays responsive and releases superseded files", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(0);
    const forbiddenRequests: string[] = [];
    await runChromebookFeatureAudit({
      browser,
      testInfo,
      name: "projectImport",
      setup: async (page) => {
        page.on("request", (request) => {
          if (FORBIDDEN_RUNTIME.test(request.url())) {
            forbiddenRequests.push(request.url());
          }
        });
      },
      prepare: openWavingArm,
      audit: auditProjectImport,
    });
    expect(
      forbiddenRequests,
      "local import does not request removed recognition or optional physics runtimes",
    ).toEqual([]);
  });
});
