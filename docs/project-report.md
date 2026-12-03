# Intelligent Mentor-Mentee Monitoring and Student Support System

## Abstract

The Intelligent Mentor-Mentee Monitoring and Student Support System is a
MERN-based web application for coordinating student support through
department-scoped administration, mentor assignments, academic and attendance
records, mentoring sessions, student requests, feedback, and notifications. It
provides role-aware dashboards and reports for Admin, Principal, HOD,
Faculty/Mentor, and Student users. Its support indicator uses versioned,
explainable rules over recorded attendance, internal marks, assignment
completion, and backlog data. When required data is incomplete, the service
returns “Insufficient Data” rather than treating missing values as low risk.
Authentication and record-level permissions are enforced by the API. The
system is intended to help staff initiate timely human support; it is not a
validated predictive model and must not be used for punishment or
high-stakes decisions.

## 1. Introduction

Student support involves multiple people and record types: students, mentors,
departments, attendance, assessments, requests, and follow-up plans. The
project combines these workflows behind a React interface and a Node.js API
with MongoDB persistence. Users receive only role- and record-authorized
information. Staff can record support actions and review relevant summaries,
while students can access their own information and request help.

### Existing system and limitations

This project addresses a common institutional problem: support information may
be spread among attendance sheets, academic records, messages, and separate
mentoring notes. Such separation can make follow-up difficult. This report
does not claim that a particular institution's current process was measured or
audited. The software also has its own limitations: no outbound email
integration, no production hosting configuration, a requirement for MongoDB
transactions on some workflows, and an unvalidated early-support scoring
rule-set.

## 2. Problem statement

How can an institution keep student support records and follow-ups in one
system while ensuring that each role sees only the records it is permitted to
access, missing academic data is not misinterpreted, and support indicators
remain explainable and non-punitive?

## 3. Proposed system

The system provides:

- Admin-managed departments, accounts, and academic settings.
- Student and faculty profile management and department-compatible mentor
  assignments with capacity constraints.
- Student 360 views for authorized profile, attendance, academic, mentoring,
  request, feedback, and risk information.
- Mentor sessions and follow-up tracking, student requests, feedback, and
  recipient-owned notifications.
- HOD department dashboards, Principal aggregate dashboards, and
  role-scoped reports/CSV exports.
- Audit events for relevant administrative and sensitive operations.
- A deterministic support-risk service that exposes its input factors,
  thresholds, rule version, timestamp, and suggested human actions.

## 4. Objectives and scope

### Objectives

1. Centralize student and mentoring workflows in a maintainable MERN
   application.
2. Enforce server-side role, department, assignment, and record-level access.
3. Keep sensitive data separate from student-visible or aggregate responses.
4. Calculate real database summaries and preserve incomplete data explicitly.
5. Test backend and frontend behavior and document operational setup.

### Scope

The implementation includes the modules enumerated in
[the project README](../README.md#4-scope-and-limitations). It provides
application code, example environment files, automated tests, and setup
documentation. Cloud hosting, production backup automation, email delivery,
institution-specific policy approval, and a validated statistical/ML risk
model are outside the current implementation.

## 5. Requirements analysis

### Functional requirements

- Sign in/out, secure password setup, inactive-account rejection, and
  role-specific page access.
- Manage departments, users, academic settings, student/faculty profiles, and
  mentor assignments.
- Record attendance and academic values, validate ranges, and preserve
  unknown/missing values.
- Create mentoring sessions, action plans, follow-ups, support requests,
  responses, feedback, and controlled serious-concern reviews.
- Display authorized dashboards, summaries, support indicators, notifications,
  reports, and audit history.
- Filter and export permitted report data without exposing confidential
  columns or unsafe spreadsheet formulas.

### Non-functional requirements

- Security: bcrypt password hashes, short-lived JWT cookie, CSRF check,
  explicit CORS, security headers, server authorization, and safe
  serialization.
- Integrity: Mongoose validation and unique indexes; transaction support for
  multi-record operations that require atomicity.
- Usability: responsive shell, role-specific navigation, and loading/error/
  empty/success states in implemented workflows.
- Maintainability: JavaScript modules, Express route/service separation,
  reusable React pages/components, ESLint, and automated tests.
- Availability: health endpoint reports the API and MongoDB state separately.

## 6. System architecture

```mermaid
flowchart TB
  subgraph Client["Browser client"]
    Router["React Router"]
    Views["Role-aware pages<br/>forms, tables, charts"]
    Http["Axios API client<br/>cookie credentials + CSRF header"]
    Router --> Views --> Http
  end
  subgraph Server["Node.js / Express"]
    Middleware["Helmet, CORS, Morgan,<br/>JSON parser, error handler"]
    Auth["JWT cookie authentication<br/>CSRF validation"]
    Scope["Role and resource authorization"]
    Routes["REST route modules"]
    Logic["Risk, notification,<br/>dashboard/report logic"]
    Middleware --> Auth --> Scope --> Routes --> Logic
  end
  DB[("MongoDB<br/>Mongoose schemas/indexes")]
  Http -->|"HTTP(S) /api"| Middleware
  Logic <--> DB
```

In development, Vite serves the client and proxies `/api` requests to Express.
In production, the frontend and API are separate deployable processes; the
repository does not prescribe a hosting provider.

## 7. Use-case diagram

```mermaid
flowchart LR
  Admin([Admin])
  Principal([Principal])
  HOD([HOD])
  Mentor([Faculty / Mentor])
  Student([Student])
  Admin --> U1((Manage departments and accounts))
  Admin --> U2((Manage profiles and assignments))
  Admin --> U3((View audit logs and reports))
  Admin --> U4((Manage academic settings))
  Principal --> U5((View institution aggregates))
  Principal --> U6((View thresholded feedback analytics))
  HOD --> U7((Manage department records and assignments))
  HOD --> U8((Monitor requests and department metrics))
  Mentor --> U9((View assigned students))
  Mentor --> U10((Record sessions and follow-ups))
  Mentor --> U11((Respond to student requests))
  Mentor --> U12((Review permitted academic support indicators))
  Student --> U13((View own profile and academic data))
  Student --> U14((Submit and track support request))
  Student --> U15((Submit feedback))
  Student --> U16((View student-visible session information))
```

The diagram summarizes principal UI capabilities; actual access is enforced
per API route and record, not solely by the frontend.

## 8. Database ER diagram

```mermaid
erDiagram
  DEPARTMENT ||--o{ USER : department
  DEPARTMENT ||--o{ STUDENT : groups
  DEPARTMENT ||--o{ FACULTY : groups
  USER ||--o| STUDENT : linked_profile
  USER ||--o| FACULTY : linked_profile
  DEPARTMENT ||--o{ SUBJECT : owns
  STUDENT ||--o{ ATTENDANCE_RECORD : attends
  SUBJECT ||--o{ ATTENDANCE_RECORD : session_for
  USER ||--o{ ATTENDANCE_RECORD : recorded_by
  STUDENT ||--o{ ACADEMIC_RECORD : assessed
  SUBJECT ||--o{ ACADEMIC_RECORD : assessed_in
  STUDENT ||--o{ SEMESTER_RESULT : receives
  STUDENT ||--o| STUDENT_ACADEMIC_SUMMARY : summarized_by
  USER ||--o{ MENTOR_ASSIGNMENT : mentor_or_mentee
  STUDENT ||--o{ SUPPORT_RISK_ASSESSMENT : assessed
  USER ||--o{ MENTORING_SESSION : mentor_or_student
  USER ||--o{ STUDENT_REQUEST : requester_or_mentor
  USER ||--o{ FEEDBACK : restricted_identity_reference
  USER ||--o{ NOTIFICATION : recipient
  USER ||--o{ AUDIT_LOG : actor
  USER ||--o{ ACADEMIC_SETTINGS : updated_by
```

**Main records:** `User` is the authentication identity; `Student` and
`Faculty` are linked profiles. `MentorAssignment` holds active assignment and
reassignment history. `AttendanceRecord`, `AcademicRecord`, and
`SemesterResult` reference student profiles and (where relevant) subjects.
`StudentAcademicSummary` holds a backlog summary. Session and request records
reference users and departments. Feedback submitter/mentor/department and
confidential comments are excluded by default projections. Notifications have
one recipient; audit logs identify an actor and affected entity.

## 9. Module descriptions

### Authentication and account management

Passwords are hashed with bcryptjs. Login issues a 15-minute HS256 JWT in the
`mentor_session` HttpOnly cookie. For each authenticated request, the API
loads the current account and checks status and token version. Role comes from
the database, not a client request body. Unsafe requests use a signed
double-submit CSRF token. New accounts use one-time setup tokens; delivery is
not automated.

### Student, faculty, and assignment management

Student and faculty profiles link to users and departments. Admin access is
institution-wide; HOD operations are department-scoped. Assignments require
department compatibility and available mentor capacity. A partial unique
index allows at most one active assignment per student. Reassignment requires
explicit confirmation and preserves history.

### Academic records and Student 360

Attendance records are unique by student, subject, and session date.
Attendance is attended sessions divided by conducted sessions. A zero-session
value is unavailable rather than 0%. Academic data validates marks, maximum
marks, assignment counts, and ranges. Some transaction-backed operations
require MongoDB replica-set or mongos support. The student academic-records
view is read-only and derives its records from the authenticated account. The
current academic schema stores internal marks, semester percentages/results,
and an optional backlog count; it does not store SGPA/CGPA, credits, external
marks, or grade points. The interface therefore reports those values as
unavailable and does not synthesize marksheet downloads or GPA trends.

### Mentoring, requests, feedback, and notifications

Mentors record student-visible summaries separately from private notes.
Students create requests; assigned mentors respond and update valid status
transitions. Feedback is unique for a student/mentor/academic period.
Confidential comments and identity are not part of ordinary analytics.
Notifications are scoped to their recipient.
The student My Mentor page reads the authenticated student's active mentor
assignment and paginated session history. Appointment preferences are stored
on the existing Meeting Request record and do not create a scheduled session;
the mentor must schedule it separately. Session feedback is stored once on a
completed mentoring session. Existing session records can optionally include
end time, meeting mode, location, and a validated HTTPS join link. The
application has no attachment-upload or email-reminder service, so these are
not represented as available actions.

### Leadership analytics, reports, audit

HOD dashboards are limited to the authenticated department. Principals get
aggregate information and read-only views. Reports are filtered server-side
and CSV values are protected against common spreadsheet formula injection.
Audit events capture actor/action/entity/time and safe metadata; secrets and
confidential free text must not be copied to the audit stream.

### Support-risk service

The service applies versioned thresholds to actual source records, stores the
factor explanations, configured bands, source coverage, and suggestions. It
withholds a final score when a required source is missing, incomplete, or
conflicting; missing data is never scored as zero. The student page includes
record diagnostics and only displays the institution's attendance minimum
when configured. The default score maximum is 95 points, calculated from the
configured factor rules. Assignment due dates are not modeled, so overdue
counts are not claimed. It is an early-support indicator, not a clinical,
scientific, or punitive decision tool.

## 10. Implementation methodology

The project is organized as npm workspaces: `client` for the Vite/React
single-page application and `server` for the Express API. The server separates
route modules, middleware, Mongoose models, and reusable services. UI pages
consume the API through a shared Axios module. Database constraints and
server-side checks protect data integrity and role boundaries. Tests are
implemented with the Node test runner/Supertest on the server and Vitest,
Testing Library, and jsdom on the client.

## 11. Testing and results

The final documentation verification used the actual project scripts:

| Command | Observed result |
|---|---|
| `npm test` | Passed: 123 backend tests and 20 frontend tests; no failures. |
| `npm run lint` | Passed. |
| `npm run build` | Vite production build succeeded. It warned that the main minified client bundle was approximately 895 kB, over the 500 kB advisory threshold. |
| `npm audit --omit=dev --audit-level=moderate` | Zero production dependency vulnerabilities at the time checked. |
| `npm audit --audit-level=moderate` | Two moderate advisories remain in development-only Vitest / `@vitest/mocker` dependencies. |
| Isolated API workflow | A fictional-data integration workflow passed on a temporary MongoDB replica set for provisioning, assignments, role scopes, academic/risk data, mentoring, requests, feedback, leadership aggregates, reports, audit, and notifications. The named test database was dropped after the run. |
| Browser smoke check | Login rendered at 375 px with no horizontal overflow. This was not a complete accessibility/browser audit. |

These are observed test runs, not a guarantee of production security or
readiness. The one-off API integration script is not currently a committed,
repeatable CI test.

## 12. Limitations

- Support-risk rules have not been empirically validated and do not use ML.
- Deployment, email/SMS delivery, scheduled backup, retention, and
  disaster-recovery implementations are not part of the repository.
- A standalone MongoDB deployment cannot execute operations requiring
  transactions; use a replica set or mongos.
- Two moderate development-only test-dependency advisories were present at the
  time of this report; production audit was clean.
- The production build's main bundle is large and should be code-split.
- Full accessibility, cross-browser, load, and external security testing have
  not been performed.

## 13. Conclusion and future scope

The application provides an integrated, role-aware workflow for student
monitoring and support. Its distinguishing support indicator is explainable
and abstains when required information is absent. Next work should prioritize
operational security and quality: resolve development dependency advisories,
reduce the client bundle, implement and test automated backups, add a durable
email delivery integration, create repeatable end-to-end tests, and conduct a
formal accessibility and security assessment. Any changes to support-risk
thresholds require institutional review and should preserve a human,
non-punitive support process.

## References

1. MongoDB Manual, *Transactions*: <https://www.mongodb.com/docs/manual/core/transactions/>
2. Mongoose Documentation, *Models and Schemas*: <https://mongoosejs.com/docs/>
3. Express Documentation: <https://expressjs.com/>
4. React Documentation: <https://react.dev/learn>
5. Node.js Documentation: <https://nodejs.org/docs/latest/api/>
6. OWASP Cheat Sheet Series, *Authentication*: <https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html>
7. OWASP Cheat Sheet Series, *Cross-Site Request Forgery Prevention*: <https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html>
8. OWASP Cheat Sheet Series, *Password Storage*: <https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html>
