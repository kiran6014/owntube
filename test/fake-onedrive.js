// A stand-in for Microsoft's sign-in and OneDrive (Graph), for tests.
import http from 'node:http';

export const CLIENT = '1a2b3c4d-1111-2222-3333-1a2b3c4d5e6f';

export async function fakeOneDrive() {
  const items = new Map([['root!1', { id: 'root!1', name: 'root', folder: {}, root: {} }]]);
  const fake = { items, approved: false, refresh: 'r0', renewals: 0, down: false, signedOut: false, full: false, publicFlows: true, access: '', requests: [] };
  let n = 0;
  const pathOf = (it) => (it.root ? '' : `${pathOf(items.get(it.parent))}/${it.name}`);
  const shown = (it) => ({ id: it.id, name: it.name, ...(it.folder ? { folder: {} } : { file: {} }), ...(it.root ? { root: {} } : { parentReference: { id: it.parent, path: `/drive/root:${encodeURI(pathOf(items.get(it.parent)))}` } }) });
  const child = (parent, name) => [...items.values()].find((x) => x.parent === parent && x.name.toLowerCase() === name.toLowerCase());
  fake.add = (parent, name, rest) => {
    n += 1;
    const it = { id: `ITEM!s${n}`, name, parent, ...rest };
    items.set(it.id, it);
    return it;
  };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const send = (status, json) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(json === undefined ? '' : JSON.stringify(json));
    };
    const url = new URL(req.url, 'http://fake');
    const p = url.pathname.split('/').map(decodeURIComponent).join('/');
    fake.requests.push(`${req.method} ${p}`);
    if (fake.down) return req.socket.destroy();
    if (p === '/login/devicecode') return send(200, { device_code: 'dev', user_code: 'ABCD1234', verification_uri: 'https://www.microsoft.com/link', expires_in: 900, interval: 5 });
    if (p === '/login/token') {
      const f = new URLSearchParams(body.toString());
      const tokens = () => {
        fake.renewals += 1;
        fake.refresh = `r${fake.renewals}`;
        fake.access = `a${fake.renewals}`;
        return send(200, { access_token: fake.access, refresh_token: fake.refresh, expires_in: 3600 });
      };
      if (f.get('grant_type') === 'refresh_token') return f.get('refresh_token') === fake.refresh && !fake.signedOut ? tokens() : send(400, { error: 'invalid_grant' });
      if (!fake.publicFlows) return send(401, { error: 'invalid_client', error_description: 'AADSTS7000218: The request body must contain client_secret' });
      return fake.approved ? tokens() : send(400, { error: 'authorization_pending' });
    }
    if (!p.startsWith('/graph/')) return send(404, {});
    if (req.headers.authorization !== `Bearer ${fake.access}`) return send(401, { error: { code: 'InvalidAuthenticationToken' } });
    const g = p.slice(6);
    if (g === '/me') return send(200, { displayName: 'K', userPrincipalName: 'someone@example.com' });
    if (g === '/me/drive') return send(200, { quota: { used: 1024 ** 3, total: 5 * 1024 ** 3, remaining: fake.full ? 0 : 4 * 1024 ** 3, state: fake.full ? 'exceeded' : 'normal' } });
    const gone = () => send(404, { error: { code: 'itemNotFound' } });
    let m = g.match(/^\/me\/drive\/root:\/(.+)$/);
    if (m) {
      const it = child('root!1', m[1]);
      return it ? send(200, shown(it)) : gone();
    }
    m = g.match(/^\/me\/drive\/(?:root|items\/([^/:]+))(.*)$/);
    const it = m && items.get(m[1] || 'root!1');
    if (!it) return gone();
    const rest = m[2];
    if (rest === '' && req.method === 'GET') return send(200, shown(it));
    if (rest === '' && req.method === 'DELETE') {
      items.delete(it.id);
      return send(204);
    }
    if (rest === '/children' && req.method === 'GET') return send(200, { value: [...items.values()].filter((x) => x.parent === it.id).map(shown) });
    if (rest === '/children') {
      const { name } = JSON.parse(body);
      return child(it.id, name) ? send(409, { error: { code: 'nameAlreadyExists' } }) : send(201, shown(fake.add(it.id, name, { folder: {} })));
    }
    if (rest === '/content') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      return res.end(it.bytes);
    }
    const name = rest.match(/^:\/(.+):\/content$/)?.[1];
    if (name && req.method === 'PUT') return fake.full ? send(507, { error: { code: 'quotaLimitReached' } }) : send(201, shown(fake.add(it.id, name, { bytes: body, type: req.headers['content-type'] })));
    return gone();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return Object.assign(fake, { options: { login: `${base}/login`, graph: `${base}/graph`, pollEvery: 30 }, close: () => { server.closeAllConnections(); server.close(); } });
}
