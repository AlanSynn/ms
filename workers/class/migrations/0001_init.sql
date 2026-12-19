-- Class space schema (docs/class-space.md). Times are Unix milliseconds.
-- Students have no rows: a group card is the only student-facing identity.

CREATE TABLE teachers (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER NOT NULL
);

CREATE TABLE classes (
  id TEXT PRIMARY KEY,
  teacher_id TEXT NOT NULL REFERENCES teachers(id),
  name TEXT NOT NULL,
  share_outside INTEGER NOT NULL DEFAULT 0,
  stored_bytes INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  archived_at INTEGER,
  delete_after INTEGER NOT NULL,
  -- Set when the class is deleted; the scheduled cleanup then purges its rows and objects.
  deleted_at INTEGER
);
CREATE INDEX classes_teacher ON classes(teacher_id);
CREATE INDEX classes_delete_after ON classes(delete_after);
CREATE INDEX classes_deleted ON classes(deleted_at);

CREATE TABLE groups (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id),
  name TEXT NOT NULL,
  -- HMAC of the card code for lookup, and an AES-GCM box so the teacher can reprint it.
  code_hash TEXT NOT NULL UNIQUE,
  code_box TEXT NOT NULL,
  card_round INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE INDEX groups_class ON groups(class_id);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('group', 'teacher')),
  subject_id TEXT NOT NULL,
  class_id TEXT,
  card_round INTEGER,
  device_kind TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_subject ON sessions(subject_id);
CREATE INDEX sessions_class ON sessions(class_id);
CREATE INDEX sessions_expires ON sessions(expires_at);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  name TEXT NOT NULL,
  rev INTEGER NOT NULL DEFAULT 0,
  head_version_id TEXT,
  stored_bytes INTEGER NOT NULL DEFAULT 0,
  lease_device TEXT,
  lease_kind TEXT,
  lease_until INTEGER,
  thinned_through INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  -- Set when the project's group or class is deleted; the scheduled cleanup purges it.
  deleted_at INTEGER
);
CREATE INDEX projects_group ON projects(group_id);
CREATE INDEX projects_class ON projects(class_id);
CREATE INDEX projects_deleted ON projects(deleted_at);

CREATE TABLE versions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  rev INTEGER,
  parent_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('auto', 'manual', 'fork', 'restored')),
  snapshot_key TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  snapshot_bytes INTEGER NOT NULL,
  gzip_bytes INTEGER NOT NULL,
  asset_ids TEXT NOT NULL,
  asset_set TEXT NOT NULL,
  device_kind TEXT NOT NULL,
  app_version TEXT NOT NULL,
  name TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX versions_project ON versions(project_id, created_at);

CREATE TABLE assets (
  project_id TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, sha256)
);

CREATE TABLE shares (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  project_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  version_id TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('class', 'link')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX shares_class ON shares(class_id);
CREATE INDEX shares_version ON shares(version_id);

CREATE TABLE teacher_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id TEXT NOT NULL,
  class_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX teacher_events_class ON teacher_events(class_id);
