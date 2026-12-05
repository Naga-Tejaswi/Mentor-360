import mongoose from "mongoose";

const departmentObservationSchema = new mongoose.Schema(
  {
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
      required: true,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, required: true, trim: true, maxlength: 3000 },
  },
  { timestamps: true },
);

departmentObservationSchema.index({ department: 1, createdAt: -1 });

export default mongoose.model("DepartmentObservation", departmentObservationSchema);
