-- Public teacher sign-up (docs/adr/2026-12-19-public-class-space.md): any teacher
-- with a Google account signs up by signing in. Times are Unix milliseconds.

-- The teacher terms the teacher accepted at their latest sign-in (TEACHER_TERMS_VERSION).
ALTER TABLE teachers ADD COLUMN terms_version TEXT;
ALTER TABLE teachers ADD COLUMN terms_accepted_at INTEGER;
-- Set by the owner for an account that breaks the teacher terms (docs/class-space.md,
-- Operations). The account cannot sign in, and its classes stop answering.
ALTER TABLE teachers ADD COLUMN suspended_at INTEGER;
-- Set when the teacher deletes the account. Its Google account ID, email, and name are
-- erased at once; the row goes once the cleanup has purged its classes.
ALTER TABLE teachers ADD COLUMN deleted_at INTEGER;
-- Saves (versions and images) by the teacher's classes on one UTC day (day number since 1970).
ALTER TABLE teachers ADD COLUMN save_day INTEGER NOT NULL DEFAULT 0;
ALTER TABLE teachers ADD COLUMN saves_today INTEGER NOT NULL DEFAULT 0;
-- The cleanup finds deleted accounts, and open accounts idle since a date, through this index.
CREATE INDEX teachers_idle ON teachers(deleted_at, suspended_at, last_login_at);

-- When a project next has automatic versions old enough to thin (NULL: none until its next
-- automatic save). The scheduled cleanup reads only due projects, so its cost follows the
-- projects in use rather than every project ever made. (thinned_through is no longer used.)
ALTER TABLE projects ADD COLUMN thin_after INTEGER;
UPDATE projects SET thin_after = updated_at + 7 * 86400000 WHERE deleted_at IS NULL;

-- Which upload an image's object came from (assets/<sha256>.<upload_id>; '' names the older
-- assets/<sha256>). Each upload writes its own object, so the cleanup deleting an image no
-- version names never removes the object of a later upload of the same picture.
ALTER TABLE assets ADD COLUMN upload_id TEXT NOT NULL DEFAULT '';

-- The cleanup reads only due rows, through these indexes; tests/class-worker.test.ts checks
-- that no Worker query scans a whole table. The indexes they replace go.
CREATE INDEX projects_due ON projects(deleted_at, thin_after);
DROP INDEX projects_deleted;
CREATE INDEX classes_due ON classes(deleted_at, delete_after);
DROP INDEX classes_deleted;
DROP INDEX classes_delete_after;
CREATE INDEX shares_project ON shares(project_id);
CREATE INDEX shares_expires ON shares(expires_at);
CREATE INDEX shares_revoked ON shares(revoked_at);
DROP INDEX shares_version;
