import mongoose from "mongoose";

const attendanceRecordSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },
    subject: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Subject",
      required: true,
      index: true,
    },
    sessionDate: { type: Date, required: true },
    sessionCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 40,
      default: "DEFAULT",
    },
    attended: { type: Boolean, required: true },
    recorder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true },
);

attendanceRecordSchema.index(
  { student: 1, subject: 1, sessionDate: 1, sessionCode: 1 },
  { unique: true },
);

export default mongoose.model("AttendanceRecord", attendanceRecordSchema);
