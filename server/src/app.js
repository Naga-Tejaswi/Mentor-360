
import cors from "cors";
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import mongoose from "mongoose";
import authRoutes from "./routes/auth.js";
import resourceRoutes from "./routes/resources.js";
import managementRoutes from "./routes/management.js";
import profileRoutes from "./routes/profiles.js";
import academicRecordRoutes from "./routes/academicRecords.js";
import supportRoutes from "./routes/support.js";
import feedbackRoutes from "./routes/feedback.js";
import supportRiskRoutes from "./routes/supportRisk.js";
import leadershipDashboardRoutes from "./routes/leadershipDashboard.js";
import reportRoutes from "./routes/reports.js";
import studentPortalRoutes from "./routes/studentPortal.js";
import departmentAdministrationRoutes from "./routes/departmentAdministration.js";

const app = express();
export function getAllowedOrigins(environment = process.env) {
  const configuredOrigins = (environment.CORS_ORIGIN || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const developmentOrigins = environment.NODE_ENV === "development"
    ? ["http://localhost:5173", "http://127.0.0.1:5175"]
    : [];
  return [...new Set([...configuredOrigins, ...developmentOrigins])];
}

const allowedOrigins = getAllowedOrigins();

export function isTransactionUnsupportedError(error) {
  return error?.code === 20 &&
    error?.codeName === "IllegalOperation" &&
    /Transaction numbers are only allowed on a replica set member or mongos/.test(
      error.message ?? "",
    );
}

app.disable("x-powered-by");
app.use(helmet());
app.use(
  cors({
    credentials: true,
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      const error = new Error(`Origin ${origin} is not allowed by CORS.`);
      error.status = 403;
      callback(error);
    },
  }),
);
app.use(morgan("dev"));
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.get("/api/health", (_request, response) => {
  const connected = mongoose.connection.readyState === 1;
  const status = connected ? "ok" : "degraded";

  response.status(connected ? 200 : 503).json({
    status,
    api: {
      status: "ok",
    },
    database: {
      status: connected ? "connected" : "disconnected",
      connected,
    },
    timestamp: new Date().toISOString(),
  });
});

app.use("/api/auth", authRoutes);
app.use("/api", studentPortalRoutes);
app.use("/api", departmentAdministrationRoutes);
app.use("/api", academicRecordRoutes);
app.use("/api", supportRoutes);
app.use("/api", feedbackRoutes);
app.use("/api", supportRiskRoutes);
app.use("/api", leadershipDashboardRoutes);
app.use("/api", reportRoutes);
app.use("/api", profileRoutes);
app.use("/api", resourceRoutes);
app.use("/api", managementRoutes);

app.use((_request, response) => {
  response.status(404).json({
    status: "error",
    message: "Route not found.",
  });
});

app.use((error, _request, response, _next) => {
  const transactionUnsupported = isTransactionUnsupportedError(error);
  const status = transactionUnsupported
    ? 503
    : error.code === 11000
      ? 409
      : error.name === "ValidationError" || error.name === "CastError"
        ? 400
        : Number.isInteger(error.status)
          ? error.status
          : 500;

  if (status >= 500) {
    console.error(error);
  }

  response.status(status).json({
    status: "error",
    message: transactionUnsupported
      ? "This operation requires MongoDB transactions; connect to a replica set or mongos."
      : status >= 500
        ? "An unexpected server error occurred."
        : error.code === 11000
          ? "A record with this unique value already exists."
          : error.message,
  });
});

export default app;
