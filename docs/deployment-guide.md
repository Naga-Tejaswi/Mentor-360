# Deployment guide

This is a practical, provider-neutral guide for deploying the React client, the
Express API, and MongoDB. The repository has no provider-specific deployment
configuration and has not been deployed by this project. Adapt these steps to
the chosen hosting provider and institutional security policy.

## 1. Production layout

Use three managed components:

1. **React static site** serving the output of `npm run build`.
2. **Node.js API service** running the server workspace on the provider's
   assigned port.
3. **MongoDB replica set or compatible managed deployment**. Some multi-record
   operations use transactions; standalone MongoDB is insufficient for those
   operations.

Prefer serving the frontend and API on the same site or same registrable
domain, for example `https://support.example.edu` and
`https://api.support.example.edu`. The authentication cookie currently uses
`SameSite=Lax`; unrelated frontend/API sites may not send the cookie on
cross-site API requests. Do not solve this by weakening cookie or CORS
settings. If a truly cross-site design is required, review cookie
`SameSite=None; Secure`, CSRF protections, and credentialed CORS together, then
implement and test that change before deployment.

## 2. Production environment variables

Configure these values in the hosting provider's secret/environment-variable
manager, not in source control:

| Variable | Production guidance |
|---|---|
| `PORT` | Use the port supplied by the API host; the application defaults to `5000` for local development. |
| `MONGODB_URI` | Use the managed replica-set connection URI, least-privilege database credentials, TLS, and the intended production database. Do not put this URI in the client. |
| `CORS_ORIGIN` | Exact comma-separated browser origins only, including `https://`; do not use `*` with credentials. |
| `JWT_SECRET` | New random secret of at least 32 characters. Keep private and rotate through a planned session-invalidation procedure. |
| `CSRF_SECRET` | A separate random secret of at least 32 characters. Do not reuse the JWT secret. |
| `NODE_ENV` | Set to `production` so authentication cookies are Secure. |
| `ENABLE_DEMO_ACCOUNTS` | Set to `false`; do not provision development demo users in production. |
| `FEEDBACK_ANONYMOUS` | Set according to an approved institutional privacy policy; the example default is `true`. |
| `FEEDBACK_MIN_RESPONSES` | Set an institution-approved minimum for suppressing small feedback groups. The example uses `5`; this value does not guarantee anonymity against inference. |
| `SUPPORT_RISK_RULE_VERSION` | Set the approved rule identifier and change it whenever thresholds change. |
| `SUPPORT_RISK_RULES_JSON` | Optional JSON thresholds. Validate the JSON and descending thresholds before release; otherwise use the implemented defaults. |
| `VITE_API_URL` | Build-time client API base URL. Use `/api` with a reverse proxy/same-origin API route, or the exact API URL only when the cookie deployment is compatible with `SameSite=Lax`. |

The client `.env` values are included in the compiled browser bundle. Never
place credentials, tokens, signing secrets, or the MongoDB connection string
in a `VITE_*` variable.

## 3. HTTPS, cookies, CORS, and CSRF

- Require HTTPS at the public edge and between services where supported.
- Confirm production API responses set the `mentor_session` cookie with
  `HttpOnly`, `Secure`, `SameSite=Lax`, path `/api`, and its short lifetime.
- The CSRF cookie is signed and paired with the `X-CSRF-Token` header for
  unsafe requests. Confirm the deployment does not strip either cookie or
  header.
- Restrict `CORS_ORIGIN` to the exact frontend origin(s); the API uses
  credentialed CORS. Never combine credentials with wildcard origins.
- Ensure reverse-proxy forwarded headers, TLS termination, and host routing
  are configured according to the provider. Do not expose the database to the
  public internet.
- Use only approved domains and origins; test login, password setup, logout,
  and authenticated API requests from the deployed browser origin.

## 4. Build and deploy the frontend

From the repository root, configure the production `VITE_API_URL` before
building, then run:

```powershell
npm ci
npm run lint
npm test
npm run build
```

Publish the client workspace's `dist` directory as a static site. Configure
history/API routing so:

- Client-side paths such as `/login`, `/students/:id`, and `/reports` return
  `index.html`.
- `/api/*` requests are forwarded to the API service if using a same-origin
  setup.
- Static assets are served with appropriate cache headers, while the HTML
  entry document is revalidated so deployments do not leave clients pinned to
  stale bundle filenames.

The current build succeeds but reports a main JavaScript chunk around 895 kB
minified. Consider code splitting and re-run the build before production.

## 5. Deploy the API

Install dependencies from the lockfile and start the server workspace with
the host's process manager. The server package defines `start` and `dev`
scripts; production must use the non-watch start command:

```powershell
npm ci
npm run start --workspace server
```

Set all production environment variables before starting. Configure the
provider health check to call `GET /api/health`; it returns 200 when MongoDB is
connected and 503 when disconnected. Collect server logs securely. Do not
enable verbose/debug logging that could record secrets or confidential
content. Apply least-privilege network policies between API and database.

## 6. Database indexes, migrations, and backups

Mongoose schema indexes include uniqueness constraints for identities and
domain rules such as one active mentor assignment per student. Before
production writes:

1. Take a database backup.
2. Review schema/index changes and validate them on a staging database.
3. Create/verify indexes with a controlled deployment process; unique index
   creation can fail if existing data violates the constraint.
4. Confirm the cluster supports transactions and test transaction-backed
   workflows.
5. Restrict database credentials and network access to the API and approved
   operators.

The repository does not include scheduled backup automation. Configure
provider-managed encrypted backups or a protected backup job, define retention
and recovery objectives, and regularly test restoring into an isolated
environment. For environments with MongoDB Database Tools installed, a manual
logical dump can be made with:

```powershell
mongodump --uri="$env:MONGODB_URI" --out="D:\secure-backups\mentor-$(Get-Date -Format yyyyMMdd-HHmmss)"
```

Treat backup files as sensitive personal data: encrypt at rest and in transit,
restrict access, keep them outside the web root and repository, and test
restore before relying on them. The example command and backup target were
not executed or validated in this workspace.

## 7. Deployment verification checklist

- [ ] Production secrets are unique, strong, private, and not copied from
      `.env.example`.
- [ ] `NODE_ENV=production`; demo account creation is disabled.
- [ ] `MONGODB_URI` targets the intended TLS-enabled replica set and database.
- [ ] Database network access is limited and indexes are verified.
- [ ] `CORS_ORIGIN` contains only the intended HTTPS frontend origins.
- [ ] Cookie and CSRF behavior works from the deployed browser origin.
- [ ] `GET /api/health` reports API and database connectivity accurately.
- [ ] Login, logout, password setup, role denials, and inactive-user checks
      work using non-demo test accounts.
- [ ] HOD department boundaries, mentor assignment boundaries, student
      self-access, and Principal aggregate privacy are tested.
- [ ] CSV export has been checked for scope and formula escaping.
- [ ] Backup and restore have been tested in an isolated environment.
- [ ] Error monitoring, alerting, retention, incident response, and
      least-privilege operator access are configured.
- [ ] No actual credentials, setup tokens, student records, or confidential
      feedback appear in logs or public screenshots.

## 8. Rollback

Keep the previous frontend build available and deploy API changes in a way
that permits reverting application artifacts. Take a verified backup before
schema/index changes. Do not roll back by deleting production data or disabling
security controls. If a secret is exposed, rotate it and invalidate affected
sessions through an approved incident process.
