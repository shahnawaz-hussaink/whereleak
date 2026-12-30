import { useEffect, useState } from "react";
import { t } from "../strings";

type Theme = "light" | "dark";

function initialTheme(): Theme {
  const saved = localStorage.getItem("whereleak-theme");
  if (saved === "light" || saved === "dark") return saved;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function Header() {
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
