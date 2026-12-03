import mongoose from "mongoose";

const facultySchema = new mongoose.Schema(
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
    facultyId: { type: String, required: true, trim: true, uppercase: true },
    designation: { type: String, required: true, trim: true, maxlength: 120 },
    mentorAvailability: { type: Boolean, default: true, required: true },
    maxMenteeCapacity: { type: Number, min: 0, required: true, default: 0 },
    assignedMenteeCount: { type: Number, min: 0, required: true, default: 0 },
    status: { type: String, enum: ["active", "inactive"], default: "active", required: true },
  },
  { timestamps: true },
);

facultySchema.index({ facultyId: 1 }, { unique: true });
facultySchema.index({ department: 1, status: 1 });

export default mongoose.model("Faculty", facultySchema);
