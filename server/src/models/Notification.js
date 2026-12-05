import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema(
  {
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    type: {
      type: String,
      enum: [
        "request_created",
        "request_updated",
        "request_response",
        "session_created",
        "session_updated",
        "session_completed",
        "followup_scheduled",
        "followup_approaching",
        "meeting_upcoming",
        "assignment_created",
        "assignment_reassigned",
        "assignment_ended",
        "academic_support_alert",
        "feedback_review_updated",
        "student_profile_updated",
        "attendance_shortage",
        "academic_concern",
        "department_announcement",
        "institution_announcement",
      ],
      required: true,
    },
    title: { type: String, required: true, maxlength: 160 },
    message: { type: String, required: true, maxlength: 300 },
    resourceType: {
      type: String,
      enum: [
        "StudentRequest",
        "MentoringSession",
        "MentorAssignment",
        "Feedback",
        "Student",
        "AcademicRecord",
        "DepartmentAnnouncement",
        "InstitutionAnnouncement",
      ],
      required: true,
    },
    resourceId: { type: mongoose.Schema.Types.ObjectId, required: true },
    eventKey: { type: String, maxlength: 180 },
    readAt: { type: Date, default: null },
  },
  { timestamps: true },
);

notificationSchema.index({ recipient: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ eventKey: 1 }, { unique: true, sparse: true });

export default mongoose.model("Notification", notificationSchema);
