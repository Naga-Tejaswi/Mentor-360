import mongoose from "mongoose";

const auditLogSchema = new mongoose.Schema(
  {
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    actorRole: {
      type: String,
      enum: ["Admin", "Principal", "HOD", "Faculty/Mentor", "Student", "Unknown"],
      default: "Unknown",
      required: true,
    },
    action: {
      type: String,
      required: true,
      maxlength: 80,
    },
    entityType: {
      type: String,
      required: true,
      maxlength: 40,
    },
    entityId: {
      type: String,
      required: true,
      maxlength: 100,
    },
    summary: {
      type: String,
      required: true,
      maxlength: 240,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true },
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ actor: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });

export default mongoose.model("AuditLog", auditLogSchema);
