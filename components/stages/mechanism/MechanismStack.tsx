import { Fragment } from "react";
import type { MechanismConfig, PhysicalKitSettings } from "../../../types";
import { mechanismParts, partLayers, partLines } from "../../../utils/mechanismParts";

/** The links and gears of a mechanism from the board to the front, then how many pins and small parts hold them. */
export const MechanismStack = ({ mechanism, physicalKit, turnedMm }: { mechanism: MechanismConfig; physicalKit: PhysicalKitSettings; turnedMm?: number }) => {
  const parts = mechanismParts(mechanism, physicalKit, turnedMm);
  const plates = partLayers(parts).flat();
  const plateIds = plates.map(({ id }) => id);
  return (
    <div className="mechanism-stack">
      <dl>
        {plates.map(({ id, label, name }) => (
          <Fragment key={id}>
            <dt>{label}</dt>
            <dd>{name}</dd>
          </Fragment>
        ))}
      </dl>
      {partLines(parts)
        .filter(({ partIds = [] }) => !partIds.some((id) => plateIds.includes(id)))
        .map(({ name, quantity }) => <div key={name}>{`${quantity} × ${name}`}</div>)}
    </div>
  );
};
