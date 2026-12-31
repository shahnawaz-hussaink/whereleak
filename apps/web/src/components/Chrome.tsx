import { useEffect, useState } from "react";
import { t } from "../strings";

type Theme = "light" | "dark";

function initialTheme(): Theme {
  const saved = localStorage.getItem("whereleak-theme");
  if (saved === "light" || saved === "dark") return saved;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export type Here = "check" | "business" | "pricing" | "book";

const NAV: { id: Here; href: string; label: () => string }[] = [
  { id: "check", href: "/", label: () => t.nav.check },
  { id: "business", href: "/business/", label: () => t.nav.business },
  { id: "pricing", href: "/pricing/", label: () => t.nav.pricing },
];

/** `here` marks the current page in the menu; null (the 404 page) marks none. */
export function Header({ here = "check" }: { here?: Here | null }) {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  const next = theme === "dark" ? "light" : "dark";
  return (
    <header className="masthead">
      <a href="/" className="wordmark" aria-label="whereleak home">
        where<span className="leak">leak</span>
      </a>
      <p className="tagline">{t.tagline}</p>
      <nav className="site-nav" aria-label={t.nav.label}>
        <ul>
          {NAV.map((n) => (
            <li key={n.id}>
              <a href={n.href} aria-current={n.id === here ? "page" : undefined}>
                {n.label()}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <button
        type="button"
        className="btn ghost theme"
        onClick={() => {
          setTheme(next);
          localStorage.setItem("whereleak-theme", next);
        }}
        aria-label={next === "dark" ? t.theme.toDark : t.theme.toLight}
      >
        {theme === "dark" ? "☀" : "☾"}
      </button>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <p>
        <strong>{t.footer.private}</strong>
      </p>
      <p>{t.footer.own}</p>
      <p>{t.footer.legal}</p>
      <p>
        <a href="https://github.com/shahnawaz-hussaink/whereleak" rel="noreferrer">
          {t.footer.source}
        </a>
      </p>
    </footer>
  );
}
