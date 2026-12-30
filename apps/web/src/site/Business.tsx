import { Shell, mount } from "./Shell";
import { site } from "../strings/site";
import sampleUrl from "../../../../packages/sample/fixtures/sample-company-20-users.csv?url";

const s = site.business;

function Business() {
  return (
    <Shell here="business">
      <section className="hero" aria-labelledby="page-title">
        <p className="kicker">{s.title}</p>
        <h1 id="page-title">{s.headline}</h1>
        <p className="lede">{s.lede}</p>
        <div className="row">
          <a className="btn primary" href="/book/">
            {site.bookCta}
          </a>
          <a className="btn ghost" href="/pricing/">
            {site.pricingCta}
          </a>
        </div>
      </section>

      <section aria-labelledby="what">
        <h2 id="what">{s.whatTitle}</h2>
        <ul className="ticks-list">
          {s.what.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="how">
        <h2 id="how">{s.howTitle}</h2>
        <ol className="steps">
          {s.how.map(([title, body]) => (
            <li key={title}>
              <h3>{title}</h3>
              <p>{body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="why">
        <h2 id="why">{s.whyTitle}</h2>
        {s.why.map((w) => (
          <blockquote key={w.href} className="evidence">
            <p>{w.text}</p>
            <footer>
              <a href={w.href} rel="noreferrer" target="_blank">
                {w.source}
              </a>
            </footer>
          </blockquote>
        ))}
      </section>

      <section aria-labelledby="for">
        <h2 id="for">{s.forTitle}</h2>
        <ul className="chips">
          {s.forList.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="try">
        <h2 id="try">{s.tryTitle}</h2>
        <p>{s.try}</p>
        <div className="row">
          <a className="btn" href={sampleUrl} download="sample-company-20-users.csv">
            {s.trySample}
          </a>
          <a className="btn ghost" href="/">
            {s.tryChecker}
          </a>
        </div>
      </section>

      <section aria-labelledby="limits">
        <h2 id="limits">{s.limitsTitle}</h2>
        <ul>
          {s.limits.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </section>
    </Shell>
  );
}

mount(<Business />);
