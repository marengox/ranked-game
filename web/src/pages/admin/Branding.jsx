import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../api.js';
import { accentVars, BrandMark, contrast, DEFAULT_BRANDING, useBranding } from '../../branding.jsx';
import { Badge, Button, Card, ErrorNote, Field, Loading, useResource, useToast } from '../../ui.jsx';

const TYPE_BY_EXT = { png: 'image/png', svg: 'image/svg+xml', ico: 'image/x-icon', webp: 'image/webp' };
const SLOT_TEXT = {
  logo: { title: 'Logo', description: 'Shown on the sign-in page, the setup wizard and the dashboards. A square mark or a short wordmark works best.' },
  favicon: { title: 'Favicon', description: 'The browser tab icon. Square, ideally 32x32 or larger.' },
};
const HEX = /^#[0-9a-f]{6}$/i;
const DARK_PANEL = '#17171f';

const kb = (n) => (n < 1024 ? `${n} bytes` : `${Math.round(n / 1024)} KB`);

function AssetCard({ slot, meta, limits, previewUrl, onChange }) {
  const toast = useToast();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const text = SLOT_TEXT[slot];

  const upload = async (file) => {
    setError(null);
    const type = file.type || TYPE_BY_EXT[file.name.split('.').pop().toLowerCase()] || 'application/octet-stream';
    if (file.size > limits.maxBytes) return setError(new Error(`${text.title} must be at most ${kb(limits.maxBytes)}`));
    setBusy(true);
    try {
      // Raw body upload: the file's bytes with its image type (see server/src/api/branding.js).
      const res = await fetch(`/api/admin/branding/${slot}`, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': type }, body: file });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new ApiError(res.status, data?.error);
      await onChange(data);
      toast(`${text.title} updated`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await onChange(await api(`/api/admin/branding/${slot}`, { method: 'DELETE' }));
      toast(`${text.title} removed`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={text.title} description={text.description} actions={meta ? <Badge tone="accent">Uploaded</Badge> : <Badge>Default</Badge>}>
      <div className="asset-row">
        <div className="asset-previews">
          <div className="asset-preview"><img src={previewUrl} alt={`${text.title} preview`} /></div>
          <div className="asset-preview dark"><img src={previewUrl} alt="" /></div>
        </div>
        <div className="stack">
          <p className="muted small">
            {meta ? `${meta.contentType}, ${kb(meta.size)}${meta.updatedBy ? `, by ${meta.updatedBy}` : ''}.` : 'Using the built-in mark.'}
            {' '}{limits.types.map((t) => t.toUpperCase()).join(', ')}, up to {kb(limits.maxBytes)}.
          </p>
          <input ref={input} type="file" hidden accept={limits.types.map((t) => `.${t},${TYPE_BY_EXT[t]}`).join(',')} onChange={(e) => e.target.files[0] && upload(e.target.files[0])} />
          <div className="row">
            <Button kind="secondary" busy={busy} onClick={() => input.current.click()}>{meta ? 'Replace' : 'Upload'}</Button>
            {meta && <Button kind="ghost" disabled={busy} onClick={remove}>Remove</Button>}
          </div>
          <ErrorNote error={error} />
        </div>
      </div>
    </Card>
  );
}

function Preview({ color, productName, logoUrl, dark }) {
  return (
    <div className={`brand-preview${dark ? ' dark' : ''}`} style={accentVars(HEX.test(color) ? color : '#4f46e5')}>
      <div className="brand"><BrandMark small logoUrl={logoUrl} productName={productName || 'Ranked'} /> {productName || 'Ranked'}</div>
      <div className="row">
        <button type="button" className="btn btn-primary">Primary</button>
        <button type="button" className="btn btn-secondary">Secondary</button>
        <span className="badge badge-accent">Badge</span>
        <a href="#preview" onClick={(e) => e.preventDefault()}>A link</a>
      </div>
    </div>
  );
}

export default function Branding() {
  const { data, error, loading, set } = useResource('/api/admin/branding');
  const { refresh } = useBranding();
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState(null);
  useEffect(() => {
    if (data && !form) setForm({ productName: data.branding.productName, accentColor: data.branding.accentColor, homeUrl: data.branding.homeUrl ?? '' });
  }, [data, form]);
  if (loading || !form) return error ? <ErrorNote error={error} /> : <Loading />;

  const changed = async (next) => {
    set(next);
    await refresh();
  };
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setSaveError(null);
    try {
      const r = await api('/api/admin/settings', { method: 'PATCH', body: { values: { 'branding.productName': form.productName, 'branding.accentColor': form.accentColor.toLowerCase(), 'branding.homeUrl': form.homeUrl.trim() } } });
      await changed(await api('/api/admin/branding'));
      toast(r.changed.length ? 'Saved' : 'No changes');
    } catch (err) {
      setSaveError(err);
    } finally {
      setBusy(false);
    }
  };

  const f = saveError?.fields || {};
  const valid = HEX.test(form.accentColor);
  const onWhite = valid ? contrast(form.accentColor, '#ffffff') : 0;
  const onDark = valid ? contrast(form.accentColor, DARK_PANEL) : 0;
  // The default accent is not a colour of its own: the dashboards and the game wear the season's palette.
  const seasonal = form.accentColor.toLowerCase() === DEFAULT_BRANDING.accentColor;
  const logoUrl = data.branding.logoUrl;
  return (
    <div className="stack-lg">
      <div className="page-head">
        <h1>Branding</h1>
        <p className="muted">Your logo, favicon, product name and colour, on the sign-in page, the dashboards and the game.</p>
      </div>
      <form onSubmit={save}>
        <Card title="Name and colour">
          <div className="stack">
            <div className="grid-2">
              <Field label="Product name" hint="Shown in the page title, the sign-in page and the dashboards." error={f['branding.productName']}>
                <input value={form.productName} maxLength={40} onChange={(e) => setForm({ ...form, productName: e.target.value })} />
              </Field>
              <Field label="Accent colour" hint="Buttons, links and the brand mark. #4f46e5 (the default) follows the season." error={f['branding.accentColor'] || (!valid ? 'Use a colour like #4f46e5' : null)}>
                <div className="color-input">
                  <input type="color" value={valid ? form.accentColor : '#4f46e5'} onChange={(e) => setForm({ ...form, accentColor: e.target.value })} aria-label="Pick accent colour" />
                  <input value={form.accentColor} maxLength={7} onChange={(e) => setForm({ ...form, accentColor: e.target.value.trim() })} />
                </div>
              </Field>
            </div>
            <Field label="Back link" hint="Where the product name in the game's top bar leads, such as your intranet. Empty: this app's home." error={f['branding.homeUrl']}>
              <input type="url" value={form.homeUrl} maxLength={300} placeholder="https://intranet.example.com/" onChange={(e) => setForm({ ...form, homeUrl: e.target.value })} />
            </Field>
            {seasonal && <div className="note">Using each season's own colours, like the game. Pick another colour to brand buttons and links with it instead.</div>}
            {valid && !seasonal && onWhite < 4.5 && <div className="note note-warn">White text on this colour is hard to read (contrast {onWhite.toFixed(1)}:1, aim for 4.5:1). Pick a darker shade.</div>}
            {valid && !seasonal && onDark < 3 && <div className="note note-warn">This colour is hard to see on dark backgrounds (contrast {onDark.toFixed(1)}:1, aim for 3:1). People using dark mode may struggle.</div>}
            {!seasonal && (
              <div className="grid-2">
                <Preview color={form.accentColor} productName={form.productName} logoUrl={logoUrl} />
                <Preview color={form.accentColor} productName={form.productName} logoUrl={logoUrl} dark />
              </div>
            )}
            {saveError && !Object.keys(f).length && <ErrorNote error={saveError} />}
            <div className="row-end"><Button busy={busy} disabled={!valid}>Save changes</Button></div>
          </div>
        </Card>
      </form>
      <AssetCard slot="logo" meta={data.assets.logo} limits={data.limits.logo} previewUrl={logoUrl || '/branding/logo'} onChange={changed} />
      <AssetCard slot="favicon" meta={data.assets.favicon} limits={data.limits.favicon} previewUrl={data.branding.faviconUrl} onChange={changed} />
    </div>
  );
}
