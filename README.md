# Mentor-360

## Intelligent Mentor-Mentee Monitoring and Student Support System

A role-aware MERN application for managing student and faculty profiles, mentor
assignments, attendance and academic records, mentoring sessions, support
requests, feedback, and early-support indicators. It provides separate
workspaces for administrators, principals, heads of department, faculty
mentors, and students.

> **Scope note:** This repository implements the modules described below. It
> does not include machine learning, email delivery, a production hosting
> configuration, or institution-specific policy decisions. Read
> [known limitations](#scope-and-limitations) before using it with real data.

## 1. Problem statement

Student support information is often held in disconnected attendance,
academic, and mentoring records. This can make it difficult for authorized
staff to notice unmet support needs, coordinate follow-up, and give students a
clear way to request help. The project provides a shared, access-controlled
workflow for maintaining those records and coordinating human support.

## 2. Objectives

- Maintain linked student, faculty, department, and mentor-assignment records.
- Give students a protected view of their own profile and a way to request
  support and provide feedback.
- Let authorized mentors record sessions and follow-up plans.
- Show accurate attendance and academic summaries, preserving missing data.
- Explain rule-based support indicators and recommend human follow-up.
- Provide role- and department-scoped dashboards, reports, notifications, and
  audit history.
- Apply server-side authentication, authorization, validation, and privacy
  controls to API operations.

## 3. Proposed solution

The React client communicates with an Express REST API. The API authenticates
users using short-lived JWTs in HttpOnly cookies, reads current account roles
from MongoDB, applies role and record-level authorization, and persists data
with Mongoose. MongoDB aggregates drive dashboards and reports. The support
indicator is a versioned deterministic rules service; it is not predictive
machine learning.

## 4. Scope and limitations

Implemented modules include authentication and password setup; department,
account, student, and faculty administration; mentor assignment; academic
settings; Student 360; attendance and academic records; mentoring sessions;
student requests; feedback and controlled serious-concern review; rule-based
support-risk assessments; HOD and Principal dashboards; notifications;
role-scoped reports/CSV exports; and Admin audit-log viewing.

### Attendance and academic record management

The Attendance & academic records workspace lets mentors record and correct
attendance and maintain subject records only for students with an active
mentor assignment. HOD actions are restricted to their department; Principals
can review institutional records without editing them. Attendance is unique
per student, subject, date, and class session and is evaluated against the
configured minimum attendance threshold. Subject records support internal,
assignment, and practical/lab marks with maximum-mark validation, assignment
completion, semester results, SGPA/CGPA, backlog data, academic remarks, and
improvement recommendations. Writes use the shared student records and are
audited; student dashboard, attendance, academic, and risk views read those
same records.

Known limitations:

- There is no email/SMS delivery integration for one-time password setup
  tokens. Administrators must deliver these through an approved secure
  institutional channel.
- A one-time setup token is displayed only to the authorized creator and
  expires after 24 hours. An inactive account can set its password using its
  token but cannot sign in until activated by an administrator.
- Transaction-backed operations require a MongoDB replica set or mongos.
  Standalone MongoDB returns an actionable `503` for operations requiring
  transactions.
- Demo account creation is a development-only feature and must remain disabled
  in production.
- The risk rules are initial configurable thresholds, not a validated
  prediction or a basis for discipline, eligibility, or other high-stakes
  decisions.
- Feedback aggregation applies minimum response thresholds, but it does not
  establish statistical validity or guarantee anonymity against inference
  from external information.
- No production hosting manifests, automatic backup scheduler, email service,
  or institution-specific retention workflow is included.
- A current mobile login smoke check was performed; a complete accessibility,
  browser-compatibility, and responsive audit was not performed.

## 5. Requirements

### Functional

1. Authenticate active institutional users and enforce five roles.
2. Maintain departments, accounts, student/faculty profiles, and mentor
   assignments with capacity and department constraints.
3. Record and display authorized attendance, academic, mentoring, request,
   feedback, and support-indicator information.
4. Provide role-specific dashboards, notifications, reports, CSV export, and
   administrative audit-log views.
5. Preserve sensitive information according to role and feedback visibility
   rules.

### Non-functional

- Server-side authorization and input validation, even when UI controls are
  bypassed.
- Password hashing and non-readable authentication cookies.
- Explicit CORS origins, security headers, CSRF checks for state-changing
  requests, and login rate limiting.
- Pagination and database indexes on commonly queried and unique fields.
- Clear empty, loading, success, and error states where implemented.
- Environment-based secrets and configuration; no real credentials in source.

## 6. Technology stack

| Area | Technologies |
|---|---|
| Client | React, Vite, JavaScript, React Router, Axios, Tailwind CSS, Lucide React, Recharts |
| API | Node.js, Express.js, JavaScript |
| Database | MongoDB, Mongoose |
| Authentication | bcryptjs, JWT (`jsonwebtoken`), HttpOnly cookies, CSRF token |
| Validation and protections | Express middleware, Helmet, CORS allow-list, Morgan request logging |
| Tests | Node.js test runner, Supertest, Vitest, Testing Library |
| Tooling | npm workspaces, ESLint |

## 7. System architecture

```mermaid
flowchart LR
  Browser["React + Vite client<br/>Router, role-aware pages, charts"]
  API["Express REST API<br/>CORS, Helmet, logging, errors"]
  Auth["Authentication / CSRF<br/>JWT cookie, current-user lookup"]
  RBAC["Authorization<br/>role, department, assignment, record scope"]
  Services["Domain services<br/>risk rules, notifications, reports"]
  Mongo[("MongoDB<br/>Mongoose models, indexes, aggregates")]
  Browser -->|"JSON / CSV, cookie + CSRF header"| API
  API --> Auth
  Auth --> RBAC
  RBAC --> Services
  Services <--> Mongo
```

In development, Vite proxies `/api` requests to the Express API. The API
continues to expose `/api/health` when MongoDB is disconnected and reports
database connectivity in its response.

## 8. Roles and permissions

| Role | Implemented access summary |
|---|---|
| **Admin** | Institution-wide administration, department and account management, reports, audit logs, academic settings, and authorized records. |
| **Principal** | Read-only college and department aggregates, eligible reports, and thresholded feedback analytics. No private mentoring notes or confidential feedback comments. |
| **HOD** | Department-scoped student/faculty/assignment management, monitoring, mentoring/request workflows, feedback review within the department, and department reporting. |
| **Faculty/Mentor** | Assigned students in the mentor's department, limited personal and cohort updates, authorized student provisioning, attendance/academic management for current assignees, sessions/follow-ups, requests, risk indicators, notifications, and allowed reports/feedback analytics. |
| **Student** | Own profile and permitted attendance/academic/mentoring information; create and view own requests and submit feedback. |

The API reloads the account for authenticated requests. It does not trust
client-supplied role, student, mentor, or department identity for authorization.
Frontend route guards improve navigation but are not the security boundary.
Some read access, such as a Student 360 tab, is decided per field by the API;
the endpoint checks access independently.

### RBAC and record relationships

Persisted role labels remain compatible with existing accounts (`Student`,
`Faculty/Mentor`, `HOD`, `Principal`, and the separately provisioned `Admin`).
The shared RBAC policy maps these stored labels to canonical `STUDENT`,
`MENTOR`, `HOD`, `PRINCIPAL`, and `ADMIN` roles. Role checks and permissions run
on the server; query scopes are derived from the authenticated account:

- Students are scoped to their linked Student profile and their own user ID.
- Mentors are scoped to their department and current active
  `MentorAssignment` records. Profile edits are limited to name, contact
  information, year, semester, and section. Mentors can provision new students
  only in their own department; the server links the account and profile,
  assigns the authenticated mentor, and checks faculty availability and
  capacity. Attendance and academic writes require a current assignment.
- HODs are scoped to the department on their account. Department-scoped
  endpoints reject caller-supplied department IDs outside that scope.
- Principals have institution-wide read access to permitted reports, student
  and faculty records, and audit history. Academic mutations remain unavailable
  to Principal accounts.
- Admin is retained as a separate institution-management role for compatibility
  with existing administrative workflows.

No duplicate HOD-assignment model is introduced: the HOD account's required
`User.department` and the existing `Department.hod` reference represent that
relationship. Student and faculty profiles remain uniquely linked to their
existing User account. Current mentor assignments remain unique per student;
reassignment history stays in the existing `MentorAssignment` record. Existing
attendance, academic, session, request, notification, and audit models remain
the system of record.

The shared authorization helpers are in
[`server/src/middleware/rbac.js`](./server/src/middleware/rbac.js). They
normalize persisted roles, expose reusable permission middleware, and enforce
student and department scopes. Query-oriented compound indexes support the
common role/department/status, enrollment/roster, and active mentor-assignment
lookups.

## 9. Database schema and relationships

The principal Mongoose models are `User`, `Department`, `Student`, `Faculty`,
`MentorAssignment`, `Subject`, `AttendanceRecord`, `AcademicRecord`,
`SemesterResult`, `StudentAcademicSummary`, `AcademicSettings`,
`MentoringSession`, `StudentRequest`, `Feedback`, `SupportRiskAssessment`,
`Notification`, and `AuditLog`.

```mermaid
erDiagram
  DEPARTMENT ||--o{ USER : scopes
  USER ||--o| STUDENT : profile
  USER ||--o| FACULTY : profile
  DEPARTMENT ||--o{ STUDENT : contains
  DEPARTMENT ||--o{ FACULTY : contains
  DEPARTMENT ||--o{ SUBJECT : offers
  STUDENT ||--o{ ATTENDANCE_RECORD : has
  SUBJECT ||--o{ ATTENDANCE_RECORD : records
  STUDENT ||--o{ ACADEMIC_RECORD : has
  SUBJECT ||--o{ ACADEMIC_RECORD : assesses
  STUDENT ||--o{ SEMESTER_RESULT : earns
  STUDENT ||--o| STUDENT_ACADEMIC_SUMMARY : summarizes
  USER ||--o{ MENTOR_ASSIGNMENT : mentor_or_student
  STUDENT ||--o{ MENTOR_ASSIGNMENT : assigned
  USER ||--o{ MENTORING_SESSION : mentor_or_student
  USER ||--o{ STUDENT_REQUEST : student_or_mentor
  USER ||--o{ FEEDBACK : restricted_submitter_or_mentor
  STUDENT ||--o| SUPPORT_RISK_ASSESSMENT : assessed
  USER ||--o{ NOTIFICATION : receives
  USER ||--o{ AUDIT_LOG : acts
```

The diagram omits some foreign-key-like references for readability. IDs are
MongoDB ObjectIds. Student/faculty profile documents link to a `User` and a
`Department`; assignments reference both user IDs and optional profile IDs.
Unique indexes protect institutional email, department name/code, profile
IDs, active assignment-per-student, attendance per student/subject/date/session,
academic record per student/subject/semester, and feedback per
student/mentor/academic period. MongoDB indexes should be created and checked
before accepting production writes.

## 10. REST API

All paths below are under `/api`. Authenticated write operations require the
CSRF token where applicable. Role, record, and department filters are enforced
by the server; the table gives a functional map, not a substitute for checking
the route implementation when changing permissions.

| Area | Methods and paths | Purpose / access |
|---|---|---|
| Health | `GET /health` | API and MongoDB status; `503` if DB is disconnected. |
| Authentication | `GET /auth/csrf`, `POST /auth/login`, `POST /auth/institution-login`, `POST /auth/student-login`, `POST /auth/admin-login`, `GET /auth/me`, `POST /auth/logout`, `POST /auth/password-reset`, `POST /auth/demo-accounts` | CSRF token and session lifecycle; institutional login accepts only Mentor, HOD, or Principal and verifies the selected role against the account. Student and administrator login use separate flows. Password setup and demo provisioning are gated; login is rate limited. |
| Administration | `GET /dashboard`; `GET,POST /departments`; `GET,PATCH /departments/:id`; `POST /departments/:id/deactivate`; `GET,POST /users`; `PATCH /users/:id`; `POST /users/:id/deactivate`; `POST /users/:id/password-reset`; `GET,PUT /academic-settings` | Admin-scoped dashboard and management; Principal can read the department list for academic oversight. Admin manages department/account records and optional minimum attendance configuration (1–100%). Student accounts are provisioned and maintained only through the linked student-profile routes. |
| Students / faculty | `GET,POST /students`; `GET,PATCH,DELETE /students/:studentId`; `POST /students/import`; `GET,POST /faculty`; `GET,PATCH,DELETE /faculty/:facultyId`; `GET /faculty/:facultyId/workload` | Student Add Student provisions a linked `Student` profile and `User` login account, validates unique registration/email, stores supported personal and cohort details on the existing profile, and can create an authorized mentor assignment, semester result, and backlog summary. Passwords are never returned; the one-time setup token is returned only to an authorized account-creation workflow. Mentors can provision active, available, capacity-checked students only for their own department and are assigned automatically; they cannot attach an existing user or select another mentor. Student portal, attendance, academics, and mentor assignments use that same profile/account pair. Admin institution-wide; HOD within department. |
| Student self-service | `GET,PATCH /student/profile`; `POST /student/change-password`; `GET /student/dashboard`; `GET /student/mentor`; `GET /student/academic-records`; `GET /student/attendance`; `GET /student/mentoring-history`; `POST /student/mentoring-sessions/:sessionId/feedback`; `GET /student/risk-explanation` | Uses the authenticated student's linked profile only. Mentor data is limited to the active assignment. Session history supports validated date, status, type, upcoming, and pagination filters and returns student-visible notes only. Session feedback is one-time per completed session and saved to that session record. Academic records expose recorded internal marks, semester percentages/results, optional institution-entered SGPA/CGPA/remarks, and backlog count; the application does not calculate official results. Attendance accepts subject, date-range, status, and pagination filters and returns database-derived subject totals, trend, calendar, and records. Eligibility is evaluated only when Admin configures an institution minimum attendance percentage. Self-edit permits full name, phone, personal email, and address; institution-controlled academic fields and identity are read-only. Password changes verify the current password and keep the active session while revoking older tokens. |
| Mentor assignments | `GET /students` (assignment filters and student/mentor details); `GET /faculty`; `GET /assignments`, `GET /assignments/unassigned`; `POST /assignments`, `POST /assignments/bulk`; `POST /assignments/:assignmentId/reassign`; `PATCH /assignments/:assignmentId`; `GET /assignments/:assignmentId/history`; `POST /mentor-assignments` | Admin and HOD assignment management uses the shared student records with pagination, search, department/year/section/mentor/status filters and sorting. HOD assignment changes are restricted to students and available mentors in the HOD's own department; no institution-wide or cross-department transfer is allowed through HOD access. Create/reassign dates are validated; current mentor identity includes faculty ID, designation, and institutional email. Capacity and department checks, explicit reassignment confirmation, audit records, student/mentor notifications, and populated assignment history are enforced. Reassignment retains the prior mentor episode; mentoring sessions remain linked to their original student and mentor. The student mentor page reloads the active assignment when opened or when the browser window regains focus. |
| Student 360 / academics | `GET /students/:studentId/360`; `GET,POST /students/:studentId/attendance`; `PATCH /students/:studentId/attendance/:recordId`; `POST /students/:studentId/attendance/import`; `GET,PUT /students/:studentId/academics`; `GET,POST /subjects`; `GET /attendance/management/students`; `GET,POST /attendance/management` | Per-record authorization for profiles, attendance, and academics. Student 360 returns personal and institutional profile fields, current mentor assignment, safe account status/creation details, subject marks, assignment progress, semester results, and backlogs from linked records; last-login time is marked unavailable unless supported by the account system. Admin and HOD can manage permitted institutional profile fields; an assigned mentor can update only permitted contact and cohort fields. Institutional identifiers, mentor assignment, attendance, academic marks, and credentials remain in their respective authorized workflows. Admin, Principal, and HOD manage departmental attendance; assigned Faculty/Mentor can manage attendance only for assigned students. Group entry is transactional, duplicate attendance is rejected, corrections and academic changes are audited, and risk assessments recalculate after data changes. `GET /attendance/management/students` returns a scoped, paginated active-enrollment roster. Academic management updates subject marks, assignment completion, semester results, SGPA/CGPA, remarks, and backlog summaries on the same records displayed in the student portal. |
| Support risk | `GET /students/:studentId/risk`; `GET /support/risk-assessments` | Authorized assessment and scoped assessment list. |
| Sessions / requests | `GET,POST /mentoring-sessions`; `GET /mentoring-sessions/students`; `PATCH /mentoring-sessions/:id`; `GET,POST /student-requests`; `GET,PATCH /student-requests/:id`; `POST /student-requests/:id/replies`; `POST /student-requests/:id/cancel`; `GET /support/dashboard`; `GET /mentor/dashboard` | The mentor dashboard returns assignment-scoped counts for total and active students, stored support-risk assessments, attendance below the configured institutional threshold, pending requests, upcoming sessions, and completed sessions. An unset attendance threshold is reported as unconfigured rather than treated as zero. Student request lists support `search`, `category`, `priority`, `status`, `sort` (`newest`, `oldest`, `updated`), `page`, and `pageSize` filters and are scoped to the authenticated student. Students can reply to their own open, in-progress, or awaiting-response requests; assigned mentors manage request responses and status transitions, including `Awaiting Student Response`. Students submit Mentor Appointment preferences with optional session type, time, and mode; a preference is not a confirmed appointment. Students may cancel their own Open request. |
| Feedback | `GET /feedback/policy`; `POST /feedback`; `GET /feedback/analytics`; `GET /feedback/manage`; `GET /feedback/reviews`; `PATCH /feedback/:id/review` | Student submission, thresholded aggregates, restricted individual/review flows. |
| Leadership | `GET /dashboard/hod`; `GET /dashboard/hod/monitoring`; `GET /dashboard/hod/report`; `GET /dashboard/principal` | HOD endpoints derive the department from the authenticated account and reject cross-department requests. Monitoring returns database-derived department metrics, mentor workload, paginated/searchable students, per-student session activity for the selected period, and attendance, academic, backlog, and support reports. The no-completed-session indicator is a follow-up cue, not an institution-wide policy decision. Filters include date range, year, section, mentor, support status, sort, and pagination. Report exports are audited. Principal dashboard contains institution-wide aggregates only. |
| Department administration | `GET,POST /department/announcements`; `POST /department/announcements/:id/deactivate`; `GET,POST /department/observations`; `GET,POST /institution/announcements`; `POST /institution/announcements/:id/deactivate` | HODs publish department/audience-scoped announcements and append-only observations. Principals publish institution-wide announcements for role-specific audiences. Announcement records are audited and create recipient-scoped notifications; readers see active, unexpired notices only. |
| Notifications | `GET /notifications`; `PATCH /notifications/read-all`; `PATCH /notifications/:id/read` | List and mark only the authenticated user's notifications. Assignment, request, mentoring, profile, attendance-shortage, academic-concern, and announcement events use intended-recipient records. Attendance alerts use institution-configured thresholds. |
| Reports / audit | `GET /reports/types`; `GET /reports/filter-options`; `GET /reports/:type`; `GET /reports/:type?format=csv`; `GET /admin/audit-logs` | Mentor and HOD reports are scoped to active assignment/department records. Principal institutional strength, attendance, academic, mentor-activity, HOD-monitoring, and support reports expose aggregates rather than individual records. Date, department, year of study, semester, section, and mentor filters are validated and scope checked. CSV export is formula-safe. Audit logs include actor role, are append-only through the API, and listing is restricted to Admin and Principal. |

Report types currently include `students`, `assignments`, `attendance`,
`academics`, `sessions`, `requests`, `feedback`, `support-indicators`, and
`departments`. Collection endpoints may use pagination and query filters.
Consult route validation before building clients that depend on a particular
response shape. The API applies a JSON body limit and returns structured 404
and error responses.

## 11. Support-risk scoring algorithm

The backend service at `server/src/services/supportRisk.js` scores four
components:

| Component | Source calculation | Points by threshold |
|---|---|---|
| Attendance | Attended sessions / conducted attendance records × 100 | `>=85: 0`; `>=75: 10`; `>=60: 25`; below 60: 40 |
| Internal assessment | Sum of valid internal marks / sum of maximum marks × 100 | `>=70: 0`; `>=50: 10`; `>=35: 20`; below 35: 30 |
| Assignment completion | Sum completed / sum total assignments × 100 | `>=80: 0`; `>=50: 10`; below 50: 15 |
| Backlogs | Academic summary or complete subject backlog flags | 0: 0; 1: 5; 2 or more: 10 |

All component points are summed and capped at 100. The current default rules
have a maximum combined contribution of **95 points**, so the displayed score
uses the calculated maximum rather than implying a 100-point scale. Categories
use the existing absolute bands: **Low Support Need** (0–20), **Moderate
Support Need** (21–45), **High Support Need** (46–70), and **Very High Support
Need** (71–100). The assessment stores component explanations, actual source
coverage, field diagnostics, rule thresholds, suggestions, calculation time,
status, and rule version. Missing data and incomplete/conflicting records are
not scored; a final result is withheld until every required factor is
available. Attendance eligibility uses the configured academic setting only;
no minimum is invented when it is unset. Assignment due dates are not part of
the current academic-record model, so overdue counts are unavailable. Rules
can be overridden with `SUPPORT_RISK_RULES_JSON`; update
`SUPPORT_RISK_RULE_VERSION` whenever rules change. The score is an early-support
prompt for a human conversation, not a validated prediction or automatic
decision. Official semester percentage/result entries are displayed from
`SemesterResult` when present, including optional institution-entered SGPA/CGPA.

## 12. Security and privacy

- Passwords are bcrypt-hashed (cost factor 12) and excluded from default model
  projections and safe user serialization.
- Authentication uses a 15-minute HS256 JWT in an HttpOnly, SameSite=Lax
  cookie; the cookie is Secure in production. Logout/session invalidation uses
  a token version checked against the database.
- State-changing requests validate a signed double-submit CSRF token. Browser
  origins are restricted by `CORS_ORIGIN`, and credentials are enabled only
  for those origins.
- Helmet security headers, disabled `x-powered-by`, request logging, JSON body
  size limit, input checks, and centralized errors are configured.
- Authorization is based on the authenticated account and server-side
  department/assignment/profile scope. A login rate limiter is configured.
- Private mentor notes are excluded from student-facing responses. Principal
  APIs provide aggregate data rather than student-level request records or
  confidential notes/comments.
- Feedback identity and comments are restricted separately from aggregate
  analytics. Serious-concern review is limited to Admin/HOD; HOD review is
  department-scoped. Analytics suppress groups below the configured response
  threshold.
- CSV output escapes spreadsheet formula prefixes. Audit metadata must not
  include credentials, tokens, private notes, or confidential feedback text.

These are implemented controls, not a security guarantee. Review deployment
configuration, institutional policy, data retention, and independent
penetration testing before production use.

## 13. Installation and environment

### Requirements

- Node.js 20.19+ or 22.12+ (this workspace was checked with Node `v22.20.0`).
- npm 10+ (checked with npm `10.9.3`).
- MongoDB. Transaction-backed workflows require a replica set or mongos.

### Windows PowerShell setup

Run from the repository directory:

```powershell
Copy-Item server\.env.example server\.env
Copy-Item client\.env.example client\.env
npm install
```

Edit `server\.env`. Generate two independent secret values and paste them into
the file; do not commit them:

```powershell
[Convert]::ToBase64String([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
```

Use the first output for `JWT_SECRET` and generate a second for `CSRF_SECRET`.
Set `MONGODB_URI` to a database you are authorized to use. The example uses a
local MongoDB URI without credentials. `client\.env` uses the Vite proxy by
default; `VITE_API_URL=/api` is suitable for the included development setup.

See [server/.env.example](./server/.env.example) and
[client/.env.example](./client/.env.example) for the complete variable list.
Never put real database credentials or secrets into source files, screenshots,
or public issue trackers.

### Database setup and demo data

1. Start MongoDB and configure `MONGODB_URI`. The API connects using that
   environment variable. MongoDB indexes are declared in Mongoose schemas;
   verify production index creation before opening access.
2. For operations using transactions, configure MongoDB as a replica set or
   use a managed MongoDB deployment that supports transactions. The repository
   does not include a database seed script.
   Existing databases must be backed up before changing attendance indexes.
   After deploying the session-code schema, run
   `npm run migrate:attendance-sessions --workspace server` once with the
   intended `MONGODB_URI`; this adds the `DEFAULT` session code to legacy
   records and replaces the previous per-day attendance unique index.
3. Start the API and use the development-only demo-account endpoint only when
   `NODE_ENV=development`, `ENABLE_DEMO_ACCOUNTS=true`, the request is from
   loopback, and MongoDB is available. See the [demo-account instructions
   below](#demo-account-creation-and-login).
4. For non-demo records, use the Admin UI to create departments/accounts and
   the student/faculty management interfaces. New accounts use one-time
   password-setup tokens; this project does not send them by email.

#### Demo account creation and login

Demo account generation is disabled unless explicitly enabled in development.
In `server\.env`, set:

```dotenv
NODE_ENV=development
ENABLE_DEMO_ACCOUNTS=true
```

Start the API, then use a separate PowerShell window:

```powershell
$csrfResponse = Invoke-WebRequest http://localhost:5000/api/auth/csrf -SessionVariable demoSession
$csrfToken = ($csrfResponse.Content | ConvertFrom-Json).csrfToken
$headers = @{ "X-CSRF-Token" = $csrfToken }
$demoAccounts = Invoke-RestMethod -Uri http://localhost:5000/api/auth/demo-accounts -Method Post -WebSession $demoSession -Headers $headers -ContentType "application/json" -Body "{}"
$demoAccounts.accounts | Format-Table role, email, passwordSetupToken
```

Treat each returned setup token as a one-time credential. Open
`http://localhost:5173/set-password#token=<token>`, set a unique password, and
sign in through `/student-login`, `/admin-login` (Mentor, HOD, or Principal),
or `/administrator-login`, as appropriate. Successful institutional sign-ins
go to `/mentor/dashboard`, `/hod/dashboard`, or `/principal/dashboard`.
Demo accounts have fictional names and `@demo.local` addresses. Disable
`ENABLE_DEMO_ACCOUNTS` after use and never enable it in production. Do not copy
demo setup tokens/passwords into project documents.

### Run on Windows

From the project directory:

```powershell
npm run dev
```

Open `http://localhost:5173`. To run workspaces separately, use two terminals:

```powershell
npm run dev --workspace server
npm run dev --workspace client
```

The API listens on port `5000` by default; Vite proxies `/api`. Health check:
`http://localhost:5000/api/health`. A disconnected database yields HTTP 503
with API and database status in the JSON body.

## 14. Tests and production build

```powershell
npm test
npm run lint
npm run build
```

Backend tests use `node --test` and Supertest; frontend tests use Vitest and
Testing Library. In the most recent full run during documentation preparation,
123 backend tests and 20 frontend tests passed, and ESLint passed. The
production client build succeeded. It emitted a warning because the main
minified JavaScript bundle is about 895 kB (the configured warning threshold
is 500 kB). The full dependency audit still reports two moderate advisories in
development-only Vitest dependencies; the production-only audit reported zero
vulnerabilities at that check. These results are point-in-time, not a guarantee
for future dependency versions.

## 15. Screenshots

No project screenshots are currently committed. Capture screenshots from a
local instance using fictional data before submission, and avoid showing
passwords, setup tokens, personal information, or confidential feedback. Useful
screenshots to add here:

1. Login and protected workspace.
2. Admin dashboard and department/user management.
3. Mentor assignment workload.
4. Student 360 attendance and academic tabs.
5. Explainable support-risk factors and insufficient-data state.
6. Mentoring session/request workflow.
7. HOD and Principal aggregate dashboards.
8. Reports, CSV export controls, and audit-log table.

Place approved images in `docs/screenshots/` and link them here only after they
exist and have been checked for sensitive data.

## 16. Deployment

This repository contains no provider-specific deployment configuration and
has not been deployed. For production, use a managed MongoDB replica-set
deployment, deploy the static Vite build to an HTTPS frontend host, and deploy
the Express API to a Node.js host. Configure exact `CORS_ORIGIN` values,
production secrets, HTTPS, secure cookies, backups, logs, and health checks.
Do not enable demo accounts or use development passwords/debug settings.

Follow the detailed [deployment guide](./docs/deployment-guide.md) for a
provider-neutral checklist and verification plan.

## 17. Future enhancements

- Automated institutional email delivery for password setup and notifications.
- Institution-configurable policies, retention, consent, and data export.
- Improve bundle splitting and add a full cross-browser/accessibility test pass.
- Operational dashboards, monitoring, and tested backup/restore automation.
- Add repeatable isolated-database integration and browser end-to-end tests to
  CI.
- Revisit risk thresholds with institutional oversight and validated evidence;
  retain human review and non-punitive use.
- Add deployment automation only after selecting and securing target providers.

## Project documents

- [Academic project report](./docs/project-report.md)
- [Deployment guide](./docs/deployment-guide.md)
- [Viva questions and presentation workflow](./docs/viva-preparation.md)
- [Architecture notes](./docs/architecture.md)
