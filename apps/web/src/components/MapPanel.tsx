import { lazy, Suspense, useState } from "react";
import { TILES_URL } from "../config";
import type { Layer } from "../map/draw";
import { MapCanvas } from "../map/MapCanvas";
import { t } from "../strings";

const StreetMap = lazy(() => import("./StreetMap"));

interface Props {
  layers: Layer[];
  fitTo?: Layer[];
  label: string;
  height?: number;
}

/**
 * Points-only by default. A street map is offered only when this site has a
 * tile server configured, and loads only after the person agrees.
 */
export function MapPanel({ layers, fitTo, label, height = 320 }: Props) {
  const [mode, setMode] = useState<"points" | "asking" | "street">("points");
  return (
    <figure className="map-panel">
      {mode === "street" ? (
        <Suspense fallback={<MapCanvas layers={layers} fitTo={fitTo} label={label} height={height} />}>
          <StreetMap layers={layers} fitTo={fitTo} label={label} height={height} tilesUrl={TILES_URL} />
        </Suspense>
      ) : (
        <MapCanvas layers={layers} fitTo={fitTo} label={label} height={height} />
      )}
      <figcaption className="small muted">
        {mode === "street" ? t.map.credit : `${t.map.pointsOnly} ${t.map.outlineCredit}.`}
        {mode === "points" && TILES_URL && (
          <>
            {" "}
            <button type="button" className="link" onClick={() => setMode("asking")}>
              {t.map.streetMap}
            </button>
          </>
        )}
      </figcaption>
      {mode === "asking" && (
        <div className="consent" role="dialog" aria-modal="false" aria-labelledby="consent-text">
          <p id="consent-text">{t.map.streetConsent}</p>
          <div className="row">
            <button type="button" className="btn" onClick={() => setMode("street")}>
              {t.map.streetYes}
            </button>
            <button type="button" className="btn ghost" onClick={() => setMode("points")} autoFocus>
              {t.map.streetNo}
            </button>
          </div>
        </div>
      )}
    </figure>
  );
}
