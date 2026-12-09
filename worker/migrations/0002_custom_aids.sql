-- 老師自訂教具(docs/自訂教具規格.md):模型放 R2 aids/<id>/model.glb,rig.json 存這裡。
CREATE TABLE custom_aids (
  id TEXT PRIMARY KEY,               -- cus_xxxxxx
  teacher_id TEXT NOT NULL REFERENCES teachers(id),
  title TEXT NOT NULL,
  rig TEXT NOT NULL,                 -- rig.json(驗證過)
  bytes INTEGER NOT NULL,
  tris INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX custom_aids_teacher ON custom_aids(teacher_id);
