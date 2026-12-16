import { Button, Card, Field } from '../../ui.jsx';

// Mirrors the permitted world cells in server/src/engine/config.js. HQ is the fountain at (0, 0).
const PLACES = {
  'East of HQ': { x: 28, z: 0 },
  'West of HQ': { x: -28, z: 0 },
  'North of HQ': { x: 0, z: -28 },
  'South of HQ': { x: 0, z: 28 },
};
const labels = Object.keys(PLACES);
const placeOf = ({ x, z }) => labels.find((label) => PLACES[label].x === x && PLACES[label].z === z);

function Coordinates({ value, onChange, hq = false }) {
  const lat = value?.lat ?? '', lon = value?.lon ?? '';
  const change = (key, raw) => {
    const coords = { lat, lon, [key]: raw === '' ? '' : Number(raw) };
    onChange(hq && coords.lat === '' && coords.lon === '' ? null : coords);
  };
  return (
    <div className="grid-2">
      <Field label={hq ? 'HQ latitude' : 'Latitude'}>
        <input type="number" step="any" min="-90" max="90" placeholder="−90 to 90" required={!hq || lon !== ''} value={lat} onChange={(e) => change('lat', e.target.value)} />
      </Field>
      <Field label={hq ? 'HQ longitude' : 'Longitude'}>
        <input type="number" step="any" min="-180" max="180" placeholder="−180 to 180" required={!hq || lat !== ''} value={lon} onChange={(e) => change('lon', e.target.value)} />
      </Field>
    </div>
  );
}

export default function Regions({ office, regions, onChange, errors }) {
  const taken = regions.map(placeOf);
  const next = labels.find((label) => !taken.includes(label));
  const add = () => {
    // Identity survives changes to both the city and its place in the world.
    const id = crypto.getRandomValues(new Uint32Array(3)).join('-');
    onChange({ regions: [...regions, { id, name: '', lat: '', lon: '', ...PLACES[next] }] });
  };
  const update = (i, patch) => onChange({ regions: regions.map((r, j) => i === j ? { ...r, ...patch } : r) });
  return (
    <Card title="World weather" description="HQ sets daylight for everyone and the weather at the fountain. These settings never change the map or the game day.">
      <div className="stack">
        <p className="muted small">Enter the city’s coordinates in decimal degrees, or leave both blank for the default sky. Use negative numbers for south and west.</p>
        <Coordinates hq value={office} onChange={(office) => onChange({ office })} />
        {errors['company.office'] && <div className="note note-error" role="alert">{errors['company.office']}</div>}
        <div className="stack-tight">
          <h3>Office regions</h3>
          <p className="muted small">Choose up to four nearby places and a weather city for each. Weather blends as players walk between them.</p>
        </div>
        {regions.map((region, i) => (
          <div className="stack-tight" key={region.id} role="group" aria-label={`Region ${i + 1}`}>
            <div className="row">
              <strong>Region {i + 1}</strong>
              <Button type="button" className="btn btn-ghost btn-sm" aria-label={`Remove region ${i + 1}`} onClick={() => onChange({ regions: regions.filter((r) => r.id !== region.id) })}>Remove</Button>
            </div>
            <div className="grid-2">
              <div className="grid-2">
                <Field label="Place">
                  <select value={taken[i]} onChange={(e) => update(i, PLACES[e.target.value])}>
                    {labels.map((label) => <option key={label} disabled={label !== taken[i] && taken.includes(label)}>{label}</option>)}
                  </select>
                </Field>
                <Field label="Weather city">
                  <input required maxLength={60} value={region.name} onChange={(e) => update(i, { name: e.target.value })} />
                </Field>
              </div>
              <Coordinates value={region} onChange={(coords) => update(i, coords)} />
            </div>
          </div>
        ))}
        {errors['company.regions'] && <div className="note note-error" role="alert">{errors['company.regions']}</div>}
        {next && <div className="row"><Button type="button" kind="secondary" onClick={add}>Add region</Button></div>}
      </div>
    </Card>
  );
}
