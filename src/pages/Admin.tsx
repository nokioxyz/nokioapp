import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { PublicLayout, PageHead } from '../components/Shell';
import { api, ApiFailure } from '../lib/api';
import { applySite, type Site } from '../lib/site';

const KEY = 'nokio.admin';
const headers = () => ({ 'x-admin-token': sessionStorage.getItem(KEY) || '' });

export default function Admin() {
  const [saved, setSaved] = useState<Site | null>(null);
  const [f, setF] = useState<Site>({ ca: '', x: '', github: '' });
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const signOut = useCallback((text?: string) => {
    if (!text) api('/admin/logout', { method: 'POST', headers: headers() }).catch(() => {});
    sessionStorage.removeItem(KEY); setSaved(null); setMsg(text ? { ok: false, text } : null);
  }, []);
  const failed = useCallback((e: unknown) => {
    if (e instanceof ApiFailure && e.code === 'admin_required') signOut('Your session has ended. Sign in again.');
    else setMsg({ ok: false, text: (e as Error).message });
  }, [signOut]);
  const show = (s: Site) => { setSaved(s); setF(s); applySite(s); };

  useEffect(() => {
    document.title = 'Admin';
    const m = document.createElement('meta'); m.name = 'robots'; m.content = 'noindex'; document.head.append(m);
    if (sessionStorage.getItem(KEY)) api<Site>('/admin/settings', { headers: headers() }).then(show).catch(failed);
    return () => m.remove();
  }, [failed]);

  const act = async (e: FormEvent, job: () => Promise<void>) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    try { await job(); } catch (x) { failed(x); } finally { setBusy(false); }
  };
  const signIn = (e: FormEvent) => act(e, async () => {
    const s = await api<{ token: string }>('/admin/login', { method: 'POST', body: { password } });
    sessionStorage.setItem(KEY, s.token); setPassword('');
    show(await api<Site>('/admin/settings', { headers: headers() }));
  });
  const save = (e: FormEvent) => act(e, async () => {
    if (f.ca.trim() !== saved!.ca && !confirm(f.ca.trim() ? `Publish this contract address?\n\n${f.ca.trim()}\n\nVisitors will use it to buy the token.` : 'Remove the contract address from the site?')) return;
    show(await api<Site>('/admin/settings', { method: 'PUT', body: f, headers: headers() }));
    setMsg({ ok: true, text: 'Saved. The site now shows these values.' });
  });
  const input = (k: keyof Site, label: string, placeholder: string, hint: string) => (
    <label className="field"><span>{label}</span>
      <input className="input mono" value={f[k]} onChange={e => { setF({ ...f, [k]: e.target.value }); setMsg(null); }} placeholder={placeholder} spellCheck={false} autoComplete="off" />
      <small className="faint">{hint}</small>
    </label>
  );
  const note = msg && <p className={msg.ok ? 'ok' : 'err'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>;

  return (
    <PublicLayout>
      <div className="page"><div className="wrap">
        <PageHead label="Admin" title={saved ? 'Site settings' : 'Sign in'} />
        {!saved ? (
          <form className="panel stack admin" onSubmit={signIn}>
            <label className="field"><span>Password</span><input className="input" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required autoFocus /></label>
            {note}
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          </form>
        ) : (
          <form className="panel stack admin" onSubmit={save}>
            {input('ca', 'Contract address', '0x…', 'Leave empty to show "launching soon".')}
            {input('x', 'X', 'https://x.com/name', 'Leave empty to hide the button.')}
            {input('github', 'GitHub', 'https://github.com/name', 'Leave empty to hide the button.')}
            {note}
            <div className="row between">
              <button className="btn btn-primary" disabled={busy || (Object.keys(f) as (keyof Site)[]).every(k => f[k] === saved[k])}>{busy ? 'Saving…' : 'Save changes'}</button>
              <button className="btn" type="button" onClick={() => signOut()}>Sign out</button>
            </div>
          </form>
        )}
      </div></div>
    </PublicLayout>
  );
}
