# Phase 1 architecture

This repository is an npm-workspaces monorepo with a Vite/React client and an
Express/Mongoose API. The API starts even if MongoDB is unavailable so its
health endpoint can report a degraded state instead of hiding an outage.

## Health contract

`GET /api/health` returns the API and MongoDB status. It responds with `200`
when MongoDB is connected and `503` when it is not. The client displays that
reported state in the application header.

## Phase 1 scope

- Responsive application shell, accessible navigation, and light/dark themes.
- Express API with explicit CORS, security headers, request logging, JSON
  errors, and a 404 response.
- MongoDB connection configured only through `MONGODB_URI`.
- Mentor, mentee, check-in, support-plan, and report pages are roadmap
  placeholders; student records and dashboard statistics are not fabricated.

## Phase 2 authentication and access control

- Users have an institutional email, bcrypt password hash, role, optional
  department reference (required for HOD, Faculty/Mentor, Student), account
  status, timestamps, and token version. Password hashes and token versions
  are excluded from default model projections and safe API responses.
- Login uses a 15-minute HS256 JWT in an HttpOnly, SameSite=Lax cookie. In
  production the cookie is Secure. Logout increments the user's token version
  to revoke the session.
- State-changing authentication requests require an HMAC-signed,
  double-submit CSRF token. The explicit CORS allow-list and credentials
  support the same-site Vite proxy setup.
- Authentication reloads the current user from MongoDB for each request;
  status and role are never accepted from request bodies or trusted from JWT
  role claims. Role and scope checks are enforced by Express middleware.
- Admin/Principal can read all initial student/department records. HOD is
  limited to their department. Faculty/Mentor is limited to active assignments
  in their own department. Students can read only their own account.
- Demo-user creation is off by default and requires development mode, an
  explicit feature flag, a loopback request, CSRF validation, and MongoDB.
  One-time setup tokens are returned once; passwords are never returned.

## Phase 3 administration

- Admin-only REST APIs manage departments, non-admin institutional accounts,
  academic-year settings, and dashboard aggregates. Lists use bounded
  pagination and escaped case-insensitive search; API responses use explicit
  safe projections.
- Department codes and names are unique. HOD references must resolve to an
  active HOD belonging to the same department, and one HOD cannot lead
  multiple departments.
- New and reset account credentials use random one-time setup tokens. Only
  token hashes and expirations are stored. Password setting atomically
  consumes the token, hashes the new password, and revokes existing sessions.
  The UI never receives a plaintext password or password hash.
- Mutations write audit events used by the admin dashboard. If the database
  contains no activity, the dashboard renders an explicit empty state.
- Management modules in the client provide functional search, filters,
  pagination, edit/create forms, and deactivation confirmation. They remain
  restricted by API checks even if a user bypasses the UI.

## Phase 4 student, faculty, and mentor management

- Student and faculty profile documents link to role-checked institutional
  users and departments. Profile IDs (not User IDs) are used by the new
  management routes. Mutations require both an authenticated Admin/HOD session
  and CSRF validation. Admins may query institution-wide; HOD queries and
  mutations are restricted to their own department. Other roles are denied.
- `GET/POST /api/students`, `GET/PATCH/DELETE /api/students/:studentId`, and
  `POST /api/students/import` provide profile CRUD, filters/search, pagination,
  soft deactivation, and CSV import. Import accepts JSON
  `{ "departmentId": "...", "csv": "..." }`; all rows are parsed and validated
  before insertion. Student/faculty profile creation accepts `userId` for an
  existing linked account, or `fullName` and `institutionalEmail` to provision
  a least-privilege Student or Faculty/Mentor account. Provisioned accounts
  receive a random password and a 24-hour, one-time password-setup token;
  only its hash is stored. The token is returned only to the authorized
  Admin/HOD creating the profile. CSV rows can omit `userId` to provision
  student accounts in the same import.
- The Admin/HOD student list also supports `academicYear`, `section`,
  `mentorId`, account `status`, `sortBy`, and `sortOrder` query filters. It
  returns paginated records with department/account status and current mentor
  details, full-scope total/active/inactive account counts, and available
  section options. Course/program is read from the existing `profileInfo`
  metadata (`course`, then legacy `program`) rather than a duplicate student
  collection or new profile field.
- Student creation accepts allowlisted personal/cohort fields in `profileInfo`,
  provisions the linked account using a one-time 24-hour password setup token,
  and can optionally create an official semester result, backlog summary, and
  mentor assignment using existing records. Registration number and
  institutional email are protected by database unique indexes. Student account
  status is synchronized with profile status; inactive accounts can set a
  password but remain blocked from login until an authorized administrator
  activates the account.
- Student profile edits update the same Student document read by the student
  portal. Name and institutional email changes are mirrored to the linked User
  account; department and account-status changes are also synchronized. A
  department move requires an active destination department and no active
  mentor assignment, unless the assignment is moved/reassigned at the same
  time through the assignment workflow. Registration/email uniqueness errors
  return a conflict response. Password fields and hashes are never accepted or
  included in student profile responses.
- `GET/POST /api/faculty`, `GET/PATCH/DELETE /api/faculty/:facultyId`, and
  `GET /api/faculty/:facultyId/workload` manage faculty profiles and capacity.
- `GET /api/assignments`, `GET /api/assignments/unassigned`,
  `POST /api/assignments` (`{ "studentId": "...", "facultyId": "..." }`),
  `POST /api/assignments/bulk` (`{ "assignments": [...] }`),
  `POST /api/assignments/:assignmentId/reassign` (requires
  `{ "facultyId": "...", "confirmed": true }`, with optional `departmentId` for
  a scoped department move), `PATCH /api/assignments/:assignmentId` (assignment
  date), `DELETE /api/assignments/:assignmentId` (unassign and record an end
  timestamp), and
  `GET /api/assignments/:assignmentId/history` expose assignment operations.
  Lists return `{ "data": [...], "pagination": ... }`; details and writes use
  `{ "data": ... }`. Assignment capacity is reserved atomically and the
  database enforces one active mentor per student.
- Lists also expose `items` as an alias of `data`. For the already-built
  assignment client, `POST /api/mentor-assignments` accepts
  `{ "studentIds": ["..."], "mentorId": "..." }`; IDs may be profile IDs or
  linked User IDs. It resolves both to the same scoped profile records and
  applies the same CSRF, department, duplicate, and workload checks as the
  canonical assignment routes.
- Mutations write audit events. Student/faculty deactivation is soft; students
  with an active assignment and faculty with active mentees cannot be
  deactivated until reassigned. Profile name/email edits synchronize to the
  linked User account; deactivating a profile also deactivates that account
  and increments its token version to revoke existing sessions.
