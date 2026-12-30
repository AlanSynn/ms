import { strict as assert } from "node:assert";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { turnKeyframes } from "../components/ui/classroomLoopMotion";
import { MechanismDrawing } from "../components/ui/MechanismDrawing";
import type { MechanismType } from "../types";
import { defaultPhysicalKit } from "../utils/coordinates";
import { createMechanismFitContext, fitMechanismSimulationWithContext } from "../utils/mechanismPreview";
import { createDefaultMechanism } from "../utils/project";

// The example loop is played by the browser from keyframes. It has to show the mechanism as it is drawn.
const kit = defaultPhysicalKit();
/** The loop is about 1.7 times as large on the screen as in its drawing. */
const HALF_A_PIXEL = 0.3;

const numbers = (text: string) => Array.from(text.matchAll(/-?[\d.]+(?:e-?\d+)?/g), Number);

for (const type of ["4bar", "gear", "gear_linkage", "cam", "planetary_gear", "piston"] satisfies MechanismType[]) {
  const mechanism = createDefaultMechanism(type, `loop-${type}`);
  const context = createMechanismFitContext(mechanism, kit, 160, 96, 56);
  const simulationAt = (phase: number) => fitMechanismSimulationWithContext(mechanism, phase, context);
  const markup = (phase: number) => renderToStaticMarkup(createElement(MechanismDrawing, { mechanism, kit, simulation: simulationAt(phase) }));
  const marksIn = (text: string) => Array.from(text.matchAll(/<g data-part="([^"]*)" transform="([^"]*)"/g), ([, id, place]) => ({ id, place: numbers(place) }));
  const motion = turnKeyframes(mechanism, kit, simulationAt);

  const still = (text: string) => text.replace(/(<g data-part="[^"]*") transform="[^"]*"/g, "$1").replace(/\d+\.\d+/g, (n) => Number(n).toFixed(6));
  for (let sample = 0; sample < 90; sample += 1) {
    const turn = (sample + 0.5) / 90;
    const exact = markup(turn * Math.PI * 2);
    assert.equal(still(exact), still(markup(0)), `${type}: a turn changes places only, never a size`);
    for (const { id, place } of marksIn(exact)) {
      const frames = motion.get(id)!;
      const steps = frames.length - 1;
      const key = Math.floor(turn * steps);
      const [from, to] = [frames[key], frames[key + 1]].map((frame) => numbers(frame.transform));
      const [x, y, angle] = from.map((value, index) => value + (to[index] - value) * (turn * steps - key));
      const away = Math.hypot(x - place[0], y - place[1]);
      assert(away < HALF_A_PIXEL, `${type}: ${id} is ${away.toFixed(2)} from its place at ${(turn * 360).toFixed(0)} degrees`);
      const turned = Math.abs(((((angle - (place[2] ?? 0)) % 360) + 540) % 360) - 180);
      assert(turned < 1, `${type}: ${id} is turned ${turned.toFixed(2)} degrees too far at ${(turn * 360).toFixed(0)} degrees`);
    }
  }
}

console.log("classroom loop motion ok");
