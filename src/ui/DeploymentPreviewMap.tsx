import type { FlankDeployment } from "../engine/campaignConvoy";
import { companyName, companyOfficer } from "./campaignDisplay";

const POSITIONS: Readonly<Record<string, { x: number; y: number; labelY: number }>> = {
  B5: { x: 58, y: 116, labelY: 26 },
  C3: { x: 136, y: 52, labelY: -22 },
  C5: { x: 136, y: 116, labelY: -21 },
  C7: { x: 136, y: 180, labelY: 27 },
  D5: { x: 214, y: 116, labelY: 26 },
  F3: { x: 306, y: 52, labelY: -18 },
  F7: { x: 306, y: 180, labelY: 26 },
  J5: { x: 446, y: 116, labelY: 34 },
};

function shortMapLabel(regimentId: string): string {
  const officer = companyOfficer(regimentId);
  const tag = officer ? (officer.isReplacement ? `${officer.shortName} (Repl.)` : officer.shortName) : null;
  switch (regimentId) {
    case "west-guard": return tag ? `West · ${tag}` : "West Guard";
    case "west-guard-replacement": return tag ? `West · ${tag}` : "West Guard (Repl.)";
    case "east-guard": return tag ? `East · ${tag}` : "East Guard";
    case "east-guard-replacement": return tag ? `East · ${tag}` : "East Guard (Repl.)";
    case "wand-battery": return tag ? `Battery · ${tag}` : "Wand Battery";
    case "wand-battery-replacement": return tag ? `Battery · ${tag}` : "Battery (Repl.)";
    case "relief-guard": return tag ? `Relief · ${tag}` : "Relief Guard";
    case "field-commander": return tag ? `Cmdr · ${tag}` : "Commander";
    default: return companyName(regimentId);
  }
}

export function DeploymentPreviewMap({ deployment }: { deployment: FlankDeployment }) {
  const escortStart = POSITIONS[deployment.escortDeployHex];
  const escortCross = POSITIONS[deployment.escortCrossingHex];
  const otherStart = POSITIONS[deployment.otherGuardDeployHex];
  const otherCross = POSITIONS[deployment.otherGuardCrossingHex];
  const fort = POSITIONS.J5;

  return (
    <div className="deployment-preview-wrap" data-testid="deployment-preview-map" data-flank={deployment.escortFlank}>
      <svg
        className="deployment-preview-svg"
        viewBox="0 0 510 232"
        role="img"
        aria-label={`Twin Fords deployment preview: ${companyName(deployment.escortRegimentId)} as convoy escort at ${deployment.escortDeployHex} toward ${deployment.escortCrossingHex}, ${companyName(deployment.otherGuardRegimentId)} opposite at ${deployment.otherGuardDeployHex}.`}
      >
        <defs>
          <linearGradient id="preview-valley" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#172420" />
            <stop offset="52%" stopColor="#1e2d24" />
            <stop offset="100%" stopColor="#28231a" />
          </linearGradient>
          <linearGradient id="preview-river" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1f6d73" />
            <stop offset="50%" stopColor="#298a90" />
            <stop offset="100%" stopColor="#1c5c63" />
          </linearGradient>
        </defs>

        <rect x="0" y="0" width="510" height="232" rx="8" fill="url(#preview-valley)" />
        {/* River band */}
        <path d="M290 0 Q302 58 294 116 T300 232 L322 232 Q314 174 320 116 T314 0 Z" fill="url(#preview-river)" opacity="0.88" />

        {/* Two stone bridges */}
        <rect x="286" y="42" width="40" height="20" rx="3" fill="#8b6e49" stroke="#f0d399" strokeWidth="1.2" />
        <text x="306" y="34" textAnchor="middle" className="preview-map-label">North Ford · F3</text>
        <rect x="286" y="170" width="40" height="20" rx="3" fill="#8b6e49" stroke="#f0d399" strokeWidth="1.2" />
        <text x="306" y="206" textAnchor="middle" className="preview-map-label">South Ford · F7</text>

        {/* East Fort */}
        <g transform={`translate(${fort.x} ${fort.y})`}>
          <polygon points="0,-18 16,-8 16,12 0,20 -16,12 -16,-8" fill="#6d2d1e" stroke="#f0b08a" strokeWidth="1.8" />
          <text y="34" textAnchor="middle" className="preview-map-label fort-label">East Fort · J5</text>
        </g>

        {/* Opposite guard route */}
        <line
          x1={otherStart.x + 15}
          y1={otherStart.y}
          x2={otherCross.x - 20}
          y2={otherCross.y}
          stroke="#77c6ea"
          strokeWidth="2"
          strokeDasharray="4 4"
          opacity="0.55"
        />

        {/* Convoy escort route */}
        <line
          x1={escortStart.x + 18}
          y1={escortStart.y}
          x2={escortCross.x - 22}
          y2={escortCross.y}
          stroke="#ffd87e"
          strokeWidth="3.2"
          strokeDasharray="6 4"
          className="preview-escort-line"
        />
        <polygon
          points={`${escortCross.x - 16},${escortCross.y} ${escortCross.x - 26},${escortCross.y - 6} ${escortCross.x - 26},${escortCross.y + 6}`}
          fill="#ffd87e"
        />
        <line
          x1={escortCross.x + 22}
          y1={escortCross.y}
          x2={fort.x - 22}
          y2={fort.y}
          stroke="#ffd87e"
          strokeWidth="1.6"
          strokeDasharray="3 5"
          opacity="0.55"
        />

        {/* Plot all five blue companies */}
        {deployment.companies.map((company) => {
          const pt = POSITIONS[company.deployHex];
          if (!pt) return null;
          const officer = companyOfficer(company.regimentId);
          return (
            <g
              key={company.unitId}
              transform={`translate(${pt.x} ${pt.y})`}
              data-preview-unit={company.unitId}
              data-preview-escort={String(company.isEscort)}
              data-preview-officer={officer?.officerId}
            >
              {company.isEscort && (
                <circle r="20" fill="#ffd87e22" stroke="#ffd87e" strokeWidth="1.8" strokeDasharray="4 2.5" />
              )}
              <circle
                r="13.5"
                fill={company.isEscort ? "#1d6a96" : "#154969"}
                stroke={company.isEscort ? "#ffe296" : "#77d5ff"}
                strokeWidth={company.isEscort ? "2.4" : "1.8"}
              />
              <text y="3.5" textAnchor="middle" className="preview-unit-code">{company.unitId}</text>
              <rect x="8" y="-16" width="18" height="13" rx="3.5" fill="#141a1b" stroke={company.isEscort ? "#ffe296" : "#77d5ff"} strokeWidth="1" />
              <text x="17" y="-6.5" textAnchor="middle" className="preview-unit-str">{company.strength}</text>
              <text
                y={pt.labelY}
                textAnchor="middle"
                className={`preview-unit-name${company.isEscort ? " is-escort" : ""}`}
              >
                {company.isEscort ? `★ ${shortMapLabel(company.regimentId)}` : shortMapLabel(company.regimentId)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
