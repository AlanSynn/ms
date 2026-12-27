import { strict as assert } from "node:assert";

import {
  HIGH_RESOLUTION_ADAPTATION_RULES,
  HIGH_RESOLUTION_SCALE_LADDER,
  INTERACTION_SHARPEN_DELAY_MS,
  SLOW_PREVIEW_MAX_STALL_MS,
  SLOW_PREVIEW_WINDOWS_AT_LOWEST,
  acquireAdaptiveTopologyBuildLease,
  createAdaptiveHighResolutionController,
  currentPixelRatioCap,
  shouldRecordAdaptiveSubmission,
} from "../runtime/render/adaptiveHighResolutionController";
import { resolveRenderPerformancePolicy } from "../utils/renderPerformancePolicy";

const submitIntervals = (
  controller: ReturnType<typeof createAdaptiveHighResolutionController>,
  intervals: readonly number[],
  startAt = 0,
) => {
  let now = startAt;
  controller.recordSubmission(now);
  intervals.forEach((interval) => {
    now += interval;
    controller.recordSubmission(now);
  });
  return now;
};

assert.deepEqual(
  HIGH_RESOLUTION_SCALE_LADDER,
  [0.5, 0.75, 1, 1.25, 1.5, 2],
  "High uses the approved bounded resolution ladder",
);
assert.deepEqual(
  HIGH_RESOLUTION_ADAPTATION_RULES,
  {
    badWindowSize: 60,
    certainlyBadAfterMs: 500,
    goodWindowSize: 120,
    goodWindowsPerUpshift: 2,
    upshiftCooldownMs: 5_000,
    goodP95MaxMs: 33.3,
    goodIntervalMaxMs: 50,
  },
  "audit timing derives from the same immutable rules as the controller",
);
assert.equal(
  shouldRecordAdaptiveSubmission(undefined),
  false,
  "an idle or canonical render cannot turn an arbitrary gap into adaptive pressure",
);
assert.equal(
  shouldRecordAdaptiveSubmission(false),
  false,
  "an explicitly transient render is excluded from the cadence window",
);
assert.equal(
  shouldRecordAdaptiveSubmission(true),
  true,
  "only a continuous playback submission contributes an interval sample",
);

const availability = createAdaptiveHighResolutionController();
assert.equal(availability.snapshot().requestedCap, 1, "High starts at DPR cap 1");
availability.setAvailableCap(0.8);
assert.equal(
  availability.snapshot().requestedCap,
  0.8,
  "the request never exceeds device, viewport, or renderbuffer availability",
);
availability.setAvailableCap(2);
assert.equal(availability.snapshot().requestedCap, 1, "raising hardware capacity does not skip the safe start");

const hardwareBound = createAdaptiveHighResolutionController();
hardwareBound.setAvailableCap(0.8);
submitIntervals(hardwareBound, Array(240).fill(25));
hardwareBound.setAvailableCap(2);
assert.equal(hardwareBound.snapshot().requestedCap, 1, "good samples cannot bank hidden upshifts above the hardware cap");

const capAfter = (intervals: readonly number[]) => {
  const controller = createAdaptiveHighResolutionController();
  submitIntervals(controller, intervals);
  return controller.snapshot().requestedCap;
};
assert.equal(capAfter([...Array(57).fill(25), ...Array(3).fill(43)]), 1, "5% of a window over 42 ms is still smooth");
assert.equal(capAfter([...Array(56).fill(25), ...Array(4).fill(43)]), 0.75, "more than 5% steps down one level");
assert.equal(capAfter([...Array(59).fill(25), 76]), 0.75, "and so does a single picture that takes over 75 ms");
assert.equal(capAfter(Array(7).fill(66)), 1, "nothing is decided within the first half second");
assert.equal(capAfter(Array(8).fill(66)), 0.75, "a computer with 15 pictures a second does not wait for 60 of them");
assert.equal(capAfter(Array(16).fill(66)), 0.5, "and is at the lowest resolution after a second");
assert.equal(capAfter([...Array(10).fill(16), ...Array(4).fill(66), ...Array(60).fill(16)]), 0.75, "a hitch costs one level");

const severe = createAdaptiveHighResolutionController();
const severeNotifications: number[] = [];
severe.subscribe((snapshot) => severeNotifications.push(snapshot.requestedCap));
submitIntervals(severe, [201]);
assert.equal(severe.snapshot().requestedCap, 0.5, "a >200ms submit interval drops directly to 0.5");
assert.deepEqual(severeNotifications, [0.5], "the severe drop notifies both renderer subscribers immediately");

const contextLoss = createAdaptiveHighResolutionController();
const contextLossNotifications: number[] = [];
contextLoss.subscribe((snapshot) => contextLossNotifications.push(snapshot.requestedCap));
contextLoss.recordContextLoss();
assert.equal(contextLoss.snapshot().requestedCap, 0.5, "context loss drops directly to 0.5");
assert.deepEqual(contextLossNotifications, [0.5], "context loss notifies before a restored context submits");

const good = createAdaptiveHighResolutionController();
submitIntervals(good, Array(240).fill(25));
assert.equal(good.snapshot().requestedCap, 1.25, "two good 120-submit windows and 5s permit one upshift");

const cooldown = createAdaptiveHighResolutionController();
let cooldownNow = submitIntervals(cooldown, Array(240).fill(1));
assert.equal(cooldown.snapshot().requestedCap, 1, "two fast windows alone cannot bypass the 5s cooldown");
cooldown.resetSubmissionWindow();
cooldownNow = 5_000;
cooldown.recordSubmission(cooldownNow);
assert.equal(cooldown.snapshot().requestedCap, 1.25, "the pending upshift applies at the first safe boundary after cooldown");

// Deterministic stand-in for the sharpen timer, so drag-floor tests never wait on a real clock.
const manualTimers = () => {
  const queue = new Map<number, { callback: () => void; delayMs: number }>();
  let nextId = 0;
  return {
    timers: {
      setTimeout: (callback: () => void, delayMs: number) => {
        nextId += 1;
        queue.set(nextId, { callback, delayMs });
        return nextId;
      },
      clearTimeout: (handle: unknown) => {
        queue.delete(handle as number);
      },
    },
    pending: () => [...queue.values()].map((entry) => entry.delayMs),
    flush: () => {
      const entries = [...queue.values()];
      queue.clear();
      entries.forEach((entry) => entry.callback());
    },
  };
};

assert.equal(INTERACTION_SHARPEN_DELAY_MS, 250, "resolution returns a quarter second after the last drag ends");
const sharedTimers = manualTimers();
const sharedOwners = createAdaptiveHighResolutionController(sharedTimers.timers);
const sharedNotifications: number[] = [];
sharedOwners.subscribe((snapshot) => sharedNotifications.push(snapshot.requestedCap));
const puppetGesture = {};
const foundryGesture = {};
sharedOwners.setGestureActive(puppetGesture, true);
assert.equal(sharedOwners.snapshot().requestedCap, 0.5, "a drag holds High at the ladder floor, Balanced's 0.5 cap");
assert.equal(sharedOwners.snapshot().interactionFloor, true, "the snapshot reports the drag floor");
assert.deepEqual(sharedNotifications, [0.5], "renderers are told to resize when a drag starts");
sharedOwners.setGestureActive(foundryGesture, true);
let now = submitIntervals(sharedOwners, Array(240).fill(25));
assert.equal(sharedOwners.snapshot().ladderCap, 1, "no upshift applies while either renderer owns a gesture");
assert.equal(sharedOwners.snapshot().requestedCap, 0.5, "the floor holds for every shared owner");
sharedOwners.setGestureActive(puppetGesture, false);
now += 25;
sharedOwners.recordSubmission(now);
assert.equal(sharedOwners.snapshot().ladderCap, 1, "releasing one shared owner is insufficient");
assert.deepEqual(sharedTimers.pending(), [], "no sharpen is scheduled while another drag is active");
sharedOwners.setGestureActive(foundryGesture, false);
now += 25;
sharedOwners.recordSubmission(now);
assert.equal(sharedOwners.snapshot().ladderCap, 1.25, "the next safe shared render boundary applies the upshift");
assert.equal(sharedOwners.snapshot().requestedCap, 0.5, "the floor holds until the sharpen delay passes");
assert.deepEqual(sharedTimers.pending(), [INTERACTION_SHARPEN_DELAY_MS], "release schedules one sharpen");
sharedOwners.setGestureActive(puppetGesture, true);
assert.deepEqual(sharedTimers.pending(), [], "a new drag before the delay cancels the sharpen");
sharedOwners.setGestureActive(puppetGesture, false);
sharedTimers.flush();
assert.equal(sharedOwners.snapshot().requestedCap, 1.25, "after the delay the ladder resolution returns");
assert.equal(sharedOwners.snapshot().interactionFloor, false, "the drag floor is cleared");
assert.equal(sharedNotifications.at(-1), 1.25, "renderers are told to sharpen again");

// A picture that stands still is drawn once, so it gets every pixel; motion gets what the computer can move.
const restTimers = manualTimers();
const rest = createAdaptiveHighResolutionController(restTimers.timers);
rest.setAvailableCap(1.5);
const high = resolveRenderPerformancePolicy('high');
const fast = resolveRenderPerformancePolicy('fast');
const caps = () => [currentPixelRatioCap(high, rest.snapshot()), currentPixelRatioCap(fast, rest.snapshot())];
let restResizes = 0;
rest.subscribe(() => { restResizes += 1; });
assert.deepEqual(caps(), [1.5, 1], 'a still picture uses the whole screen resolution, in Fast at most 1');
const player = {};
rest.setPlaybackActive(player, true);
assert.deepEqual(caps(), [1, fast.pixelRatioCap], 'playback starts at the preset resolution');
rest.setGestureActive(player, true);
rest.setGestureActive(player, false);
restTimers.flush();
assert.deepEqual(caps(), [1, fast.pixelRatioCap], 'the end of a drag does not sharpen a scene that still plays');
rest.setPlaybackActive(player, false);
assert.deepEqual(caps(), [1, fast.pixelRatioCap], 'Pause keeps the resolution for a moment');
restTimers.flush();
assert.deepEqual(caps(), [1.5, 1], 'and then the picture gets sharp');
assert.equal(restResizes, 4, 'each change tells the renderers once: play, drag, end of the drag, rest');

const slowGesture = createAdaptiveHighResolutionController();
const slowGestureOwner = {};
slowGesture.setGestureActive(slowGestureOwner, true);
submitIntervals(slowGesture, Array(12).fill(43));
assert.equal(
  slowGesture.snapshot().ladderCap,
  0.75,
  "a bad window downshifts even while a gesture owns the session",
);
submitIntervals(slowGesture, [201], 10_000);
assert.equal(
  slowGesture.snapshot().ladderCap,
  0.5,
  "a severe interval forces 0.5 even while a gesture is active",
);

const topology = createAdaptiveHighResolutionController();
const topologyOwner = {};
topology.setTopologyBuildActive(topologyOwner, true);
now = submitIntervals(topology, Array(240).fill(25));
assert.equal(topology.snapshot().requestedCap, 1, "topology work blocks an otherwise eligible upshift");
topology.setTopologyBuildActive(topologyOwner, false);
topology.recordSubmission(now + 25);
assert.equal(topology.snapshot().requestedCap, 1.25, "upshift resumes only at a safe post-topology submission");

const sharedPuppetSettlement = createAdaptiveHighResolutionController();
sharedPuppetSettlement.setAvailableCap(2);
const foundryConsumerSnapshots: number[] = [];
sharedPuppetSettlement.subscribe((snapshot) => {
  foundryConsumerSnapshots.push(snapshot.requestedCap);
});
const releasePuppetInitialTopology = acquireAdaptiveTopologyBuildLease(
  sharedPuppetSettlement,
  {},
);
assert.equal(
  sharedPuppetSettlement.snapshot().requestedCap,
  1,
  "High Puppet initial settlement owns the shared session until topology completes",
);
releasePuppetInitialTopology();
releasePuppetInitialTopology();
submitIntervals(sharedPuppetSettlement, Array(720).fill(25), 10_000);
assert.equal(
  sharedPuppetSettlement.snapshot().requestedCap,
  2,
  "an idempotently released Puppet topology lease permits three 240-interval promotions from 1 to 2",
);
assert.equal(
  foundryConsumerSnapshots.at(-1),
  2,
  "a Foundry subscriber observes the final DPR 2 cap from the shared session authority",
);

// Slow-preview signal: raised only when High is already at its lowest rung and
// stays slow there, so the shell can offer Fast instead of switching silently.
assert.equal(SLOW_PREVIEW_WINDOWS_AT_LOWEST, 2, "two bad windows at the lowest rung raise the slow-preview signal");
assert.equal(SLOW_PREVIEW_MAX_STALL_MS, 1000, "longer gaps are treated as a hidden tab, not slow rendering");
const slowWindow = Array(HIGH_RESOLUTION_ADAPTATION_RULES.badWindowSize).fill(60);
const okWindow = Array(HIGH_RESOLUTION_ADAPTATION_RULES.badWindowSize).fill(25);
const slowPreviewSession = () => {
  const controller = createAdaptiveHighResolutionController();
  let signals = 0;
  controller.subscribeSlowPreview(() => { signals += 1; });
  controller.recordContextLoss();
  return { controller, signals: () => signals };
};

const freshSlow = createAdaptiveHighResolutionController();
let freshSignals = 0;
freshSlow.subscribeSlowPreview(() => { freshSignals += 1; });
const rendererNotifications: number[] = [];
freshSlow.subscribe((snapshot) => rendererNotifications.push(snapshot.requestedCap));
submitIntervals(freshSlow, Array(HIGH_RESOLUTION_ADAPTATION_RULES.badWindowSize * 2).fill(60));
assert.equal(freshSlow.snapshot().requestedCap, 0.5, "two bad windows from DPR 1 step down through 0.75 to the 0.5 floor");
assert.equal(freshSignals, 0, "windows spent stepping down never count as slow at the lowest rung");
submitIntervals(freshSlow, [...slowWindow, ...slowWindow], 100_000);
assert.equal(freshSlow.snapshot().slowAtLowest, true, "two more bad windows at the floor raise the signal");
assert.equal(freshSignals, 1, "the slow-preview listener hears the signal once");
assert.deepEqual(rendererNotifications, [0.75, 0.5], "the slow signal does not wake the renderer resize subscribers");
submitIntervals(freshSlow, [...slowWindow, ...slowWindow], 200_000);
assert.equal(freshSignals, 1, "the signal is raised once per session");

const oneSlow = slowPreviewSession();
submitIntervals(oneSlow.controller, slowWindow);
assert.equal(oneSlow.controller.snapshot().slowAtLowest, false, "one bad window at the floor is not lasting slowness");

const recovered = slowPreviewSession();
submitIntervals(recovered.controller, [...slowWindow, ...okWindow, ...slowWindow]);
assert.equal(recovered.signals(), 0, "a smooth window at the floor resets the streak");

const restarted = slowPreviewSession();
submitIntervals(restarted.controller, slowWindow);
restarted.controller.resetSubmissionWindow();
submitIntervals(restarted.controller, slowWindow, 50_000);
assert.equal(restarted.signals(), 0, "stopping playback resets the streak; slowness must last within one run");

const coldTopology = slowPreviewSession();
const releaseColdTopology = acquireAdaptiveTopologyBuildLease(coldTopology.controller, {});
submitIntervals(coldTopology.controller, [...slowWindow, ...slowWindow]);
assert.equal(coldTopology.signals(), 0, "cold topology construction is one-time work, not lasting slowness");
releaseColdTopology();
submitIntervals(coldTopology.controller, [...slowWindow, ...slowWindow], 50_000);
assert.equal(coldTopology.signals(), 1, "slowness after construction still raises the signal");

const stalls = slowPreviewSession();
submitIntervals(stalls.controller, [25, 25, 400, 25, 25, 400]);
assert.equal(stalls.signals(), 1, "repeated stalls at the floor count even when no full window completes");

const hiddenTab = slowPreviewSession();
submitIntervals(hiddenTab.controller, [25, 25, 5_000, 25, 25, 5_000]);
assert.equal(hiddenTab.signals(), 0, "a hidden or suspended tab gap is not counted as slow rendering");

console.log("adaptive High resolution controller contract ok");
