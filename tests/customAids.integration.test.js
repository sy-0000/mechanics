// 自訂教具 API 整合測試(docs/自訂教具規格.md)。npm run test:integration 會自動啟動 wrangler dev。
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { serverUp, client, newTeacher, API } from './helpers/server.js';

const GLB = readFileSync('public/samples/aids/cus_sample1/model.glb');
const RIG = readFileSync('public/samples/aids/cus_sample1/rig.json', 'utf8');
function form(glb = GLB, rig = RIG) {
  const f = new FormData();
  f.append('model', new Blob([glb], { type: 'model/gltf-binary' }), 'model.glb');
  f.append('rig', rig);
  return f;
}
const upload = (c, f) => c.post('/api/custom-aids', f, { raw: true });

describe.skipIf(!serverUp)('自訂教具', () => {
  it('上傳 → 教室使用 → 學生 join 拿得到 → 檔案 → 刪除後從教室移除', async () => {
    const t = await newTeacher();
    const r = await upload(t, form());
    expect(r.status).toBe(201);
    const id = r.data.aid.id;
    expect(id).toMatch(/^cus_/);
    expect(r.data.aid.title).toBe('齒輪與曲柄滑塊');
    expect((await t.get('/api/custom-aids')).data.aids.map(a => a.id)).toEqual([id]);

    const cls = (await t.post('/api/classrooms', {})).data.classroom;
    const full = (await t.get(`/api/classrooms/${cls.id}`)).data.classroom;
    const cfg = { ...full.config, aids: [id, 'wiper'] };
    expect((await t.put(`/api/classrooms/${cls.id}`, { config: cfg, version: full.configVersion })).status).toBe(200);

    const j = await client().get(`/api/join/${cls.code}`);
    expect(j.data.config.aids).toEqual([id, 'wiper']);
    expect(j.data.customAids).toEqual([{ id, title: '齒輪與曲柄滑塊' }]);
    expect(j.data.aidsBase).toBe('/files/aids/');
    const m = await fetch(`${API}/files/aids/${id}/model.glb`);
    expect(m.status).toBe(200);
    expect((await m.arrayBuffer()).byteLength).toBe(GLB.length);
    expect((await (await fetch(`${API}/files/aids/${id}/rig.json`)).json()).parts.length).toBe(5);

    // 別的老師不能用、不能刪
    const t2 = await newTeacher();
    const c2 = (await t2.post('/api/classrooms', {})).data.classroom;
    const f2 = (await t2.get(`/api/classrooms/${c2.id}`)).data.classroom;
    const bad = await t2.put(`/api/classrooms/${c2.id}`, { config: { ...f2.config, aids: [id] }, version: f2.configVersion });
    expect(bad.status).toBe(400); expect(bad.data.error).toBe('custom_aid_not_found');
    expect((await t2.del(`/api/custom-aids/${id}`)).status).toBe(404);

    expect((await t.del(`/api/custom-aids/${id}`)).status).toBe(200);
    expect((await client().get(`/api/join/${cls.code}`)).data.config.aids).toEqual(['wiper']);
    expect((await fetch(`${API}/files/aids/${id}/model.glb`)).status).toBe(404);
  });

  it('擋錯誤:不是 GLB、rig 格式錯、節點找不到、沒登入', async () => {
    const t = await newTeacher();
    expect((await upload(t, form(Buffer.from('hello world, not a glb file'), RIG))).data.error).toBe('bad_model');
    expect((await upload(t, form(GLB, '{bad json'))).data.error).toBe('bad_rig');
    const rig = JSON.parse(RIG); rig.parts[0].node = 'NoSuchNode';
    const r = await upload(t, form(GLB, JSON.stringify(rig)));
    expect(r.data.error).toBe('bad_rig');
    expect(r.data.errors[0].msg).toMatch(/找不到節點/);
    expect((await upload(client(), form())).status).toBe(401);
  });
});
