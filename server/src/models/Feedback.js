import mongoose from "mongoose";

export const FEEDBACK_CATEGORIES = Object.freeze([
  "Academic Support",
  "Communication",
  "Availability",
  "Serious Concern",
  "Other",
]);

export const FEEDBACK_STATUSES = Object.freeze([
  "Submitted",
  "Open",
  "In Review",
  "Resolved",
  "Dismissed",
]);

const feedbackSchema = new mongoose.Schema(
  {
    submitter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      select: false,
    },
    mentor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      select: false,
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
      required: true,
      select: false,
    },
    category: {
      type: String,
      enum: FEEDBACK_CATEGORIES,
      required: true,
    },
    ratings: {
      communication: { type: Number, min: 1, max: 5, required: true },
      mentorAvailability: { type: Number, min: 1, max: 5, required: true },
      academicGuidance: { type: Number, min: 1, max: 5, required: true },
      concernResolution: { type: Number, min: 1, max: 5, required: true },
    },
    confidentialComment: {
      type: String,
      trim: true,
      maxlength: 3000,
      default: "",
      select: false,
    },
    academicYear: {
      type: String,
      required: true,
      trim: true,
      match: /^\d{4}-\d{4}$/,
    },
    semester: { type: String, required: true, trim: true, maxlength: 40 },
    submittedAt: { type: Date, required: true, default: Date.now },
    status: {
      type: String,
      enum: FEEDBACK_STATUSES,
      required: true,
      default: "Submitted",
    },
    reviewHistory: [{
      actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
      action: { type: String, enum: ["In Review", "Resolved", "Dismissed"], required: true },
      at: { type: Date, required: true, default: Date.now },
    }],
  },
  { timestamps: true },
);

feedbackSchema.index(
  { submitter: 1, mentor: 1, academicYear: 1, semester: 1 },
  { unique: true },
);
feedbackSchema.index({ department: 1, submittedAt: -1 });
feedbackSchema.index({ category: 1, status: 1, submittedAt: -1 });

export default mongoose.model("Feedback", feedbackSchema);
