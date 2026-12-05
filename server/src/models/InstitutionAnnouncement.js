import mongoose from "mongoose";

const institutionAnnouncementSchema = new mongoose.Schema(
  {
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, required: true, trim: true, maxlength: 3000 },
    audience: {
      type: String,
      enum: ["all", "students", "mentors", "hods"],
      default: "all",
      required: true,
    },
    publishedAt: { type: Date, required: true, default: Date.now },
    expiresAt: { type: Date, default: null },
    active: { type: Boolean, default: true, required: true },
  },
  { timestamps: true },
);

institutionAnnouncementSchema.index({ active: 1, publishedAt: -1 });

export default mongoose.model("InstitutionAnnouncement", institutionAnnouncementSchema);
