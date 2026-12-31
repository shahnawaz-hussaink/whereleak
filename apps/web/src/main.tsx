import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { MapChoiceProvider } from "./components/mapChoice";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MapChoiceProvider>
      <App />
    </MapChoiceProvider>
  </StrictMode>,
);
