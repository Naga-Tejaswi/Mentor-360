import mongoose from "mongoose";

const previousPerformanceSchema = new mongoose.Schema(
  {
    internalMarks: { type: Number, min: 0 },
    maxMarks: { type: Number, min: 0 },
    assignmentsCompleted: { type: Number, min: 0 },
    assignmentsTotal: { type: Number, min: 0 },
  },
  { _id: false },
);

const academicRecordSchema = new mongoose.Schema(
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
    },
    semester: { type: Number, required: true, min: 1, max: 20 },
    internalMarks: { type: Number, min: 0 },
    maxMarks: { type: Number, min: 0 },
    assignmentsCompleted: { type: Number, min: 0 },
    assignmentsTotal: { type: Number, min: 0 },
    backlog: { type: Boolean },
    previousPerformance: { type: previousPerformanceSchema },
  },
  { timestamps: true },
);

academicRecordSchema.index(
  { student: 1, subject: 1, semester: 1 },
  { unique: true },
);

export default mongoose.model("AcademicRecord", academicRecordSchema);
