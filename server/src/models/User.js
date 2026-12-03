import bcrypt from "bcryptjs";
import mongoose from "mongoose";

export const USER_ROLES = Object.freeze([
  "Admin",
  "Principal",
  "HOD",
  "Faculty/Mentor",
  "Student",
]);

export const ACCOUNT_STATUSES = Object.freeze(["active", "inactive"]);

const rolesRequiringDepartment = ["HOD", "Faculty/Mentor", "Student"];
const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      required: true,
      enum: USER_ROLES,
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
      required() {
        return rolesRequiringDepartment.includes(this.role);
      },
      default: null,
    },
    status: {
      type: String,
      enum: ACCOUNT_STATUSES,
      default: "active",
      required: true,
    },
    tokenVersion: {
      type: Number,
      default: 0,
      select: false,
    },
    passwordResetTokenHash: {
      type: String,
      select: false,
    },
    passwordResetExpiresAt: {
      type: Date,
      select: false,
    },
  },
  { timestamps: true },
);

userSchema.pre("save", async function hashPasswordOnCreateOrChange() {
  if (this.isModified("passwordHash")) {
    this.passwordHash = await bcrypt.hash(this.passwordHash, 12);
  }
});

userSchema.index({ role: 1, department: 1, status: 1 });

userSchema.methods.verifyPassword = function verifyPassword(password) {
  return bcrypt.compare(password, this.passwordHash);
};

userSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    name: this.name,
    email: this.email,
    role: this.role,
    department: this.department?._id?.toString?.() ?? this.department?.toString?.() ?? null,
    status: this.status,
  };
};

export default mongoose.model("User", userSchema);
