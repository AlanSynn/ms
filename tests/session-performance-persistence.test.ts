import { strict as assert } from "node:assert";

import { createEmptyProject } from "../utils/project";
import {
    rememberSessionPerformance,
    resetSessionPerformanceForTests,
    withSessionPerformance,
} from "../utils/sessionSettings";
import {
    isSlowPreviewNoticeDismissed,
    rememberSlowPreviewNoticeDismissed,
    resetSlowPreviewNoticeForTests,
} from "../utils/slowPreviewNoticePreference";

const fakeStorage = () => {
    const store = new Map<string, string>();
    return {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
    };
};

const installWindow = (storage: ReturnType<typeof fakeStorage>) => {
    resetSessionPerformanceForTests();
    resetSlowPreviewNoticeForTests();
    (globalThis as Record<string, unknown>).window = { localStorage: storage };
};

// A remembered session preset overlays any freshly loaded project.
installWindow(fakeStorage());
rememberSessionPerformance("balanced");
assert.equal(withSessionPerformance(createEmptyProject()).settings.performancePreset, "balanced");

// Matching presets keep project identity (no churn on the editing path).
installWindow(fakeStorage());
rememberSessionPerformance("high");
{
    const project = createEmptyProject();
    const modified = { ...project, settings: { ...project.settings, performancePreset: "high" as const } };
    assert.equal(withSessionPerformance(modified), modified);
}

// A browser that never chose a preset starts on High; its adaptive ladder and the
// slow-preview notice handle slower hardware.
installWindow(fakeStorage());
assert.equal(createEmptyProject().settings.performancePreset, "high");
assert.equal(withSessionPerformance(createEmptyProject()).settings.performancePreset, "high");

// Unknown storage content falls back to the same default.
{
    const storage = fakeStorage();
    storage.setItem("motionsmith.session-performance", JSON.stringify({ performancePreset: "ultra" }));
    installWindow(storage);
    assert.equal(withSessionPerformance(createEmptyProject()).settings.performancePreset, "high");
}

// Keep High on the slow-preview notice is remembered for this browser, outside the project.
{
    const storage = fakeStorage();
    installWindow(storage);
    assert.equal(isSlowPreviewNoticeDismissed(), false);
    rememberSlowPreviewNoticeDismissed();
    assert.equal(isSlowPreviewNoticeDismissed(), true);
    assert.equal(storage.getItem("motionsmith.slow-preview-notice"), "dismissed");
    resetSlowPreviewNoticeForTests();
    assert.equal(isSlowPreviewNoticeDismissed(), true, "the dismissal survives a reload");
    assert.equal("slowPreviewNotice" in createEmptyProject().settings, false, "the dismissal never enters ProjectState");
}

console.log("session performance persistence ok");
