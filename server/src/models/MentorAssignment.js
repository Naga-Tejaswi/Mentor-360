import mongoose from "mongoose";

const mentorAssignmentSchema = new mongoose.Schema(
  {
    mentor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
      index: true,
    },
    facultyProfile: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Faculty",
    },
    studentProfile: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
    },
    assignmentDate: { type: Date, required: true, default: Date.now },
    endedAt: { type: Date, default: null },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    status: {
      type: String,
      enum: ["active", "reassigned", "inactive"],
      default: "active",
      required: true,
    },
    reassignmentHistory: [{
      mentor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
      facultyProfile: { type: mongoose.Schema.Types.ObjectId, ref: "Faculty", required: true },
      assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
      assignmentDate: { type: Date, required: true },
      endedAt: { type: Date, required: true },
    }],
    reassignedFrom: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MentorAssignment",
    },
    active: {
      type: Boolean,
      default: true,
      required: true,
    },
  },
  { timestamps: true },
);

mentorAssignmentSchema.index(
  { student: 1, active: 1 },
  { unique: true, partialFilterExpression: { active: true } },
);
mentorAssignmentSchema.index({ facultyProfile: 1, active: 1 });
mentorAssignmentSchema.index({ mentor: 1, department: 1, active: 1, student: 1 });

export default mongoose.model("MentorAssignment", mentorAssignmentSchema);
