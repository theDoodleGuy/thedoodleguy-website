// A pretend Resend, written from its documentation. For tests only.
export function pretendResend() {
  const p = { mails: [], contacts: new Map(), broadcasts: new Map(), deliveries: [], calls: 0, fail: null };
  p.answer = async (u, init) => {
    p.calls++; const method = init.method || 'GET', path = decodeURIComponent(u.pathname.slice(1)), body = init.body ? JSON.parse(init.body) : null, go = `${method} ${path}`;
    const no = (status, message = 'no') => Response.json({ message }, { status }), failing = p.fail?.(go);
    if (failing && !failing.after) return no(failing.status);
    let m, out = {};
    if (go === 'POST emails') { p.mails.push(body); out = { id: 'e' }; }
    else if (go === 'POST contacts') { if (p.contacts.has(body.email)) return no(409); p.contacts.set(body.email, { email: body.email, unsubscribed: body.unsubscribed, segments: new Set(body.segments.map(s => s.id)), topics: Object.fromEntries(body.topics.map(t => [t.id, t.subscription])) }); }
    else if ((m = /^(\w+) contacts\/([^/]+)(?:\/(topics|segments)(?:\/(.+))?)?$/.exec(go))) {
      const c = p.contacts.get(m[2]); if (!c) return no(404);
      if (!m[3]) { if (m[1] === 'PATCH') Object.assign(c, body); out = { email: c.email, unsubscribed: c.unsubscribed }; }
      else if (m[3] === 'topics') for (const t of body) c.topics[t.id] = t.subscription;
      else if (m[1] === 'POST') c.segments.add(m[4]); else c.segments.delete(m[4]);
    } else if (go === 'POST broadcasts') { const id = `b${p.broadcasts.size + 1}`; p.broadcasts.set(id, { ...body, id, status: 'draft' }); out = { id }; }
    else if ((m = /^GET broadcasts\/(\w+)$/.exec(go))) out = p.broadcasts.get(m[1]);
    else if ((m = /^POST broadcasts\/(\w+)\/send$/.exec(go))) {
      const b = p.broadcasts.get(m[1]); if (b.status !== 'draft') return no(422); b.status = 'sent';
      for (const c of p.contacts.values()) if (!c.unsubscribed && c.segments.has(b.segment_id) && c.topics[b.topic_id] !== 'opt_out') p.deliveries.push([c.email, b.subject]);
    } else return no(404);
    return failing ? no(failing.status) : Response.json(out);
  };
  return p;
}
