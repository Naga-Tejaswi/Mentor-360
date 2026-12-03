import mongoose from "mongoose";

const semesterResultSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },
    semester: { type: Number, required: true, min: 1, max: 20 },
    academicYear: { type: Number, required: true, min: 1, max: 10 },
    percentage: { type: Number, min: 0, max: 100 },
    result: { type: String, trim: true, maxlength: 40 },
    sgpa: { type: Number, min: 0, max: 10 },
    cgpa: { type: Number, min: 0, max: 10 },
    remarks: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true },
);

semesterResultSchema.index(
  { student: 1, academicYear: 1, semester: 1 },
  { unique: true },
);

export default mongoose.model("SemesterResult", semesterResultSchema);
