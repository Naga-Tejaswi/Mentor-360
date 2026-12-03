import mongoose from "mongoose";

const thresholdSchema = new mongoose.Schema(
  {
    minimum: { type: Number, required: true },
    points: { type: Number, min: 0, required: true },
  },
  { _id: false },
);

const factorSchema = new mongoose.Schema(
  {
    component: {
      type: String,
      enum: ["attendance", "internalAssessment", "assignment", "backlog"],
      required: true,
    },
    label: { type: String, required: true },
    value: { type: Number, default: null },
    unit: { type: String, default: "" },
    points: { type: Number, min: 0, default: null },
    maximumPoints: { type: Number, min: 0, default: null },
    thresholds: { type: [thresholdSchema], default: [] },
    dataStatus: {
      type: String,
      enum: ["available", "missing", "incomplete"],
      default: "missing",
      required: true,
    },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
    whyItMatters: { type: String, default: "", maxlength: 300 },
    missingReason: { type: String, default: "", maxlength: 300 },
    correctionRoles: { type: String, default: "", maxlength: 200 },
    explanation: { type: String, required: true, maxlength: 300 },
    suggestions: [{ type: String, maxlength: 200 }],
  },
  { _id: false },
);

const supportRiskAssessmentSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      unique: true,
    },
    score: { type: Number, min: 0, max: 100, default: null },
    maximumScore: { type: Number, min: 0, max: 100, default: null },
    category: {
      type: String,
      enum: [
        "Low Support Need",
        "Moderate Support Need",
        "High Support Need",
        "Very High Support Need",
        "Insufficient Data",
      ],
      required: true,
    },
    status: { type: String, enum: ["available", "insufficient"], required: true },
    completeness: {
      availableFactors: { type: Number, min: 0, required: true },
      totalFactors: { type: Number, min: 1, required: true },
      percentage: { type: Number, min: 0, max: 100, required: true },
    },
    contributingFactors: { type: [factorSchema], required: true },
    missingComponents: [{ type: String, enum: ["attendance", "internalAssessment", "assignment", "backlog"] }],
    incompleteComponents: [{ type: String, enum: ["attendance", "internalAssessment", "assignment", "backlog"] }],
    calculatedAt: { type: Date, required: true },
    ruleVersion: { type: String, required: true, maxlength: 40 },
  },
  { timestamps: true },
);

supportRiskAssessmentSchema.index({ category: 1, calculatedAt: -1 });

export default mongoose.model("SupportRiskAssessment", supportRiskAssessmentSchema);
