import "dotenv/config";
import mongoose from "mongoose";
import AttendanceRecord from "../models/AttendanceRecord.js";

if (!process.env.MONGODB_URI) {
  throw new Error("MONGODB_URI is required to migrate attendance session codes.");
}

mongoose.set("autoIndex", false);

try {
  await mongoose.connect(process.env.MONGODB_URI);
  const collection = AttendanceRecord.collection;
  await collection.updateMany(
    { sessionCode: { $exists: false } },
    { $set: { sessionCode: "DEFAULT" } },
  );
  await collection.createIndex(
    { student: 1, subject: 1, sessionDate: 1, sessionCode: 1 },
    { unique: true },
  );

  const indexes = await collection.indexes();
  for (const index of indexes) {
    const keys = Object.keys(index.key ?? {});
    const isLegacyAttendanceIndex =
      index.unique === true &&
      keys.length === 3 &&
      index.key.student === 1 &&
      index.key.subject === 1 &&
      index.key.sessionDate === 1;
    if (isLegacyAttendanceIndex) await collection.dropIndex(index.name);
  }
  console.info("Attendance session-code migration completed.");
} finally {
  await mongoose.disconnect();
}
