/**
 * One street-map choice for the whole page. Agreeing on any map switches
 * every map to streets; "Back to points only" on any map switches them all
 * back. Until then nothing is downloaded for any map.
 */
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

export type MapMode = "points" | "street";

export interface MapChoice {
  mode: MapMode;
  /** The map whose consent question is open, if any. */
  asking: string | null;
  ask: (mapId: string) => void;
  choose: (mode: MapMode) => void;
}

const Ctx = createContext<MapChoice | null>(null);

export function MapChoiceProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<MapMode>("points");
  const [asking, setAsking] = useState<string | null>(null);
  const value = useMemo<MapChoice>(
    () => ({
      mode,
      asking,
      ask: (id) => setAsking(id),
      choose: (m) => {
        setMode(m);
        setAsking(null);
      },
    }),
    [mode, asking],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The page's choice. Outside a provider, maps stay points-only and offer no street map. */
export function useMapChoice(): MapChoice | null {
  return useContext(Ctx);
}
