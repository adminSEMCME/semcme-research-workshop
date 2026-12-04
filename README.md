# SEMCME Research Workshop Series

Protected SEMCME Research Workshop Series site with SBS-style magic-link login, Constant Contact registration lookup, saved original Research Workshop content, and an admin editor.

## What Is Built

- Express/Node production app.
- 24-hour participant sessions with 15-minute one-use sign-in links.
- Constant Contact lookup by Research Workshop Series event ID and track key.
- PostgreSQL tables namespaced with `rws_*`.
- Staff admin page at `/admin` for editing workshop sections, links, videos, PDFs, and materials.
- Saved original Research Workshop content with 46 resources captured from the old SEMCME Research Workshop page.
- Admin-managed workshop content with section/resource ordering.
- Search by word and multi-section filtering.
- Resource panels with embedded YouTube/Vimeo/video links where possible.

## Setup

1. Copy `.env.example` to `.env` and fill in production values.
2. Install dependencies with `npm install`.
3. Run the database schema with `npm run db:migrate`.
4. Start locally with `npm start`.

## Admin

Set `GLOBAL_ADMIN_USERNAME` and `GLOBAL_ADMIN_PASSWORD`, then visit `/admin`.

The admin page can:

- Import the saved original Research Workshop content into editable database rows.
- Add, edit, hide, delete, and reorder sections.
- Add, edit, hide, delete, and reorder videos, links, PDFs, and materials.
- Update the member-facing workshop site immediately after a save.

## Production Notes

- Set `APP_BASE_URL` to the final deployed URL before sending emails.
- Set `COOKIE_SECURE=true` and `TRUST_PROXY=true` behind a production proxy.
- Add `CONSTANT_CONTACT_RWS_EVENT_ID` once the Constant Contact campaign is ready. `CONSTANT_CONTACT_RWS_TRACK_KEY` is optional when the event has a single registration track.
- Use `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`, `SMTP_USER=resend`, and a Research Workshop Series Resend API key as `SMTP_PASS`.
- Without SMTP settings, sign-in links are logged to the server console for local testing.
- You can reuse an existing SEMCME Postgres database. This project uses `rws_` table names to avoid conflicting with the other sites.

## Workshop Content

The app ships with the saved original Research Workshop Series content, then uses admin-edited database rows once the original content has been imported or customized. Production does not depend on the old SEMCME WordPress page.

## Resource files and annual registration campaign

In admin Step 3, choose **Link** or **Upload file**. Uploads accept PDF, DOCX,
PPTX, XLSX, TXT, PNG, and JPG files up to 20 MB. Use a link for videos and larger
files. Files are stored in PostgreSQL with the resource, so they survive server
restarts and Vercel deployments without a separate storage service. Downloads
require member access (or admin login); hidden resources are available only to
admins. Editing a title keeps the attachment. Selecting a new file replaces it;
switching to a link, deleting its resource/section, or resetting workshop content
removes the attachment.

Use **Constant Contact registration campaign** in admin to set the event ID,
optional registration track key, and public registration URL. The event must
already exist in the connected Constant Contact account. The event ID identifies
an event with registrants, not an email marketing campaign. Leave the track key
blank to discover the event's tracks. The server verifies registration-list access
before saving. Environment values remain the defaults until an admin saves settings.
No deployment or environment-variable change is needed for subsequent switches.

Saving a campaign forces existing users to revalidate on their next protected
request/sign-in, including previously issued sign-in links. Prior-year users need
registration in the newly selected event. User history remains in the admin table;
Sync users imports the new event's registrants. The member-facing availability-year
sentence is still site copy in `index.html`; update it when the announced access
period changes.

Schema additions are applied automatically on the next database-backed request,
or explicitly with `npm run db:migrate`. `npm test` uses an isolated in-memory
PostgreSQL-compatible database and mocked Constant Contact responses; it does not
connect to production. Run `npm run check` for JavaScript syntax checks.

Uploads transfer in 2 MB chunks to stay below Vercel's per-request payload limit.
Incomplete uploads expire after one day and are cleaned up on the next upload;
the client also removes them after a failed save. Files larger than 3 MB open a
protected download page, which assembles authenticated chunks in the browser and
provides a Save file link. Every chunk checks access and the file version, so a
replacement cannot silently mix old and new file contents. No additional storage
account or environment variables are needed.


## Lecture evaluations, certificates, and activity

Each lecture section uses one visible recording/video and an evaluation resource.
Existing evaluation links are retained in the editor as historical source data;
participants now use the built-in `/evaluation` page instead of Constant Contact.
The nine-question template is in `server/evaluation-template.js`. Required ratings
are 1-5; the last two questions are optional text. The speaker is taken from the
lecture's recording metadata (with the existing canonical catalog as fallback).
All 13 shipped lectures have matching recordings, evaluations, and speakers.
Sections with no speaker or multiple recordings cannot issue an evaluation until
staff correct the section. Use a separate section for each distinct lecture.

YouTube previews load immediately. The IFrame Player API PLAYING event records
the video open and unlocks the evaluation after the server saves it. Loading a
preview, cueing, buffering, and opening slides do not unlock it. Non-YouTube
recordings retain an explicit Open video action. This records a playback start,
not watch duration or verified completion. Existing video-open history is preserved.
Activity is prospective; historical Constant Contact responses and earlier video
opens are not imported or inferred.

First submission confirms the certificate name and abbreviated credentials once.
That profile value is reused on later lectures. The submitted answers, completion,
name confirmation, PDF, and issuance events commit together in one transaction.
Duplicate submissions return the existing certificate without adding another
response. PDFs are stored in the database, with the name, lecture title, and dates
frozen at issuance. Re-downloads return the exact same bytes, including the original
completion date (America/New_York). Admin downloads do not count as user downloads.
Download activity means a request was served, not proof a file was saved locally.

New schema objects:

- `rws_learning_activity`: user-linked opens, completion, issuance, download requests.
- `rws_lecture_completions`: one per user/lecture, with certificate PDF and snapshots.
- `rws_evaluation_responses`: anonymous answers, lecture/speaker snapshots, template
  version, and reporting month. No user ID, email, session, certificate ID, or exact
  submission timestamp. Do not add a join from this table to a named completion.
- `rws_users.certificate_name` and `certificate_name_confirmed_at`.
- `rws_library_sections.learning_key`: stable lecture identity across title/slug edits.

New tables have row-level security enabled with no browser/API-role policies;
access is through the existing authenticated server and its database owner role.
Database administrators still have database-level access. Written answers can be
self-identifying; the form asks users to avoid personal information in comments.

In admin, click a user row for activity timestamps, elapsed intervals, certificates,
and completion counts by day. All displayed activity times use America/New_York.
The separate response panel filters by lecture and month, paginates at 50 responses,
and exports the entire filtered result. A separate completion CSV includes named
users and UTC timestamps without evaluation answers.

### Deployment and Supabase

No new environment variables or storage buckets are required. The existing
`RWS_DATABASE_URL` is used. The schema is applied on the first database-backed
request after deployment; no manual Supabase table creation is needed when the
existing database connection retains its schema-owner permissions. Alternatively,
run `npm run db:migrate` with that database URL, or execute `backend/schema.sql`
in the Supabase SQL Editor.

The migration preserves existing users, sessions, materials, uploads, and settings.
Issued certificates and activity are independent of resource deletion. The bundled
certificate template is derived from the supplied SEMCME mockup; Noto Serif and its
SIL Open Font License are included in `server/certificate-assets`. Vercel explicitly
includes the PDF/font and evaluation/admin page assets in its server bundle.

`npm test` exercises the old features and the learning flow using isolated PGlite
and mocked integrations. `npm run test:browser` additionally runs headless Microsoft
Edge via Playwright with fixture accounts, blocked external video traffic, and
screenshots in ignored `tmp/certificates`. Tests never connect to Supabase or send
emails. `npm run check` checks every production JavaScript entry point.
