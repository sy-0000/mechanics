// 自訂場景 API 整合測試(docs/自訂場景規格.md)。npm run test:integration 會自動啟動 wrangler dev。
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { serverUp, client, newTeacher, API } from './helpers/server.js';

const GLB = readFileSync('public/samples/scenes/sce_sample1/model.glb');
function form(glb = GLB, title = '明亮工作室') {
  const f = new FormData();
  f.append('model', new Blob([glb], { type: 'model/gltf-binary' }), 'room.glb');
  if (title !== null) f.append('title', title);
  return f;
}
const upload = (c, f) => c.post('/api/custom-scenes', f, { raw: true });

describe.skipIf(!serverUp)('自訂場景', () => {
  it('上傳 → 教室使用 → 學生 join 拿得到 → 檔案 → 刪除後教室改回工作坊', async () => {
    const t = await newTeacher();
    const r = await upload(t, form());
    expect(r.status).toBe(201);
    const id = r.data.scene.id;
    expect(id).toMatch(/^sce_/);
    expect(r.data.warnings).toEqual([]);
    expect((await t.get('/api/custom-scenes')).data.scenes.map(s => s.id)).toEqual([id]);

    const cls = (await t.post('/api/classrooms', {})).data.classroom;
    const full = (await t.get(`/api/classrooms/${cls.id}`)).data.classroom;
    expect((await t.put(`/api/classrooms/${cls.id}`, { config: { ...full.config, scene: id }, version: full.configVersion })).status).toBe(200);
    const j = await client().get(`/api/join/${cls.code}`);
    expect(j.data.config.scene).toBe(id);
    expect(j.data.scenesBase).toBe('/files/scenes/');
    const m = await fetch(`${API}/files/scenes/${id}/model.glb`);
    expect(m.status).toBe(200);
    expect((await m.arrayBuffer()).byteLength).toBe(GLB.length);

    // 別的老師不能用、不能刪
    const t2 = await newTeacher();
    const c2 = (await t2.post('/api/classrooms', {})).data.classroom;
    const f2 = (await t2.get(`/api/classrooms/${c2.id}`)).data.classroom;
    const bad = await t2.put(`/api/classrooms/${c2.id}`, { config: { ...f2.config, scene: id }, version: f2.configVersion });
    expect(bad.status).toBe(400); expect(bad.data.error).toBe('custom_scene_not_found');
    expect((await t2.del(`/api/custom-scenes/${id}`)).status).toBe(404);

    const d = await t.del(`/api/custom-scenes/${id}`);
    expect(d.status).toBe(200); expect(d.data.reset).toBe(1);
    expect((await client().get(`/api/join/${cls.code}`)).data.config.scene).toBe('workshop');
    expect((await fetch(`${API}/files/scenes/${id}/model.glb`)).status).toBe(404);
  });

  it('擋錯誤:不是 GLB、沒名稱、沒登入', async () => {
    const t = await newTeacher();
    expect((await upload(t, form(Buffer.from('hello world, not a glb file')))).data.error).toBe('bad_model');
    expect((await upload(t, form(GLB, '  '))).data.error).toBe('bad_title');
    expect((await upload(client(), form())).status).toBe(401);
  });
});
