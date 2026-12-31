import { Shell, mount } from "./Shell";
import { site } from "../strings/site";

const s = site.notFound;

/** Served by Cloudflare for any address that doesn't exist, with status 404. */
function NotFound() {
  return (
    <Shell here={null}>
      <section className="hero" aria-labelledby="page-title">
        <p className="kicker">{s.title}</p>
        <h1 id="page-title">{s.headline}</h1>
        <p className="lede">{s.lede}</p>
        <p className="row">
          <a className="btn" href="/">
            {s.home}
          </a>
          <a className="btn ghost" href="/business/">
            {s.business}
          </a>
        </p>
      </section>
    </Shell>
  );
}

mount(<NotFound />);
