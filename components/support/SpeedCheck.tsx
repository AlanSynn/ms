import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import { checkSpeed, keepApart, type SpeedReport } from "../../runtime/speedCheck";

const openMotionCraft = () => location.assign(location.pathname);

const asText = ({ rows, device }: SpeedReport) =>
  [device, ...rows.map(({ what, here, good, slow }) => `${what}: ${here} (${good})${slow ? " slow" : ""}`)].join("\n");

const Results = ({ report }: { report: SpeedReport }) => {
  const [copied, setCopied] = useState(false);
  return (
    <div className="modal-backdrop">
      <section className="modal-sheet" style={{ width: "min(100%, 34rem)" }} role="dialog" aria-modal="true" aria-label="Speed check" data-testid="speed-check-results">
        <h3>Speed check</h3>
        <table className="w-full mt-4 text-sm" style={{ borderCollapse: "collapse", fontVariantNumeric: "tabular-nums" }}>
          <thead><tr className="text-left text-slate-600"><th /><th>Here</th><th>Good</th></tr></thead>
          <tbody>
            {report.rows.map(({ what, here, good, slow }) => (
              <tr key={what} style={{ borderTop: "1px solid var(--ms-line)" }}>
                <th scope="row" className="text-left font-normal py-2">{what}</th>
                <td className="font-bold" style={slow ? { color: "var(--ms-warn)" } : undefined}>{here}{slow && ", slow"}</td>
                <td className="text-slate-600">{good}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-4 text-xs text-slate-600">{report.device}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={openMotionCraft}>Open MotionCraft</button>
          <button type="button" className="btn-secondary" onClick={() => location.reload()}>Run again</button>
          <button type="button" className="btn-primary" autoFocus onClick={() => void navigator.clipboard.writeText(asText(report)).then(() => setCopied(true))}>
            {copied ? "Copied" : "Copy results"}
          </button>
        </div>
      </section>
    </div>
  );
};

/** Lies over the app while that runs by itself, so that no finger gets in between. */
const SpeedCheck = () => {
  const [doing, setDoing] = useState("Starting");
  const [report, setReport] = useState<SpeedReport>();
  const [problem, setProblem] = useState<string>();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const hidden = () => { if (document.hidden) setProblem("Keep this page in front while it runs."); };
    document.addEventListener("visibilitychange", hidden);
    checkSpeed(setDoing).then(setReport, (error: Error) => setProblem(error.message))
      .finally(() => document.removeEventListener("visibilitychange", hidden));
  }, []);
  if (report && !problem) return <Results report={report} />;
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 200 }}>
      <div className="modal-sheet flex items-center gap-4" role="status" data-testid="speed-check-progress"
        style={{ position: "absolute", left: "50%", bottom: "1rem", transform: "translateX(-50%)", width: "auto", padding: "1rem", whiteSpace: "nowrap" }}>
        <strong>{problem ?? `Speed check: ${doing}`}</strong>
        {problem && <button type="button" className="btn-primary" onClick={() => location.reload()}>Run again</button>}
        <button type="button" className="btn-secondary" onClick={openMotionCraft}>{problem ? "Open MotionCraft" : "Stop"}</button>
      </div>
    </div>
  );
};

/** Before the app starts (index.tsx). */
export const startSpeedCheck = () => {
  keepApart();
  createRoot(document.body.appendChild(document.createElement("div"))).render(<SpeedCheck />);
};
