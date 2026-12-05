import { Router } from "express";
import mongoose from "mongoose";
import AuditLog from "../models/AuditLog.js";
import { createNotification } from "../services/notifications.js";
import Feedback, {
  FEEDBACK_CATEGORIES,
  FEEDBACK_STATUSES,
} from "../models/Feedback.js";
import MentorAssignment from "../models/MentorAssignment.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { requireCsrf } from "../middleware/csrf.js";

const router = Router();
const ratingFields = [
  "communication",
  "mentorAvailability",
  "academicGuidance",
  "concernResolution",
];
const pageMaximum = 100;
const allowedReviewActions = ["In Review", "Resolved", "Dismissed"];
const reviewTransitions = Object.freeze({
  Open: ["In Review", "Resolved", "Dismissed"],
  "In Review": ["Resolved", "Dismissed"],
  Submitted: [],
  Resolved: [],
  Dismissed: [],
});

export function minimumFeedbackResponses() {
  const parsed = Number.parseInt(process.env.FEEDBACK_MIN_RESPONSES, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 5;
}

export function isAnonymousFeedbackEnabled() {
  return process.env.FEEDBACK_ANONYMOUS?.toLowerCase() !== "false";
}

export function validateFeedbackBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "A JSON object is required.";
  }
  const allowedFields = [
    "category",
    "ratings",
    "confidentialComment",
    "academicYear",
    "semester",
    "confirmed",
  ];
  const unknown = Object.keys(body).find((key) => !allowedFields.includes(key));
  if (unknown) return `Unsupported field: ${unknown}.`;
  if (body.confirmed !== true) return "Explicit confirmation is required.";
  if (!FEEDBACK_CATEGORIES.includes(body.category)) return "Select a valid feedback category.";
  if (!body.ratings || typeof body.ratings !== "object" || Array.isArray(body.ratings)) {
    return "Ratings for all four areas are required.";
  }
  const unknownRating = Object.keys(body.ratings).find((key) => !ratingFields.includes(key));
  if (unknownRating) return `Unsupported rating: ${unknownRating}.`;
  for (const field of ratingFields) {
    const value = body.ratings[field];
    if (!Number.isInteger(value) || value < 1 || value > 5) {
      return `${field} rating must be an integer from 1 to 5.`;
    }
  }
  if (typeof body.academicYear !== "string" || !/^\d{4}-\d{4}$/.test(body.academicYear.trim())) {
    return "Academic year must use YYYY-YYYY format.";
  }
  if (
    typeof body.semester !== "string" ||
    !body.semester.trim() ||
    body.semester.trim().length > 40
  ) {
    return "Semester must contain 1 to 40 characters.";
  }
  if (
    body.confidentialComment !== undefined &&
    (typeof body.confidentialComment !== "string" || body.confidentialComment.length > 3000)
  ) {
    return "Confidential comments must be 3000 characters or fewer.";
  }
  return null;
}

export function averageRating(feedback) {
  const values = ratingFields.map((field) => feedback.ratings?.[field]);
  if (values.some((value) => !Number.isFinite(value))) return null;
  return Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2));
}

function getId(value) {
  return value?._id?.toString?.() ?? value?.toString?.() ?? null;
}

function error(response, status, message) {
  response.status(status).json({ status: "error", message });
}

function pagination(query) {
  const parsedPage = Number.parseInt(query.page, 10);
  const parsedLimit = Number.parseInt(query.limit, 10);
  const page = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const limit = Number.isInteger(parsedLimit) && parsedLimit > 0
    ? Math.min(parsedLimit, pageMaximum)
    : 20;
  return { page, limit, skip: (page - 1) * limit };
}

function feedbackPage(items, total, page, limit) {
  return {
    data: items,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

export function serializeFeedback(feedback, { revealIdentity = false } = {}) {
  const result = {
    id: getId(feedback),
    category: feedback.category,
    ratings: feedback.ratings,
    academicYear: feedback.academicYear,
    semester: feedback.semester,
    submittedAt: feedback.submittedAt,
    status: feedback.status,
  };
  if (revealIdentity) {
    result.submitter = feedback.submitter
      ? { id: getId(feedback.submitter), name: feedback.submitter.name ?? null }
      : null;
    result.mentor = feedback.mentor
      ? { id: getId(feedback.mentor), name: feedback.mentor.name ?? null }
      : null;
  }
  return result;
}

function serializeReviewFeedback(feedback, user) {
  const result = serializeFeedback(feedback);
  result.reviewHistory = (feedback.reviewHistory ?? []).map((entry) => ({
    action: entry.action,
    at: entry.at,
  }));
  if (user.role !== "Principal") {
    result.confidentialComment = feedback.confidentialComment ?? "";
    result.submitter = feedback.submitter
      ? { id: getId(feedback.submitter), name: feedback.submitter.name ?? null }
      : null;
    result.mentor = feedback.mentor
      ? { id: getId(feedback.mentor), name: feedback.mentor.name ?? null }
      : null;
  }
  return result;
}

function groupsBy(items, keyOf) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

export function buildFeedbackAnalytics(items, minimum = minimumFeedbackResponses()) {
  const periodGroups = groupsBy(items, (item) => `${item.academicYear}::${item.semester}`);
  const departmentGroups = groupsBy(items, (item) => getId(item.department));
  const mentorGroups = groupsBy(items, (item) => getId(item.mentor));
  const average = (group) => {
    const scores = group.map(averageRating).filter(Number.isFinite);
    return scores.length
      ? Number((scores.reduce((sum, score) => sum + score, 0) / scores.length).toFixed(2))
      : null;
  };

  let insufficientPeriodCount = 0;
  const ratingTrends = [...periodGroups.entries()]
    .flatMap(([period, group]) => {
      if (group.length < minimum) {
        insufficientPeriodCount += 1;
        return [];
      }
      const [academicYear, semester] = period.split("::");
      return [{
        academicYear,
        semester,
        responseCount: group.length,
        averageRating: average(group),
      }];
    })
    .sort((left, right) => left.academicYear.localeCompare(right.academicYear) || left.semester.localeCompare(right.semester));

  const summarizeNamedGroups = (groups, nameOf) => {
    const visible = [];
    let insufficientCount = 0;
    for (const group of groups.values()) {
      if (group.length < minimum) {
        insufficientCount += 1;
        continue;
      }
      const name = nameOf(group[0]);
      if (!name) {
        insufficientCount += 1;
        continue;
      }
      visible.push({
        [nameOf === departmentName ? "departmentName" : "mentorName"]: name,
        responseCount: group.length,
        averageRating: average(group),
      });
    }
    return { visible, insufficientCount };
  };

  function departmentName(item) {
    return item.department?.name ?? null;
  }
  function mentorName(item) {
    return item.mentor?.name ?? null;
  }

  const departments = summarizeNamedGroups(departmentGroups, departmentName);
  const mentors = summarizeNamedGroups(mentorGroups, mentorName);

  return {
    minimumResponses: minimum,
    summary: {
      responseCount: items.length,
      averageRating: items.length >= minimum ? average(items) : null,
      insufficientResponses: items.length < minimum,
    },
    ratingTrends,
    departmentSummary: departments.visible,
    mentorTrends: mentors.visible,
    insufficient: {
      periodCount: insufficientPeriodCount,
      departmentCount: departments.insufficientCount,
      mentorCount: mentors.insufficientCount,
    },
  };
}

async function loadAnalytics(user) {
  const filter = {};
  if (user.role === "HOD") {
    if (!user.department) return null;
    filter.department = user.department;
  } else if (user.role === "Faculty/Mentor") {
    filter.mentor = user._id;
  }
  const items = await Feedback.find(filter)
    .select("ratings academicYear semester submittedAt +department +mentor")
    .populate("department", "name")
    .populate("mentor", "name")
    .lean();
  return {
    ...buildFeedbackAnalytics(items),
    anonymousFeedbackEnabled: isAnonymousFeedbackEnabled(),
  };
}

router.use("/feedback", requireAuth);

router.get("/feedback/policy", async (_request, response) => {
  response.json({
    anonymousFeedbackEnabled: isAnonymousFeedbackEnabled(),
    minimumResponses: minimumFeedbackResponses(),
  });
});

router.get(
  "/feedback/mine",
  requireRole("Student"),
  async (request, response) => {
    const { page, limit, skip } = pagination(request.query);
    const filter = { submitter: request.authUser._id };
    const [items, total] = await Promise.all([
      Feedback.find(filter)
        .select("category ratings academicYear semester submittedAt status")
        .sort({ submittedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Feedback.countDocuments(filter),
    ]);
    response.json(feedbackPage(items.map((item) => serializeFeedback(item)), total, page, limit));
  },
);

router.post(
  "/feedback",
  requireRole("Student"),
  requireCsrf,
  async (request, response) => {
    const validationError = validateFeedbackBody(request.body);
    if (validationError) return error(response, 400, validationError);

    const assignment = await MentorAssignment.findOne({
      student: request.authUser._id,
      active: true,
      status: "active",
    }).select("mentor department");
    if (!assignment) {
      return error(response, 409, "You need an active mentor assignment before submitting feedback.");
    }
    const department = assignment.department ?? request.authUser.department;
    if (!department) return error(response, 409, "The active assignment has no department.");

    const serious = request.body.category === "Serious Concern";
    try {
      const feedback = await Feedback.create({
        submitter: request.authUser._id,
        mentor: assignment.mentor,
        department,
        category: request.body.category,
        ratings: Object.fromEntries(ratingFields.map((field) => [field, request.body.ratings[field]])),
        confidentialComment: request.body.confidentialComment?.trim() ?? "",
        academicYear: request.body.academicYear.trim(),
        semester: request.body.semester.trim(),
        status: serious ? "Open" : "Submitted",
      });
      return response.status(201).json({
        feedback: {
          ...serializeFeedback(feedback),
          confirmed: true,
        },
      });
    } catch (caught) {
      if (caught.code === 11000) {
        return error(response, 409, "Feedback for this mentor and academic term has already been submitted.");
      }
      throw caught;
    }
  },
);

router.get(
  "/feedback/analytics",
  requireRole("Admin", "Principal", "HOD", "Faculty/Mentor"),
  async (request, response) => {
    const analytics = await loadAnalytics(request.authUser);
    if (!analytics) return error(response, 403, "Your account is not assigned to a department.");
    response.json(analytics);
  },
);

router.get(
  "/feedback/manage",
  requireRole("Admin", "HOD"),
  async (request, response) => {
    const { page, limit, skip } = pagination(request.query);
    const filter = {};
    if (request.authUser.role === "HOD") {
      if (!request.authUser.department) return error(response, 403, "Your account is not assigned to a department.");
      filter.department = request.authUser.department;
    }
    if (request.query.status) {
      if (!FEEDBACK_STATUSES.includes(request.query.status)) return error(response, 400, "Invalid feedback status.");
      filter.status = request.query.status;
    }
    if (request.query.academicYear) filter.academicYear = request.query.academicYear;
    if (request.query.semester) filter.semester = request.query.semester;
    const revealIdentity = !isAnonymousFeedbackEnabled();
    const selectedFields = `category ratings academicYear semester submittedAt status${revealIdentity ? " +submitter +mentor" : ""}`;
    const feedbackQuery = Feedback.find(filter).select(selectedFields);
    if (revealIdentity) {
      feedbackQuery.populate("submitter", "name").populate("mentor", "name");
    }
    const [items, total] = await Promise.all([
      feedbackQuery
        .sort({ submittedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Feedback.countDocuments(filter),
    ]);
    response.json(feedbackPage(
      items.map((item) => serializeFeedback(item, { revealIdentity })),
      total,
      page,
      limit,
    ));
  },
);

router.get(
  "/feedback/reviews",
  requireRole("Admin", "HOD"),
  async (request, response) => {
    const { page, limit, skip } = pagination(request.query);
    const filter = { category: "Serious Concern" };
    if (request.authUser.role === "HOD") {
      if (!request.authUser.department) return error(response, 403, "Your account is not assigned to a department.");
      filter.department = request.authUser.department;
    }
    if (request.query.status) {
      if (!FEEDBACK_STATUSES.includes(request.query.status)) return error(response, 400, "Invalid feedback status.");
      filter.status = request.query.status;
    }
    const [items, total] = await Promise.all([
      Feedback.find(filter)
        .select("category ratings academicYear semester submittedAt status reviewHistory +submitter +mentor +department +confidentialComment")
        .populate("submitter", "name")
        .populate("mentor", "name")
        .sort({ submittedAt: 1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Feedback.countDocuments(filter),
    ]);
    response.json(feedbackPage(
      items.map((item) => serializeReviewFeedback(item, request.authUser)),
      total,
      page,
      limit,
    ));
  },
);

router.patch(
  "/feedback/:id/review",
  requireRole("Admin", "HOD"),
  requireCsrf,
  async (request, response) => {
    if (!mongoose.isValidObjectId(request.params.id)) return error(response, 404, "Feedback not found.");
    const body = request.body;
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).some((key) => key !== "action") ||
      !allowedReviewActions.includes(body.action)
    ) {
      return error(response, 400, "A valid review action is required.");
    }
    const feedback = await Feedback.findById(request.params.id)
      .select("category status reviewHistory +department +submitter +mentor +confidentialComment");
    if (!feedback || feedback.category !== "Serious Concern") {
      return error(response, 404, "Feedback review not found.");
    }
    if (
      request.authUser.role === "HOD" &&
      (!request.authUser.department || getId(feedback.department) !== getId(request.authUser.department))
    ) {
      return error(response, 403, "You do not have access to review feedback from this department.");
    }
    if (!reviewTransitions[feedback.status]?.includes(body.action)) {
      return error(response, 409, `Feedback cannot be moved from ${feedback.status} to ${body.action}.`);
    }
    const previousStatus = feedback.status;
    feedback.status = body.action;
    feedback.reviewHistory.push({ actor: request.authUser._id, action: body.action, at: new Date() });
    await feedback.save();
    await AuditLog.create({
      actor: request.authUser._id,
      actorRole: request.authUser.role,
      action: "feedback.review_updated",
      entityType: "Feedback",
      entityId: feedback._id.toString(),
      summary: `Serious feedback review status changed from ${previousStatus} to ${body.action}.`,
    });
    await createNotification({
      recipient: feedback.submitter,
      type: "feedback_review_updated",
      title: "Feedback review updated",
      message: `The review status for your serious concern is now ${body.action}.`,
      resourceType: "Feedback",
      resourceId: feedback._id,
      eventKey: `feedback-review:${feedback._id}:${feedback.reviewHistory.length}:${getId(request.authUser)}`,
    });
    response.json({ feedback: serializeReviewFeedback(feedback, request.authUser) });
  },
);

export default router;
