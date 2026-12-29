CREATE TABLE accepted_finding (
  registry_id  TEXT NOT NULL,
  folder_name  TEXT NOT NULL,
  fingerprint  TEXT NOT NULL,
  PRIMARY KEY (registry_id, folder_name, fingerprint),
  FOREIGN KEY (registry_id, folder_name)
    REFERENCES skill(registry_id, folder_name) ON DELETE CASCADE
);

CREATE TABLE trusted_installer (
  address TEXT PRIMARY KEY
);
