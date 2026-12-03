import { useEffect, useState } from "react";
import { Activity } from "lucide-react";
import { getHealth } from "../api.js";

export default function HealthStatus() {
  const [health, setHealth] = useState(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let active = true;

    getHealth()
      .then((result) => {
        if (active) setHealth(result);
      })
      .catch(() => {
        if (active) setUnavailable(true);
      });

    return () => {
      active = false;
    };
  }, []);

  const apiConnected = health?.api?.status === "ok";
  const databaseConnected = health?.database?.connected === true;
  const label = unavailable
    ? "API unavailable"
    : !health
      ? "Checking services"
      : databaseConnected
        ? "All systems operational"
        : "Database disconnected";

  return (
    <div
      aria-label={`Service status: ${label}`}
      className={`health-indicator${unavailable ? " health-indicator--error" : ""}`}
      title={
        health
          ? `API ${health.api.status} · Database ${health.database.status}`
          : label
      }
      role="status"
    >
      <span
        className={`health-dot${apiConnected && databaseConnected ? " health-dot--ready" : ""}`}
      />
      <Activity aria-hidden="true" className="health-icon" size={16} />
      <span className="health-label">{label}</span>
    </div>
  );
}
