import "dotenv/config";
import mongoose from "mongoose";
import app from "./app.js";
import { connectDatabase } from "./config/database.js";

const port = Number.parseInt(process.env.PORT || "5000", 10);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid TCP port between 1 and 65535.");
}

const server = app.listen(port, () => {
  console.info(`API server listening on http://localhost:${port}`);
});

try {
  await connectDatabase();
} catch (error) {
  console.error("MongoDB connection failed; the API will report degraded health.", error);
}

async function shutdown(signal) {
  console.info(`${signal} received; shutting down.`);
  server.close(async (error) => {
    if (error) {
      console.error("Failed to close the HTTP server cleanly.", error);
      process.exitCode = 1;
    }

    await mongoose.disconnect();
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
