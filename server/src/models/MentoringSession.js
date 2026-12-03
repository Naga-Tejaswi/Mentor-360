import mongoose from "mongoose";

const studentFeedbackSchema = new mongoose.Schema(
  {
    rating: { type: Number, min: 1, max: 5, required: true },
    comment: { type: String, trim: true, maxlength: 2000, default: "" },
    submittedAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false },
);

const mentoringSessionSchema = new mongoose.Schema(
  {
    mentor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    department: { type: mongoose.Schema.Types.ObjectId, ref: "Department", required: true, index: true },
    sessionDate: { type: Date, required: true, index: true },
    sessionEnd: { type: Date, default: null },
    sessionMode: { type: String, enum: ["In-person", "Online"] },
    location: { type: String, trim: true, maxlength: 200, default: "" },
    meetingLink: { type: String, trim: true, maxlength: 500, default: "" },
    type: {
      type: String,
      enum: [
        "Academic Guidance",
        "Attendance Discussion",
        "Career Guidance",
        "General Mentoring",
        "Other",
      ],
      required: true,
    },
    studentConcerns: { type: String, trim: true, maxlength: 3000, default: "" },
    discussionSummary: { type: String, trim: true, maxlength: 5000, default: "" },
    actionPlan: { type: String, trim: true, maxlength: 5000, default: "" },
    followUpDate: { type: Date, default: null, index: true },
    followUpCompleted: { type: Boolean, default: false, required: true },
    status: {
      type: String,
      enum: ["Scheduled", "Completed", "Cancelled"],
      default: "Scheduled",
      required: true,
    },
    studentVisibleSummary: { type: String, trim: true, maxlength: 5000, default: "" },
    studentFeedback: { type: studentFeedbackSchema, default: null },
    privateMentorNotes: { type: String, maxlength: 5000, default: "", select: false },
  },
  { timestamps: true },
);

mentoringSessionSchema.index({ student: 1, sessionDate: -1 });
mentoringSessionSchema.index({ department: 1, sessionDate: 1, status: 1 });

export default mongoose.model("MentoringSession", mentoringSessionSchema);
