import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

export const STUDENT_REQUEST_STATUSES = Object.freeze([
  "Open",
  "In Progress",
  "Awaiting Student Response",
  "Resolved",
  "Closed",
]);
export const STUDENT_REQUEST_CATEGORIES = Object.freeze([
  "Academic Difficulty",
  "Attendance Concern",
  "Assignment or Internal Assessment",
  "Personal or Well-being Support",
  "Mentor Appointment",
  "Administrative Support",
  "Other",
  "Attendance Issue",
  "Meeting Request",
  "Career Guidance",
  "Course-Related Concern",
  "General Support",
]);
export const STUDENT_REQUEST_PRIORITIES = Object.freeze(["Low", "Medium", "High", "Urgent"]);
export const STUDENT_SUBMISSION_PRIORITIES = Object.freeze(["Low", "Medium", "High"]);
export const MEETING_SESSION_TYPES = Object.freeze([
  "Academic Guidance",
  "Attendance Discussion",
  "Career Guidance",
  "General Mentoring",
  "Other",
]);
export const MEETING_MODES = Object.freeze(["In-person", "Online"]);

const responseHistorySchema = new mongoose.Schema(
  {
    response: { type: String, required: true, trim: true, maxlength: 3000 },
    respondedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    createdAt: { type: Date, default: Date.now, required: true },
  },
  { _id: false },
);

const statusHistorySchema = new mongoose.Schema(
  {
    status: { type: String, enum: STUDENT_REQUEST_STATUSES, required: true },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    note: { type: String, trim: true, maxlength: 500, default: "" },
    changedAt: { type: Date, default: Date.now, required: true },
  },
  { _id: false },
);

const meetingPreferencesSchema = new mongoose.Schema(
  {
    sessionType: { type: String, enum: MEETING_SESSION_TYPES, required: true },
    preferredAt: { type: Date, required: true },
    meetingMode: { type: String, enum: MEETING_MODES, required: true },
  },
  { _id: false },
);

const studentRequestSchema = new mongoose.Schema(
  {
    requestId: { type: String, required: true, unique: true, default: () => randomUUID(), index: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    assignedMentor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    department: { type: mongoose.Schema.Types.ObjectId, ref: "Department", required: true, index: true },
    category: { type: String, enum: STUDENT_REQUEST_CATEGORIES, required: true },
    subject: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, required: true, trim: true, maxlength: 3000 },
    priority: { type: String, enum: STUDENT_REQUEST_PRIORITIES, default: "Medium", required: true },
    status: { type: String, enum: STUDENT_REQUEST_STATUSES, default: "Open", required: true, index: true },
    meetingPreferences: { type: meetingPreferencesSchema, default: null },
    responseHistory: { type: [responseHistorySchema], default: [] },
    statusHistory: { type: [statusHistorySchema], default: [] },
    resolvedAt: { type: Date, default: null },
    resolutionSummary: { type: String, trim: true, maxlength: 3000, default: "" },
    privateMentorNotes: { type: String, maxlength: 5000, default: "", select: false },
  },
  { timestamps: true },
);

studentRequestSchema.index({ student: 1, createdAt: -1 });
studentRequestSchema.index({ department: 1, status: 1, createdAt: -1 });

export default mongoose.model("StudentRequest", studentRequestSchema);
