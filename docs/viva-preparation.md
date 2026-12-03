# Viva preparation

Answers are grounded in the current repository. If asked about a feature listed
as a limitation, describe it as future work rather than claiming it exists.

## Project-specific questions and answers

### 1. Why did you select this project?

I selected it because student support depends on multiple connected
activities—academic monitoring, mentor assignments, requests, and follow-up.
The project explores how to bring those workflows together while keeping
student information scoped to authorized users.

### 2. What problem does the project address?

Support details may be scattered across attendance, academic records, and
mentoring communication. The application stores these workflows in one
role-aware system and provides summaries to help authorized staff coordinate
human support.

### 3. What is the proposed solution?

A React client communicates with an Express REST API. Mongoose persists
institutional users and support records in MongoDB. The API authenticates
users and applies role, department, assignment, and record-level access rules.

### 4. Why is the project called “Intelligent”?

The current implementation provides a deterministic, explainable
support-risk indicator from recorded attendance and academic values. It does
not use artificial intelligence or machine learning. “Intelligent” should not
be interpreted as a scientifically validated prediction.

### 5. What are the five roles?

Admin, Principal, HOD, Faculty/Mentor, and Student. API checks limit each
role's data and operations. For example, HOD access is department-scoped,
mentors need an active assignment for student details, and students can access
their own records.

### 6. Why did you choose the MERN stack?

MongoDB and Mongoose provide document persistence and schema validation;
Express and Node.js implement REST endpoints; React supports reusable,
interactive pages. JavaScript is used across client and server, which keeps
the student project stack approachable.

### 7. Explain the architecture briefly.

The browser renders the React application and makes credentialed API calls.
Express middleware handles security headers, CORS, logging, authentication,
CSRF, authorization, and errors. Route modules call Mongoose models and
services, which read and write MongoDB.

### 8. What is a React component?

A React component is a reusable unit that renders part of the interface. In
this project, the shell, login, dashboards, profile pages, and management
pages are components; pages obtain data through the shared API module.

### 9. How does routing work?

React Router maps URLs to pages. Protected route wrappers check current
authentication and allowed roles to improve navigation. The API independently
enforces authorization, so hiding a route is not treated as a security
control.

### 10. What is the purpose of the application shell?

The shared shell provides consistent navigation, page context, user controls,
and theme handling across authenticated workspace pages.

### 11. What does Express middleware do?

Middleware runs during request handling. This application uses middleware
for security headers, CORS, request logging, JSON parsing, cookie parsing,
authentication, role authorization, CSRF validation, and centralized error
responses.

### 12. How does the health endpoint work?

`GET /api/health` reports API status and Mongoose connection state separately.
It returns HTTP 200 when MongoDB is connected and 503 when it is disconnected,
so an API process running without a database is not reported as fully healthy.

### 13. How are MongoDB relationships represented?

Documents store ObjectId references. `Student` and `Faculty` profiles link to
`User` and `Department`; attendance and academic records link to student
profiles and subjects; mentor assignments link mentor/student users and
profile documents.

### 14. Why have separate User and Student/Faculty models?

`User` represents authentication identity, role, account status, and
department. Student and faculty profile models hold role-specific academic or
workload fields. Keeping those concerns separate allows a consistent login
identity while maintaining different profile data.

### 15. What is a Mongoose schema?

A schema describes a document's fields, types, validation, references,
defaults, timestamps, and indexes. Mongoose uses it to validate model
operations before persistence, while MongoDB indexes add database-level
constraints.

### 16. How does login work?

The API validates credentials, compares the submitted password with the
bcrypt hash, and checks that the account is active. It signs a short-lived JWT
and sends it in an HttpOnly cookie. Authenticated requests reload the user
from MongoDB.

### 17. Why use JWT in an HttpOnly cookie?

The signed JWT carries a short-lived session identifier and is not exposed to
ordinary JavaScript through `document.cookie` because it is HttpOnly. The
cookie is SameSite=Lax and Secure in production. It is not stored in
localStorage.

### 18. How does logout invalidate a session?

Logout updates the account's token version and clears the session cookie.
Authentication compares the JWT version with the current database value, so
the old token is no longer accepted.

### 19. What is CSRF and how is it addressed?

CSRF is an attack that tries to cause an authenticated browser to send an
unwanted state-changing request. The API issues a signed double-submit token;
unsafe requests must provide the matching `X-CSRF-Token` header and cookie.

### 20. How does role-based access control work?

Authentication middleware loads the current user. Role middleware checks
allowed roles, and domain helpers further check the department, student
ownership, or active mentor assignment. These checks occur on the API rather
than trusting client-supplied role or profile IDs.

### 21. What is the difference between authentication and authorization?

Authentication determines who the caller is. Authorization determines
whether that authenticated caller may perform a particular action or see a
specific record.

### 22. How does mentor assignment work?

An authorized Admin or HOD selects an eligible student and faculty mentor.
The server checks department compatibility, account/profile status, and
capacity. A partial unique index prevents more than one active assignment per
student. Reassignment requires explicit confirmation and retains history.

### 23. How is concurrent mentor capacity protected?

The assignment workflow reserves capacity with a conditional atomic database
update, and the active assignment uniqueness rule is backed by a database
index. Operations that need multiple writes to succeed together use MongoDB
transactions; the database must support replica sets or mongos.

### 24. How is attendance percentage calculated?

It is the number of attended sessions divided by the number of conducted
attendance records, multiplied by 100. If no sessions exist, percentage is
unavailable, not zero.

### 25. How are duplicate attendance records prevented?

The database has a unique compound index for student, subject, and session
date. A duplicate write is rejected rather than silently creating a second
record.

### 26. How does the risk score work?

The service scores attendance, internal assessment, assignment completion,
and backlog count using configurable threshold bands. It sums the component
points and caps the result at 100, then maps it to one of four support-need
categories. The current default rules total at most 95 points, and the UI
displays the actual configured maximum rather than labelling that score out of
100. The student view also shows record coverage, incomplete fields, semester
and subject details when recorded, configured attendance eligibility, and the
threshold bands used for each factor. The assessment uses authenticated
student identity and does not accept a client-selected student ID.

### 27. What happens when risk input is missing?

The service returns “Insufficient Data” and records which components are
missing. It does not substitute zero for missing attendance, marks,
assignments, or backlog information.
Incomplete records and conflicting backlog summary/subject values are
identified separately and do not produce a final score. Assignment due dates
are not stored by the current academic record model, so overdue counts are not
reported.

### 28. Can risk thresholds be changed?

Yes. The server reads optional rule arrays from `SUPPORT_RISK_RULES_JSON` and
validates their ordering and minimum threshold. `SUPPORT_RISK_RULE_VERSION`
labels the rule set stored with each assessment and should be changed whenever
thresholds change.

### 29. Is the support-risk score a prediction?

No. It is a deterministic early-support indicator over entered records. The
thresholds have not been established as scientifically predictive. The score
must not be used by itself for punishment or high-stakes decisions.

### 30. How is feedback privacy handled?

Feedback submitter, mentor, department references, and confidential comments
are excluded by default projections. Ordinary analytics return aggregates;
Principal access is aggregate-only. Admin/HOD serious-concern review is
restricted, and HOD review is department-scoped. Small groups below the
configured response minimum are suppressed.

### 31. Does the system guarantee anonymous feedback?

No system can guarantee anonymity against every inference. The application
omits identity from ordinary views when anonymous feedback is enabled and
suppresses small analytics groups. Privacy also depends on institutional
policy, access control, and external information.

### 32. How are private mentor notes protected?

Private notes are stored separately from student-visible session summaries
and excluded from default model projections. Student serialization returns
the visible summary but not private notes. API access checks also apply.

### 33. How do you validate academic records?

The API validates marks against maximum marks, percentages and assignment
counts against allowed ranges, and records changes in audit history.
Incomplete values remain missing rather than being silently converted to
zero.

### 34. How are CSV imports and exports made safer?

Student and attendance imports validate expected columns and row values before
insertion. Report export is role-scoped on the server and escapes cell values
that begin with spreadsheet formula characters.

### 35. What are notifications used for?

In-app notifications alert recipients about relevant events such as mentor
assignment changes, request responses/status, follow-ups, meetings, support
alerts, and feedback-review actions. Listing and read updates are scoped to
the authenticated recipient.

### 36. What is recorded in audit logs?

Important actions are recorded with actor, action, entity type/ID, time, and
safe metadata. Passwords, tokens, private session notes, and confidential
feedback text must not be copied into audit events. Audit logs can be viewed
through the Admin-only endpoint.

### 37. What is pagination and why use it?

Pagination returns a bounded section of a collection instead of loading every
record. It limits response size and supports search/filter pages as datasets
grow.

### 38. What tests are included?

The server uses Node's built-in test runner and Supertest; the client uses
Vitest, Testing Library, and jsdom. The latest recorded full run passed 123
backend tests and 20 frontend tests. These tests do not replace production
penetration testing or a complete browser/accessibility audit.

### 39. What is the current limitation of MongoDB deployment?

The local standalone MongoDB service cannot execute transaction-backed
operations. Those features need a replica set or mongos. The API now returns
an explicit 503 explaining this topology requirement.

### 40. What are the main security controls?

Password hashing, short-lived JWT cookies, token-version revocation, inactive
account checks, CSRF protection, explicit credentialed CORS, Helmet headers,
login rate limiting, validation, safe serialization, scoped queries, unique
indexes, and formula-safe CSV exports.

### 41. What are the main limitations?

There is no email delivery or deployment configuration; transaction-backed
features need replica-set MongoDB; the score is not validated; accessibility
and browser testing are incomplete; the frontend bundle is large; and two
moderate development-only test dependency advisories remained at the last
audit.

### 42. What would you improve next?

I would first resolve the test dependency advisories, split the large client
bundle, automate database backup/restore verification, add repeatable
end-to-end CI coverage, and conduct formal accessibility and security
assessments. Email delivery and institution-approved retention workflows
would follow.

## 5–10 minute project presentation workflow

This outline is designed for roughly 7 minutes. Use fictional records and never
show real credentials or student data.

1. **Opening and problem (45 seconds):** Introduce the project and explain the
   problem of support records and follow-ups being spread across different
   workflows.
2. **Architecture (60 seconds):** Show the React client, Express API, and
   MongoDB diagram. Explain that authorization and data validation happen on
   the server.
3. **Roles and administration (60 seconds):** Show a demo Admin dashboard,
   department/account screens, and explain profile links and department scope.
4. **Assignment and student record (75 seconds):** Assign a fictional student
   to an eligible mentor, then open the authorized Student 360 page and show
   attendance and academic records. Note that duplicate records and
   out-of-range values are rejected.
5. **Mentoring and student support (75 seconds):** Record a mentoring session
   with separate student-visible summary/private notes. Switch to the student
   view, submit a support request, then show a mentor response/follow-up.
6. **Risk explanation (60 seconds):** Show score factors, thresholds,
   suggestions, rule version, and insufficient-data behavior. Emphasize that
   this is not machine learning or an automatic decision.
7. **Privacy and dashboards (60 seconds):** Show HOD department scope,
   Principal aggregate-only metrics, thresholded feedback analytics, and
   recipient notifications.
8. **Testing and limitations (45 seconds):** Report actual test counts and
   build/lint status. Mention transaction replica-set requirement, large
   bundle warning, development-only advisories, and future work.
9. **Close (20 seconds):** Summarize that the system coordinates support while
   preserving human judgment and access boundaries.

## Presenter checklist

- Use only fictional demo accounts and records.
- Never display setup tokens, passwords, database URIs, or secret values.
- Avoid claiming that the risk score is AI/ML or scientifically validated.
- Explain that HOD and mentor access is restricted by API checks.
- State test results and known limitations accurately.
- If live MongoDB transactions are demonstrated, use a test replica set.
