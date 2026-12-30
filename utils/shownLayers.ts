/** Everything that Show under a canvas can show or hide, in the order of the list and with the word on it. */
export const LAYERS = {
  grid: 'Grid',
  character: 'Character',
  joints: 'Joints',
  yourPath: 'Your path',
  mechanismPath: 'Mechanism path',
  speed: 'Speed arrow',
  push: 'Push arrow',
} as const;
/** The ones that a question can name and Find a feature can show. */
export const LAYER_FEATURES = { mechanismPath: 'foundry.mechPath', speed: 'foundry.speed', push: 'foundry.push' } as const;

export type LayerId = keyof typeof LAYERS;
export type ShownLayers = Readonly<Record<LayerId, boolean>>;

/** The arrows are for looking closer. The rest is the work. */
export const OPENING_LAYERS: ShownLayers = {
  grid: true, character: true, joints: true, yourPath: true, mechanismPath: true, speed: false, push: false,
};
