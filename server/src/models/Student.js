import mongoose from "mongoose";

const studentSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
      required: true,
      index: true,
    },
    studentId: { type: String, required: true, trim: true, uppercase: true },
    fullName: { type: String, required: true, trim: true, maxlength: 120 },
    institutionalEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    },
    academicYear: { type: Number, required: true, min: 1, max: 10 },
    semester: { type: Number, required: true, min: 1, max: 20 },
    section: { type: String, required: true, trim: true, maxlength: 40 },
    enrollmentStatus: {
      type: String,
      enum: ["enrolled", "graduated", "suspended", "withdrawn"],
      default: "enrolled",
      required: true,
    },
    profileInfo: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ["active", "inactive"], default: "active", required: true },
    hasActiveMentor: { type: Boolean, default: false, select: false },
  },
  { timestamps: true },
);

studentSchema.index({ studentId: 1 }, { unique: true });
studentSchema.index({ institutionalEmail: 1 }, { unique: true });
studentSchema.index({ department: 1, enrollmentStatus: 1, academicYear: 1, section: 1 });

export default mongoose.model("Student", studentSchema);
