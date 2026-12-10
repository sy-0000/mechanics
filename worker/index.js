// Cloudflare Worker 入口(規格 v3 第 3、12、13 節):/api/* REST、/ws 即時同步、/files/* 檔案,其餘交給靜態資產。
import { json, errorResponse, fail, checkOrigin } from './lib/http.js';
import * as auth from './api/auth.js';
import * as classrooms from './api/classrooms.js';
import { join, joinWorks } from './api/join.js';
import * as works from './api/works.js';
import * as quiz from './api/quiz.js';
import { uploadBoardAsset } from './api/boards.js';
import * as admin from './api/admin.js';
import * as customAids from './api/customAids.js';
import * as customScenes from './api/customScenes.js';
export { ClassroomLive } from './live.js';

const CODE_RE = /^[A-HJ-KM-NP-Z2-9]{6}$/;

/** 路由表:[方法, 路徑樣式(:id 可帶參數), 處理函式]。 */
const ROUTES = [
  ['POST', '/api/admin/login', auth.adminLogin],
  ['POST', '/api/admin/logout', auth.adminLogout],
  ['GET', '/api/admin/invites', auth.listInvites],
  ['POST', '/api/admin/invites', auth.createInvites],
  ['GET', '/api/admin/teachers', auth.listTeachers],
  ['POST', '/api/admin/teachers/:id/disabled', auth.setTeacherDisabled],
  ['GET', '/api/admin/works', admin.listWorks],
  ['POST', '/api/admin/works', admin.uploadDefault],
  ['POST', '/api/admin/works/review', admin.review],
  ['POST', '/api/admin/works/:id/default', admin.setDefault],
  ['GET', '/api/admin/usage', admin.usage],
  ['POST', '/api/admin/cleanup', admin.cleanup],
  ['POST', '/api/teachers/register', auth.register],
  ['POST', '/api/auth/login', auth.login],
  ['POST', '/api/auth/logout', auth.logout],
  ['GET', '/api/auth/me', auth.me],
  ['GET', '/api/classrooms', classrooms.list],
  ['POST', '/api/classrooms', classrooms.create],
  ['GET', '/api/classrooms/:id', classrooms.get],
  ['PUT', '/api/classrooms/:id', classrooms.update],
  ['DELETE', '/api/classrooms/:id', classrooms.remove],
  ['POST', '/api/classrooms/:id/code', classrooms.newCode],
  ['GET', '/api/join/:id', join],
  ['GET', '/api/join/:id/works', joinWorks],
  ['POST', '/api/works', works.upload],
  ['GET', '/api/works/mine', works.mine],
  ['GET', '/api/works', works.list],
  ['POST', '/api/works/:id/approve', works.approve],
  ['POST', '/api/works/:id/reject', works.reject],
  ['POST', '/api/works/:id/hide', works.hide],
  ['GET', '/api/quiz/:id/export', quiz.exportCsv],
  ['DELETE', '/api/quiz/:id', quiz.deleteRun],
  ['GET', '/api/classrooms/:id/quiz-runs', quiz.listRuns],
  ['POST', '/api/classrooms/:id/board-assets', uploadBoardAsset],
  ['GET', '/api/custom-aids', customAids.list],
  ['POST', '/api/custom-aids', customAids.upload],
  ['DELETE', '/api/custom-aids/:id', customAids.remove],
  ['GET', '/api/custom-scenes', customScenes.list],
  ['POST', '/api/custom-scenes', customScenes.upload],
  ['DELETE', '/api/custom-scenes/:id', customScenes.remove],
];
const compiled = ROUTES.map(([m, p, h]) => [m, new RegExp('^' + p.replace(/:id/g, '([A-Za-z0-9_-]{1,40})') + '$'), h]);

async function api(req, env, ctx, url) {
  checkOrigin(req);
  let pathMatched = false;
  for (const [m, re, h] of compiled) {
    const hit = re.exec(url.pathname);
    if (!hit) continue;
    pathMatched = true;
    if (m === req.method) return h(req, env, hit[1], ctx);
  }
  fail(pathMatched ? 405 : 404, pathMatched ? 'method_not_allowed' : 'not_found', pathMatched ? '不支援這個方法' : '找不到這個 API');
}

/** /ws?code=XXXXXX&role=student|teacher:用教室代碼找到教室;老師還要是擁有者。 */
async function ws(req, env) {
  const url = new URL(req.url);
  if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
  const code = (url.searchParams.get('code') || '').trim().toUpperCase();
  const role = url.searchParams.get('role') === 'teacher' ? 'teacher' : 'student';
  if (!CODE_RE.test(code)) return new Response('bad code', { status: 400 });
  const room = await env.DB.prepare('SELECT id, teacher_id, config_version FROM classrooms WHERE code = ?').bind(code).first();
  if (!room) return new Response('classroom not found', { status: 404 });
  if (role === 'teacher') {
    const t = await auth.currentTeacher(req, env);
    if (!t) return new Response('login required', { status: 401 });
    if (t.id !== room.teacher_id) return new Response('forbidden', { status: 403 });
  }
  const stub = env.LIVE.get(env.LIVE.idFromName(room.id));
  const headers = new Headers(req.headers);
  headers.set('X-Role', role); headers.set('X-Classroom-Id', room.id); headers.set('X-Config-Version', String(room.config_version));
  return stub.fetch(new Request('https://live/ws', { headers }));
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    try {
      if (url.pathname.startsWith('/api/')) return await api(req, env, ctx, url);
      if (url.pathname === '/ws') return await ws(req, env);
      let m;
      if ((m = /^\/files\/works\/([^/]+)\/([^/]+)$/.exec(url.pathname)) && req.method === 'GET') return await works.serveWork(req, env, m[1], m[2]);
      if ((m = /^\/files\/boards\/([^/]+)\/([^/]+)$/.exec(url.pathname)) && req.method === 'GET') return await works.serveBoard(req, env, m[1], m[2]);
      if ((m = /^\/files\/aids\/([^/]+)\/([^/]+)$/.exec(url.pathname)) && req.method === 'GET') return await customAids.serveAid(req, env, m[1], m[2]);
      if ((m = /^\/files\/scenes\/([^/]+)\/([^/]+)$/.exec(url.pathname)) && req.method === 'GET') return await customScenes.serveScene(req, env, m[1], m[2]);
      if (url.pathname.startsWith('/files/')) return json({ error: 'not_found' }, 404);
    } catch (e) {
      return errorResponse(e);
    }
    return env.ASSETS.fetch(req);
  },
};
