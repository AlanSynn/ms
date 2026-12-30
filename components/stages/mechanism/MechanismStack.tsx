import { Fragment } from "react";
import type { MechanismConfig, PhysicalKitSettings } from "../../../types";
import { mechanismParts, partLayers, partLines } from "../../../utils/mechanismParts";

/** The links and gears of a mechanism from the board to the front, then how many pins and small parts hold them. */
export const MechanismStack = ({ mechanism, physicalKit }: { mechanism: MechanismConfig; physicalKit: PhysicalKitSettings }) => {
  const parts = mechanismParts(mechanism, physicalKit);
  const plates = partLayers(parts).flat();
  const plateIds = plates.map(({ id }) => id);
  const lines = [
    ...plates.map(({ id, label, name }) => ({ key: id, label, name })),
    ...partLines(parts)
      .filter(({ partIds = [] }) => !partIds.some((id) => plateIds.includes(id)))
      .map(({ name, quantity }) => ({ key: name, label: `${quantity} ×`, name })),
  ];
  return (
    <dl className="mechanism-stack">
      {lines.map(({ key, label, name }) => (
        <Fragment key={key}>
          <dt>{label}</dt>
          <dd>{name}</dd>
        </Fragment>
      ))}
    </dl>
  );
};
