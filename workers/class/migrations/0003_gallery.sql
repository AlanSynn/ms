-- The gallery (docs/class-space.md, Gallery). Times are Unix milliseconds. A work has no name in it: its title is two
-- choices from the lists in shared/galleryProtocol.ts. Its picture and its project are objects under gallery/<id>/.
CREATE TABLE gallery_works (
  id TEXT PRIMARY KEY,
  who TEXT NOT NULL,
  does TEXT NOT NULL,
  mechanism TEXT NOT NULL,
  -- waiting: for the teacher of its class. reported: hidden until the keeper looked at it. gone: the cleanup erases it.
  state TEXT NOT NULL CHECK (state IN ('waiting', 'shown', 'reported', 'gone')),
  -- Whoever knows the secret of the computer that put it in can take it down.
  secret_hash TEXT NOT NULL,
  -- Of a class work: whose group put it in, and from which class project.
  class_id TEXT,
  group_id TEXT,
  project_id TEXT,
  copies INTEGER NOT NULL DEFAULT 0,
  reports INTEGER NOT NULL DEFAULT 0,
  reasons TEXT NOT NULL DEFAULT '',
  -- When the keeper said that it can stay. After that a report hides it no more, and it can stand on the home page.
  kept_at INTEGER,
  created_at INTEGER NOT NULL,
  shown_at INTEGER NOT NULL,
  delete_after INTEGER NOT NULL
);
-- One index for each way to list them, so that a page reads only its own rows.
CREATE INDEX gallery_new ON gallery_works(state, shown_at, id);
CREATE INDEX gallery_copied ON gallery_works(state, copies, shown_at, id);
CREATE INDEX gallery_mechanism_new ON gallery_works(state, mechanism, shown_at, id);
CREATE INDEX gallery_mechanism_copied ON gallery_works(state, mechanism, copies, shown_at, id);
CREATE INDEX gallery_home ON gallery_works(state, copies, shown_at, id) WHERE state = 'shown' AND kept_at IS NOT NULL;
CREATE INDEX gallery_class ON gallery_works(class_id, state);
CREATE INDEX gallery_group ON gallery_works(group_id, state);
CREATE INDEX gallery_project ON gallery_works(project_id);
CREATE INDEX gallery_due ON gallery_works(delete_after);

-- How often a network did something on one UTC day: a hash with the day in it and the Worker's secret, never an address.
-- The cleanup erases the rows of the days before.
CREATE TABLE gallery_today (
  key TEXT PRIMARY KEY,
  day INTEGER NOT NULL,
  times INTEGER NOT NULL
);
CREATE INDEX gallery_today_day ON gallery_today(day);

-- Whether the groups of a class can put works in the gallery. Their teacher approves each one.
ALTER TABLE classes ADD COLUMN gallery INTEGER NOT NULL DEFAULT 1;
