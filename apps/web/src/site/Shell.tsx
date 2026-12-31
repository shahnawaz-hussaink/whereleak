import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Footer, Header, type Here } from "../components/Chrome";
import { site } from "../strings/site";
import "../styles.css";

/** The frame every company page shares with the checker: header, main, lawyer note, footer. */
export function Shell({ here, children }: { here: Here | null; children: ReactNode }) {
  return (
    <>
      <a href="#main" className="skip">
        Skip to content
      </a>
      <Header here={here} />
      <main id="main" className="page">
        {children}
        <p className="note warn small lawyer">{site.lawyer}</p>
      </main>
      <Footer />
    </>
  );
}

export function mount(node: ReactNode): void {
  createRoot(document.getElementById("root")!).render(<StrictMode>{node}</StrictMode>);
}
