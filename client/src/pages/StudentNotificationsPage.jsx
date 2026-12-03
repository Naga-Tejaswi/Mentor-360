import { useCallback, useEffect, useState } from "react";
import { Bell, CheckCheck, CircleCheck } from "lucide-react";
import { managementRequest } from "../api.js";

function dateLabel(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString();
}

export default function StudentNotificationsPage() {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const loadNotifications = useCallback(async () => {
    setError("");
    try {
      const result = await managementRequest("get", "/notifications", { limit: 100 });
      setNotifications(result.notifications ?? []);
      setUnreadCount(result.unreadCount ?? 0);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load your notifications.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  async function markRead(item) {
    setSaving(true);
    setError("");
    try {
      const result = await managementRequest("patch", `/notifications/${item.id}/read`, {});
      setNotifications((current) => current.map((notification) =>
        notification.id === item.id ? result.notification : notification));
      setUnreadCount((count) => Math.max(0, count - (item.readAt ? 0 : 1)));
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not update this notification.");
    } finally {
      setSaving(false);
    }
  }

  async function markAllRead() {
    setSaving(true);
    setError("");
    try {
      await managementRequest("patch", "/notifications/read-all", {});
      const now = new Date().toISOString();
      setNotifications((current) => current.map((item) => ({ ...item, readAt: item.readAt ?? now })));
      setUnreadCount(0);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not mark notifications as read.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="admin-page">
      <div className="admin-page-heading">
        <div>
          <div className="eyebrow eyebrow--muted">MY STUDENT PORTAL</div>
          <h1>Notifications</h1>
          <p>Mentoring meetings, follow-ups, and updates for your account.</p>
        </div>
        <button className="button button--secondary" disabled={saving || unreadCount === 0} onClick={markAllRead} type="button">
          <CheckCheck size={16} /> Mark all read
        </button>
      </div>
      {error && <div className="form-message form-message--error" role="alert">{error}</div>}
      {loading ? <div className="loading-panel" role="status">Loading notifications…</div> : notifications.length === 0 ? (
        <div className="empty-state"><Bell size={24} /><strong>You’re all caught up</strong><span>New updates will appear here.</span></div>
      ) : (
        <section aria-label="Your notifications" className="management-panel student-notifications-list">
          {notifications.map((item) => (
            <article className={`student-notification-row${item.readAt ? "" : " student-notification-row--unread"}`} key={item.id}>
              <span className="student-notification-icon">{item.readAt ? <CircleCheck size={18} /> : <Bell size={18} />}</span>
              <div className="student-notification-copy">
                <strong>{item.title}</strong>
                <p>{item.message}</p>
                <time dateTime={item.createdAt}>{dateLabel(item.createdAt)}</time>
              </div>
              {!item.readAt && <button className="text-link" disabled={saving} onClick={() => markRead(item)} type="button">Mark read</button>}
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
