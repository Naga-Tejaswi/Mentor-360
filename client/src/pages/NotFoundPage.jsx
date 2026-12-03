import { Link } from "react-router-dom";

export default function NotFoundPage() {
  return (
    <main className="portal-landing">
      <section className="management-panel">
        <div className="eyebrow eyebrow--muted">404 · PAGE NOT FOUND</div>
        <h1>This page is not available</h1>
        <p>The address may be incorrect, or the page may have moved.</p>
        <Link className="button button--primary" to="/">Back to home</Link>
      </section>
    </main>
  );
}
