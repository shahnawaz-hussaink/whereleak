import { Shell, mount } from "./Shell";
import { site } from "../strings/site";

const s = site.pricing;

function Pricing() {
  return (
    <Shell here="pricing">
      <section className="hero" aria-labelledby="page-title">
        <p className="kicker">{s.title}</p>
        <h1 id="page-title">{s.headline}</h1>
        <p className="lede">{s.lede}</p>
      </section>

      <section aria-label={s.title}>
        <ul className="plans">
          {s.plans.map((p) => (
            <li key={p.name} className={`plan ${p.cta ? "" : "later"}`}>
              <h2>{p.name}</h2>
              <p className="price">
                <strong>{p.price}</strong> <span className="muted">{p.per}</span>
              </p>
              <p className="status">{p.status}</p>
              <ul>
                {p.points.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
              <p className="small">{p.note}</p>
              {p.cta && (
                <a className="btn primary" href={p.cta.href}>
                  {p.cta.label}
                </a>
              )}
            </li>
          ))}
        </ul>
        <p className="small muted">{s.currency}</p>
      </section>

      <section aria-labelledby="faq">
        <h2 id="faq">{s.faqTitle}</h2>
        {s.faq.map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </section>
    </Shell>
  );
}

mount(<Pricing />);
