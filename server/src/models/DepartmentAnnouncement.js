import mongoose from "mongoose";

const departmentAnnouncementSchema = new mongoose.Schema(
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
    audience: {
      type: String,
      enum: ["students", "mentors", "all"],
      default: "all",
      required: true,
    },
    publishedAt: { type: Date, required: true, default: Date.now },
    expiresAt: { type: Date, default: null },
    active: { type: Boolean, default: true, required: true },
  },
  { timestamps: true },
);

departmentAnnouncementSchema.index({ department: 1, active: 1, publishedAt: -1 });

export default mongoose.model("DepartmentAnnouncement", departmentAnnouncementSchema);
