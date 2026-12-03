import { Link } from "react-router-dom";

export default function BrandLogo({ className = "", to = "/" }) {
  return (
    <Link
      aria-label="Mentor 360 home"
      className={`brand-logo ${className}`.trim()}
      to={to}
    >
      <img
        alt=""
        className="brand-logo-image"
        src="/images/mictech-logo.png"
      />
      <span className="brand-name">Mentor 360</span>
    </Link>
  );
}
