import mongoose from "mongoose";

const academicSettingsSchema = new mongoose.Schema(
  {
    academicYear: {
      type: String,
      required: true,
      trim: true,
      match: /^\d{4}-\d{4}$/,
    },
    semester: {
      type: String,
      required: true,
      trim: true,
      maxlength: 40,
    },
    enrollmentStatus: {
      type: String,
      enum: ["open", "closed"],
      default: "open",
      required: true,
    },
    minimumAttendancePercentage: {
      type: Number,
      min: 1,
      max: 100,
      default: null,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true },
);

export default mongoose.model("AcademicSettings", academicSettingsSchema);
