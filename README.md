# NexusCRM Enterprise

NexusCRM Enterprise is a web-based customer relationship management system for organizing customer information and tracking sales work in one place. It combines a React dashboard and data-entry interface with a JavaScript REST API and a MySQL database.

This README is both the project reference and a presentation-ready summary of the system: its purpose, users, features, architecture, data model, security approach, setup, and suggested demo flow.

## Project at a glance

| Area | Summary |
| --- | --- |
| Project type | Full-stack CRM web application |
| Intended users | Administrators and sales teams |
| Frontend | React 18, Vite, Chart.js |
| Backend | Node.js 18+, Express 4 |
| Database | MySQL 8+, accessed with mysql2 |
| Frontend URL | http://127.0.0.1:5173 |
| API URL | http://127.0.0.1:5000 |
| API prefix | `/api` |

## Purpose and objectives

Sales teams often keep prospects, company details, communications, and follow-up work in separate tools. A CRM brings those records together so users can understand customer relationships, follow opportunities through the sales pipeline, and track their next actions.

NexusCRM is designed to:

- Keep customer, company, prospect, and sales opportunity records organized.
- Track leads from initial contact through qualification and conversion.
- Make follow-up tasks and customer interactions visible.
- Summarize sales activity and pipeline performance with dashboards and analytics.
- Provide a single authenticated workspace backed by a relational database.

## Users and roles

- **Admin:** Signs in to the CRM workspace and has access to protected CRM API routes.
- **Sales Manager, Account Executive, SDR:** Available as CRM team roles in the database and used for record ownership and assignment.

The current React sign-in flow is for administrators. The protected API rechecks that the signed-in user is an active Admin. Team-member administration is available in the preserved legacy interface/API, rather than as a dedicated React navigation screen.

## Main features

### React workspace

- **Dashboard:** Summary metrics for contacts, companies, active leads, deals, pipeline value, won revenue, pending tasks, and overdue tasks; charts show pipeline by stage and monthly performance.
- **Contacts:** Search, browse, add, edit, and delete contact records.
- **Companies:** Manage company details, industry, location, revenue, and employee count.
- **Leads:** Track prospects by source, status, priority, estimated value, and assignee.
- **Deals:** Manage opportunities and update deal stages.
- **Tasks:** Assign and track follow-up work; mark tasks done or reopen them.
- **Activities:** Record calls, meetings, emails, demos, and follow-ups.
- **Notes:** Store notes associated with contacts, companies, or deals.
- **Analytics:** Explore contact, revenue, pipeline, lead-source, and deal outcome charts over selectable date ranges; export analytics data as CSV.
- **Workspace controls:** Admin sign-in/sign-out, session restoration, light/dark theme, connection retry, and session-expiry handling.

List screens include search, pagination, and create/edit/delete actions where applicable.

### Additional backend and legacy functionality

The backend preserves additional CRM capabilities beyond the React navigation, including global search, lead conversion, user creation and activation, database health checks, and reseeding. The Node.js backend also serves a preserved legacy interface at http://127.0.0.1:5000.

## Architecture

```text
Browser
  React + Vite (127.0.0.1:5173)
       |
       | /api requests through the Vite development proxy
       v
  Express REST API (127.0.0.1:5000)
       |
       | mysql2 connection pool
       v
  MySQL 8+ (nexus_crm)
```

The browser UI is responsible for navigation, forms, charts, and user feedback. The Express service handles authentication, validation, API behavior, and database queries. MySQL stores CRM records and their relationships. The API also serves the preserved legacy interface.

## Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 18, Vite, JavaScript, Chart.js, react-chartjs-2 |
| Backend | Node.js ES modules, Express 4 |
| Database connectivity | mysql2 |
| Data storage | MySQL 8+, InnoDB, `utf8mb4` |
| Tests | Node.js built-in test runner |

## Database model

The schema is defined in [`backend/database.sql`](backend/database.sql). It contains nine tables:

| Table | Purpose |
| --- | --- |
| `users` | CRM users, roles, active status, and password hashes |
| `companies` | Organization details and assigned owner |
| `contacts` | People and their company relationship |
| `leads` | Prospects, qualification status, source, priority, and conversion references |
| `deals` | Sales opportunities, value, stage, close dates, and related company/contact |
| `tasks` | Follow-up work and optional links to users and CRM records |
| `activities` | Calls, meetings, emails, demos, and other customer interactions |
| `notes` | Notes linked to contacts, companies, or deals |
| `crm_settings` | Workspace and authentication setup settings |

Foreign keys connect records such as contacts to companies, deals to companies and contacts, and tasks and activities to their related CRM records. The schema includes indexes for common lookups and sample CRM data for demonstration.

## Security and credentials

- CRM API routes require an authenticated, active Admin session.
- Sessions use a signed, HttpOnly cookie with an eight-hour lifetime.
- Passwords are stored as scrypt hashes, not plaintext.
- Failed sign-in attempts are throttled.
- The last active Admin cannot be deactivated through the user toggle endpoint.
- Local database configuration and session-signing key files are private and excluded from Git.

### Local demonstration login

For a new database, or when the app performs the pending initial-admin setup, the local development login is:

- **Email:** `Goransh@nexuscrm.io`
- **Password:** `Admin123!`

This is a demo credential, not a production secret. Change it before exposing the app to a network or using real customer information. From the `backend` folder, run `npm.cmd run reset-admin` to set a new random password; the generated password is printed in that terminal.

## Requirements

- Node.js 18 or newer, with npm.
- MySQL 8 or newer, running locally or reachable from the machine.
- A MySQL account that can create the CRM database and tables.
- Windows for the included `RUN_CRM.bat` launcher. The frontend and backend can also be started manually in terminals.

## Run on Windows

1. Start the MySQL service.
2. From the project folder, run `RUN_CRM.bat`.
3. On first setup, enter the MySQL host, port, username, password, and database name when prompted. The default database name is `nexus_crm`.
4. The bootstrap process creates/initializes the schema, configures the initial admin if needed, and stores local database settings in `backend/crm_config.json`.
5. Open http://127.0.0.1:5173 and sign in.

Keep `backend/crm_config.json` and `backend/session.key` private. Do not share or commit them.

### Start manually

In the first PowerShell terminal:

```powershell
cd D:\crm\NexusCRM-React\backend
npm.cmd install
npm.cmd run bootstrap
npm.cmd start
```

In a second PowerShell terminal:

```powershell
cd D:\crm\NexusCRM-React\frontend
npm.cmd install
npm.cmd run dev
```

Useful backend commands (run from `backend`):

```powershell
npm.cmd test
npm.cmd run reset-admin
npm.cmd run init-db
```

`init-db` recreates schema and sample data; it is destructive to existing CRM records. Use it only when you intend to reset the database.

## Suggested presentation and demo flow

1. **Introduce the problem:** Customer details, sales prospects, and follow-up activities need a shared place to be tracked.
2. **Explain the solution:** NexusCRM connects a browser-based workspace to a REST API and MySQL database.
3. **Show the dashboard:** Point out pipeline, revenue, lead, and task metrics.
4. **Demonstrate the sales workflow:** Create or review a lead, manage a contact/company, advance a deal stage, and add a follow-up task or activity.
5. **Show analytics:** Change the reporting range, discuss pipeline/revenue charts, and export a CSV.
6. **Close on implementation:** Review the architecture, related database tables, session security, and local setup.

## Current scope and known limitations

- The React interface includes the dashboard, seven CRM record screens, and analytics described above.
- Additional legacy capabilities remain available through the preserved interface and backend routes; they are not all represented as React screens.
- Local MySQL setup requires valid credentials with database/schema permissions.
- The provided demo admin password is intentionally simple for local presentation use and should be rotated before deployment.
- The project is configured for local development; production hosting, TLS termination, production secrets management, and operational monitoring must be configured separately.
