import { strict as assert } from "node:assert";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MechanismLinkagePreview } from "../components/stages/foundry/MechanismLinkagePreview";
import { turnKeyframes } from "../components/ui/classroomLoopMotion";
import type { MechanismType } from "../types";
import { defaultPhysicalKit } from "../utils/coordinates";
import { createMechanismFitContext, fitMechanismSimulationWithContext } from "../utils/mechanismPreview";
import { createDefaultMechanism } from "../utils/project";

// The example loop is played by the browser from keyframes. It has to show the mechanism as it is drawn.
const kit = defaultPhysicalKit();
const DRAWN_PHASE = Math.PI / 5;
/** The loop is about 1.7 times as large on the screen as in its drawing. */
const HALF_A_PIXEL = 0.3;

type Place = { x: number; y: number; angle: number };
const numbers = (text: string) => Array.from(text.matchAll(/-?[\d.]+(?:e-?\d+)?/g), Number);
/** The moving marks in the markup, as the page finds them: parts, then pins, in the order of the page. */
const marksIn = (markup: string): Place[] =>
  Array.from(markup.matchAll(/<g [^>]*transform="([^"]*)"|<circle class="mechanism-(?:pin|effector)" cx="([^"]*)" cy="([^"]*)"/g), (mark) => {
    const [x, y, angle = 0] = mark[1] ? numbers(mark[1]) : [Number(mark[2]), Number(mark[3])];
    return { x, y, angle };
  });

for (const type of ["crank", "4bar", "5bar", "6bar", "piston", "yoke", "quick-return", "cam", "rack-pinion", "gear", "gear_linkage", "planetary_gear"] satisfies MechanismType[]) {
  const mechanism = createDefaultMechanism(type, `loop-${type}`);
  const context = createMechanismFitContext(mechanism, 160, 96, 56);
  const props = (phase: number) => ({
    mechanism, simulation: fitMechanismSimulationWithContext(mechanism, phase, context), kit, testId: "loop", compact: true,
  });
  const markup = (phase: number) => renderToStaticMarkup(createElement(MechanismLinkagePreview, props(phase)));
  const motion = turnKeyframes((phase) => MechanismLinkagePreview(props(phase)), DRAWN_PHASE);
  const drawn = marksIn(markup(DRAWN_PHASE));
  assert.equal(motion.length, drawn.length, `${type}: every part and every pin gets its own keyframes`);

  const still = (text: string) => text.replace(/<g ([^>]*)transform="[^"]*"/g, "<g $1").replace(/ data-rotation-deg="[^"]*"/g, "")
    .replace(/(<circle class="mechanism-(?:pin|effector)") cx="[^"]*" cy="[^"]*"/g, "$1").replace(/\d+\.\d+/g, (n) => Number(n).toFixed(6));
  const steps = motion[0].length - 1;
  for (let sample = 0; sample < 90; sample += 1) {
    const turn = (sample + 0.5) / 90;
    const exact = markup(turn * Math.PI * 2);
    assert.equal(still(exact), still(markup(0)), `${type}: a turn changes places only, never a size`);
    const key = Math.floor(turn * steps);
    marksIn(exact).forEach((place, mark) => {
      const [from, to] = [motion[mark][key], motion[mark][key + 1]].map((frame) => numbers(frame.transform));
      const between = from.map((value, index) => value + (to[index] - value) * (turn * steps - key));
      const isPin = from.length === 2;
      const away = Math.hypot(
        between[0] + (isPin ? drawn[mark].x : 0) - place.x,
        between[1] + (isPin ? drawn[mark].y : 0) - place.y,
      );
      assert(away < HALF_A_PIXEL, `${type}: mark ${mark} is ${away.toFixed(2)} from its place at ${(turn * 360).toFixed(0)} degrees`);
      if (!isPin) {
        const turned = Math.abs(((((between[2] - place.angle) % 360) + 540) % 360) - 180);
        assert(turned < 1, `${type}: mark ${mark} is turned ${turned.toFixed(2)} degrees too far at ${(turn * 360).toFixed(0)} degrees`);
      }
    });
  }
}

console.log("classroom loop motion ok");
