import { lazy, Suspense, useEffect, useId, useRef } from "react";
import { TILES_URL } from "../config";
import type { Layer } from "../map/draw";
import { MapCanvas } from "../map/MapCanvas";
import { t } from "../strings";
import { useMapChoice } from "./mapChoice";

const StreetMap = lazy(() => import("./StreetMap"));

interface Props {
  layers: Layer[];
  fitTo?: Layer[];
  label: string;
  height?: number;
  minSpanM?: number;
  /** Glide between views (the narrowing replay). */
  animate?: boolean;
  /** Leave out the points-only explanation (shown once, on the report's map). */
  compact?: boolean;
}

/**
 * Points-only by default. A street map is offered only when this site has its
 * own tile file configured, and loads only after the person agrees. The
 * choice applies to every map on the page.
 */
export function MapPanel({ layers, fitTo, label, height = 320, minSpanM, animate = false, compact = false }: Props) {
  const id = useId();
  const choice = useMapChoice();
  const toggle = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  const offer = !!TILES_URL && choice !== null;
  const street = offer && choice.mode === "street";
  const asking = offer && !street && choice.asking === id;
  const points = <MapCanvas layers={layers} fitTo={fitTo} label={label} height={height} minSpanM={minSpanM} animate={animate} />;
  // On a street map the OpenStreetMap credit is drawn inside the map itself.
  // After answering the question, put focus back on this map's own toggle, not on the page.
  useEffect(() => {
    if (refocus.current && !asking) {
      refocus.current = false;
      toggle.current?.focus();
    }
  });
  const answer = (mode: "points" | "street") => {
    refocus.current = true;
    choice?.choose(mode);
  };

  const caption = street || compact ? "" : `${t.map.pointsOnly} ${t.map.outlineCredit}.`;

  return (
    <figure className="map-panel">
      {street ? (
        <Suspense fallback={points}>
          <StreetMap layers={layers} fitTo={fitTo} label={label} height={height} minSpanM={minSpanM} animate={animate} tilesUrl={TILES_URL} />
        </Suspense>
      ) : (
        points
      )}
      {(caption || (offer && !asking)) && (
        <figcaption className="small muted">
          {caption}
          {offer && !asking && (
            <>
              {caption && " "}
              <button ref={toggle} type="button" className="link" onClick={() => (street ? choice.choose("points") : choice.ask(id))}>
                {street ? t.map.pointsAgain : t.map.streetMap}
              </button>
            </>
          )}
        </figcaption>
      )}
      {asking && (
        <div
          className="consent"
          role="dialog"
          aria-modal="false"
          aria-labelledby={`${id}-consent`}
          onKeyDown={(e) => {
            if (e.key === "Escape") answer("points");
          }}
        >
          <p id={`${id}-consent`}>{t.map.streetConsent}</p>
          <div className="row">
            <button type="button" className="btn" onClick={() => answer("street")}>
              {t.map.streetYes}
            </button>
            <button type="button" className="btn ghost" onClick={() => answer("points")} autoFocus>
              {t.map.streetNo}
            </button>
          </div>
        </div>
      )}
    </figure>
  );
}
