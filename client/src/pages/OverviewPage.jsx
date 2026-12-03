import {
  ArrowUpRight,
  Check,
  Database,
  HeartHandshake,
  Layers3,
  Server,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

const foundations = [
  {
    icon: Server,
    title: "Express API",
    description: "A modular API with health checks and consistent error responses.",
    tag: "READY TO RUN",
    tone: "blue",
  },
  {
    icon: Database,
    title: "MongoDB connection",
    description: "Database status is reported honestly; credentials stay in your environment.",
    tag: "CONFIGURABLE",
    tone: "violet",
  },
  {
    icon: ShieldCheck,
    title: "Responsive workspace",
    description: "Accessible navigation, reusable layout, and light and dark themes.",
    tag: "INCLUDED",
    tone: "green",
  },
];

const plannedModules = [
  { title: "Mentor relationships", icon: HeartHandshake },
  { title: "Student wellbeing", icon: Sparkles },
  { title: "Check-ins & support", icon: Layers3 },
];

export default function OverviewPage() {
  return (
    <div className="overview-page">
      <section aria-labelledby="welcome-heading" className="welcome-banner">
        <div className="welcome-copy">
          <div className="eyebrow"><span /> YOUR STUDENT SUPPORT WORKSPACE</div>
          <h1 id="welcome-heading">A stronger support system<br className="desktop-break" /> starts with a clear foundation.</h1>
          <p>
            A thoughtful place to build mentor connections and support every
            student&apos;s journey.
          </p>
          <a className="welcome-link" href="#foundation">
            Explore your foundation <ArrowUpRight aria-hidden="true" size={16} />
          </a>
        </div>
        <div aria-hidden="true" className="welcome-art">
          <div className="art-orbit art-orbit--outer" />
          <div className="art-orbit art-orbit--inner" />
          <div className="art-center">
            <HeartHandshake size={38} strokeWidth={1.4} />
          </div>
          <span className="art-spark art-spark--one">✦</span>
          <span className="art-spark art-spark--two">✳</span>
          <span className="art-spark art-spark--three">·</span>
          <span className="art-node art-node--one" />
          <span className="art-node art-node--two" />
          <span className="art-node art-node--three" />
        </div>
        <div aria-hidden="true" className="banner-decoration banner-decoration--one" />
        <div aria-hidden="true" className="banner-decoration banner-decoration--two" />
      </section>

      <section aria-labelledby="foundation-heading" className="foundation-section" id="foundation">
        <div className="section-heading">
          <div>
            <div className="eyebrow eyebrow--muted">PHASE 1</div>
            <h2 id="foundation-heading">Your foundation</h2>
            <p>The essentials are in place to begin configuring your workspace.</p>
          </div>
          <span className="phase-badge"><Check aria-hidden="true" size={14} /> PROJECT SETUP</span>
        </div>

        <div className="foundation-grid">
          {foundations.map(({ icon: Icon, title, description, tag, tone }) => (
            <article className="foundation-card" key={title}>
              <div className={`foundation-icon foundation-icon--${tone}`}>
                <Icon aria-hidden="true" size={20} strokeWidth={1.8} />
              </div>
              <span className="foundation-tag">{tag}</span>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="next-heading" className="next-section">
        <div className="next-heading">
          <div>
            <div className="eyebrow eyebrow--muted">COMING IN FUTURE PHASES</div>
            <h2 id="next-heading">Designed to grow with you</h2>
          </div>
          <span className="planned-label">PLANNED</span>
        </div>
        <div className="planned-grid">
          {plannedModules.map(({ title, icon: Icon }) => (
            <div className="planned-item" key={title}>
              <span className="planned-icon"><Icon aria-hidden="true" size={18} /></span>
              <span>{title}</span>
              <span aria-hidden="true" className="planned-arrow">↗</span>
            </div>
          ))}
        </div>
      </section>

      <footer className="page-footer">
        <span>MENTOR 360 · PHASE 1 FOUNDATION</span>
        <span>Built for student support, with care.</span>
      </footer>
    </div>
  );
}
