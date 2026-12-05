import Notification from "../models/Notification.js";
import AcademicSettings from "../models/AcademicSettings.js";
import AttendanceRecord from "../models/AttendanceRecord.js";
import Department from "../models/Department.js";
import MentorAssignment from "../models/MentorAssignment.js";
import User from "../models/User.js";

function idOf(value) {
  return value?._id?.toString?.() ?? value?.toString?.() ?? null;
}

export async function createNotification({
  recipient,
  type,
  title,
  message,
  resourceType,
  resourceId,
  eventKey,
}) {
  if (!recipient) return null;
  if (eventKey) {
    try {
      const result = await Notification.updateOne(
        { eventKey },
        {
          $setOnInsert: {
            recipient,
            type,
            title,
            message,
            resourceType,
            resourceId,
            eventKey,
          },
        },
        { upsert: true, runValidators: true },
      );
      if (result.upsertedCount) {
        return Notification.findOne({ eventKey }).lean();
      }
      return null;
    } catch (error) {
      if (error.code === 11000) return null;
      throw error;
    }
  }
  return Notification.create({ recipient, type, title, message, resourceType, resourceId });
}

export async function notifyStudentProfileUpdated(student, actor) {
  if (!student?.user || idOf(student.user) === idOf(actor?._id)) return;
  return createNotification({
    recipient: student.user,
    type: "student_profile_updated",
    title: "Student profile updated",
    message: "An authorized staff member updated your student profile.",
    resourceType: "Student",
    resourceId: student._id,
    eventKey: `student-profile:${idOf(student)}:${student.updatedAt?.getTime?.() ?? Date.now()}`,
  });
}

async function studentSupportRecipients(student) {
  const [assignment, department] = await Promise.all([
    MentorAssignment.findOne({ student: student.user, active: true }).select("mentor").lean(),
    Department.findById(student.department).select("hod").lean(),
  ]);
  const recipientIds = [...new Set([idOf(student.user), idOf(assignment?.mentor), idOf(department?.hod)].filter(Boolean))];
  if (!recipientIds.length) return [];
  const activeRecipients = await User.find({
    _id: { $in: recipientIds },
    status: "active",
  }).select("_id").lean();
  return activeRecipients.map((recipient) => idOf(recipient));
}

export async function notifyAttendanceShortage(student) {
  const settings = await AcademicSettings.findOne()
    .sort({ updatedAt: -1 })
    .select("minimumAttendancePercentage")
    .lean();
  const minimum = settings?.minimumAttendancePercentage;
  if (minimum === null || minimum === undefined) return false;

  const [summary] = await AttendanceRecord.aggregate([
    { $match: { student: student._id } },
    {
      $group: {
        _id: null,
        conducted: { $sum: 1 },
        attended: { $sum: { $cond: ["$attended", 1, 0] } },
      },
    },
  ]);
  if (!summary?.conducted || (summary.attended / summary.conducted) * 100 >= minimum) return false;

  const recipients = await studentSupportRecipients(student);
  const semester = student.semester ?? "unknown";
  await Promise.all(recipients.map((recipient) => createNotification({
    recipient,
    type: "attendance_shortage",
    title: "Attendance shortage",
    message: "A student has fallen below the institution's configured attendance requirement.",
    resourceType: "Student",
    resourceId: student._id,
    eventKey: `attendance-shortage:${idOf(student)}:${semester}:${recipient}`,
  })));
  return true;
}

export async function notifyAcademicConcern(student, hasConcern) {
  if (!hasConcern) return false;
  const recipients = await studentSupportRecipients(student);
  const semester = student.semester ?? "unknown";
  await Promise.all(recipients.map((recipient) => createNotification({
    recipient,
    type: "academic_concern",
    title: "Academic support review recommended",
    message: "An academic record indicates a backlog requiring review.",
    resourceType: "Student",
    resourceId: student._id,
    eventKey: `academic-concern:${idOf(student)}:${semester}:${recipient}`,
  })));
  return true;
}
