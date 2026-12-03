import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export default function AttendanceTrendChart({ data, dataLabel = "Attendance percentage" }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data}>
        <CartesianGrid strokeDasharray="3 3" />
        <XAxis dataKey="date" />
        <YAxis domain={[0, 100]} tickFormatter={(value) => `${value}%`} />
        <Tooltip formatter={(value) => [`${value}%`, dataLabel]} />
        <Line dataKey="attended" name={dataLabel} stroke="var(--primary)" strokeWidth={2} dot />
      </LineChart>
    </ResponsiveContainer>
  );
}
