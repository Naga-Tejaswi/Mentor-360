import mongoose from "mongoose";

const studentAcademicSummarySchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      unique: true,
    },
    backlogCount: { type: Number, min: 0 },
  },
  { timestamps: true },
);

export default mongoose.model("StudentAcademicSummary", studentAcademicSummarySchema);
