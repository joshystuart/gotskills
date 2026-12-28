CREATE TABLE skill_scan (
  registry_id      TEXT    NOT NULL,
  folder_name      TEXT    NOT NULL,
  content_hash     TEXT    NOT NULL,
  linked_revision  TEXT,
  scanner_version  INTEGER NOT NULL,
  complete         INTEGER NOT NULL CHECK (complete IN (0, 1)),
  findings         TEXT    NOT NULL,
  unscanned_files  TEXT    NOT NULL,
  PRIMARY KEY (registry_id, folder_name),
  FOREIGN KEY (registry_id, folder_name)
    REFERENCES skill(registry_id, folder_name) ON DELETE CASCADE
);
