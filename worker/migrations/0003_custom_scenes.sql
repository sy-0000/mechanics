-- 老師自訂場景(docs/自訂場景規格.md):房間模型放 R2 scenes/<id>/model.glb。
CREATE TABLE custom_scenes (
  id TEXT PRIMARY KEY,               -- sce_xxxxxx
  teacher_id TEXT NOT NULL REFERENCES teachers(id),
  title TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  tris INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX custom_scenes_teacher ON custom_scenes(teacher_id);
