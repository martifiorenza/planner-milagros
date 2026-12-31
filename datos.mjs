// Guarda y lee los datos del planner en Netlify Blobs.
// La clave se define en Netlify, en la variable de entorno PLANNER_CLAVE.
import { getStore } from '@netlify/blobs';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const hash = s => createHash('sha256').update(s).digest();

export default async req => {
  const clave = (process.env.PLANNER_CLAVE || '').trim();
  if (clave.length < 8) return json({ error: 'falta-clave' }, 503);
  let dada = '';
  try { dada = decodeURIComponent(req.headers.get('x-clave') || '').trim(); } catch {}
  if (!timingSafeEqual(hash(dada), hash(clave))) return json({ error: 'clave' }, 401);

  const store = getStore({ name: 'planner', consistency: 'strong' });
  const foto = new URL(req.url).searchParams.get('foto');

  if (foto !== null) {
    if (!/^[a-z0-9]{4,40}$/.test(foto)) return json({ error: 'foto' }, 400);
    const k = 'foto/' + foto;
    if (req.method === 'GET') { const img = await store.get(k); return img ? json({ img }) : json({ error: 'no-existe' }, 404); }
    if (req.method === 'DELETE') { await store.delete(k); return json({ ok: true }); }
    if (req.method === 'PUT') {
      const { img } = await req.json();
      if (typeof img !== 'string' || img.length > 3e6 || !/^data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+$/.test(img)) return json({ error: 'foto' }, 400);
      await store.set(k, img); return json({ ok: true });
    }
    return json({ error: 'metodo' }, 405);
  }

  const leer = () => store.getWithMetadata('datos', { type: 'json' });
  const cur = await leer();
  const actual = c => ({ rev: c?.data.rev ?? null, data: c?.data.data ?? null });
  if (req.method === 'GET') return json(actual(cur));
  if (req.method === 'PUT') {
    const { rev, data } = await req.json();
    if (!data || !Array.isArray(data.goals) || !Array.isArray(data.habits)) return json({ error: 'datos' }, 400);
    if ((rev ?? null) !== (cur?.data.rev ?? null)) return json(actual(cur), 409);
    const nueva = randomUUID();
    const r = await store.setJSON('datos', { rev: nueva, data }, cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
    if (r && r.modified === false) return json(actual(await leer()), 409);
    return json({ rev: nueva });
  }
  return json({ error: 'metodo' }, 405);
};

export const config = { path: '/api/datos', rateLimit: { windowLimit: 180, windowSize: 60, aggregateBy: ['ip', 'domain'] } };
