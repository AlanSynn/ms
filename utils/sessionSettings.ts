import type { AppSettings, ProjectState } from '../types';

// New browsers start on High: its adaptive ladder lowers the pixel ratio on
// slow hardware, and the slow-preview notice offers Fast when even the lowest
// High resolution cannot keep up (see adaptiveHighResolutionController). The
// constant lives in this leaf module so the startup bundle never has to load
// the render policy tables just to know the default.
export const DEFAULT_RENDER_PERFORMANCE_PRESET: AppSettings['performancePreset'] = 'high';

// The performance preset is a presentation preference: it follows the browser
// session, not the project, so guide/project swaps and reloads must never
// rewrite it. Mirrors restoreAuthoredSettings, which already keeps current
// presentation settings across undo/redo and version restores.
const SESSION_PERFORMANCE_KEY = 'motionsmith.session-performance';
const PRESETS = ['fast', 'balanced', 'high'] as const;

type SessionPerformance = Pick<AppSettings, 'performancePreset'>;

let cached: SessionPerformance | undefined;

const readSessionPerformance = (): SessionPerformance => {
    if (cached) return cached;
    try {
        const raw = window.localStorage.getItem(SESSION_PERFORMANCE_KEY);
        const preset: unknown = raw ? JSON.parse(raw)?.performancePreset : undefined;
        cached = PRESETS.includes(preset as typeof PRESETS[number])
            ? { performancePreset: preset as SessionPerformance['performancePreset'] }
            : { performancePreset: DEFAULT_RENDER_PERFORMANCE_PRESET };
    } catch {
        cached = { performancePreset: DEFAULT_RENDER_PERFORMANCE_PRESET };
    }
    return cached;
};

/** Overlay the remembered session preset onto any project entering the app. */
export const withSessionPerformance = (project: ProjectState): ProjectState => {
    const session = readSessionPerformance();
    if (session.performancePreset === project.settings.performancePreset) return project;
    return { ...project, settings: { ...project.settings, ...session } };
};

export const rememberSessionPerformance = (preset: AppSettings['performancePreset']) => {
    if (readSessionPerformance().performancePreset === preset) return;
    cached = { performancePreset: preset };
    try {
        window.localStorage.setItem(SESSION_PERFORMANCE_KEY, JSON.stringify(cached));
    } catch {
        // Storage unavailable; the in-memory session value still applies.
    }
};

/** Test seam: drop the cached session values so each test starts cold. */
export const resetSessionPerformanceForTests = () => {
    cached = undefined;
};
