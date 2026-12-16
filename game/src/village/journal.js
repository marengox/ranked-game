import { createDiscoveryArt } from './art/discovery.js';
import { createFieldbook, bearing } from './journal/progress.js';
import { createChart } from './journal/map.js';
import { illustrate } from './journal/illustrations.js';

const activities = [
  ['race', 'Brook circuit', 'guild', 'Start a run at the Guild and follow the markers.'],
  ['fishing', 'Fish landed', 'harbour', 'Cast from the harbour and time the catch.'],
  ['music', 'Melodies echoed', 'tavern', 'Repeat the tune in the tavern.'],
  ['forge-work', 'Horseshoes forged', 'forge', 'Time your strikes at the forge.'],
  ['market-order', 'Orders packed', 'market', 'Pack a produce order at the market.'],
  ['mount', 'On horseback', 'stable', 'Saddle up at the stable.'],
  ['boat', 'Under sail', 'harbour', 'Launch a skiff from the pier.'],
  ['swim', 'First swim', null, 'Step into the water to swim.'],
];

export function createJournal({ root, scene, district, me, names, openPanel, notify, travelTo, visitHome, store }) {
  const doc = root.ownerDocument;
  function node(tag, cls, text = '') {
    const el = doc.createElement(tag);
    el.className = cls;
    el.textContent = text;
    return el;
  }
  function button(label, action) {
    const el = node('button', 'ib vj-action', label);
    el.type = 'button';
    el.addEventListener('click', action);
    return el;
  }
  const row = () => node('div', 'vj-row');
  const caption = text => node('span', 'vj-caption', text);
  const art = createDiscoveryArt(district.discoveries);
  scene.add(art.root);
  const book = createFieldbook({ district, me, store, notify });
  const cue = node('div', 'box vj-cue');
  cue.hidden = true;
  root.append(cue);
  let close, tracking, disposed = false, refresh, refreshHomes;
  book.ready.then(() => refresh?.());

  function update(dt, pose) {
    book.update(pose);
    cue.hidden = !tracking || !!pose.activity || !!close;
    if (cue.hidden) return;
    const { direction, steps, angle } = bearing(pose, tracking);
    const turn = angle - (Math.PI - pose.yaw);
    const facing = Math.cos(turn) > 0.94 ? 'Ahead' : Math.cos(turn) < -0.88 ? 'Behind'
      : Math.sin(turn) > 0 ? 'Right' : 'Left';
    const text = tracking.name + '\n' + (steps <= 2 ? 'Nearby' : facing + ' · ' + direction + ' ' + steps);
    if (cue.textContent !== text) cue.textContent = text;
  }

  function track(point, name) {
    const { steps, direction } = bearing(book.pose, point);
    const active = tracking?.name === name;
    const guide = button(active ? 'Stop' : 'Guide', () => {
      tracking = active ? null : { ...point, name };
      close();
    });
    guide.title = active ? 'Stop guiding' : 'Show a bearing while walking';
    const controls = node('div', 'vj-guide');
    controls.append(caption(steps <= 2 ? 'Nearby' : direction + ' · ' + steps), guide);
    return controls;
  }

  function travel(id) {
    const stop = book.destination(id);
    if (!stop) return notify('No safe landing here.');
    close();
    if (travelTo(stop.point)) tracking = null;
  }

  function map(page, initial) {
    const bar = row(), controls = row(), shortcuts = row();
    const canvas = node('canvas', 'vj-chart');
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', 'Your explored map. North is up. Drag or use arrow keys to pan.');
    const menu = node('select', 'vj-select');
    menu.setAttribute('aria-label', 'Known destinations');
    const stops = book.destinations();
    for (const { id, name, point } of stops) {
      const { steps, direction } = bearing(book.pose, point);
      const option = node('option', '', name + ' · ' + direction + ' ' + steps);
      option.value = id;
      menu.append(option);
    }
    const chart = createChart(canvas, district, book, select);
    function select(id) {
      const stop = stops.find(s => s.id === id);
      if (!stop) return;
      menu.value = stop.id;
      chart.centre(stop.point, stop.id);
    }
    menu.addEventListener('change', () => select(menu.value));
    const go = button('Travel', () => travel(menu.value));
    go.disabled = !stops.length;
    controls.append(menu, go);
    const { x, z } = book.pose;
    bar.append(caption(`You · ${Math.round(x)}, ${Math.round(z)}`),
      button('Locate', () => chart.centre(book.pose)),
      button('Zoom out', () => chart.zoom(-1)), button('Zoom in', () => chart.zoom(1)));
    shortcuts.append(button('Village centre', () => travel('centre')));
    if (book.destination('gate')) shortcuts.append(button('Your Gate', () => travel('gate')));
    shortcuts.append(button('Visit Homes', () => show('homes')));
    const key = node('div', 'vj-key');
    key.append(node('span', 'vj-player', 'You'), node('span', 'vj-place', 'Place'),
      node('span', 'vj-site', 'Landmark'), node('span', 'vj-gate', 'Gate'), caption('Dark · unexplored'));
    page.append(bar, canvas, key, controls, shortcuts);
    if (initial) select(initial);
    else chart.centre(book.pose);
  }

  function card(id, title, note, tag, action) {
    const article = node('article', 'vj-card');
    const heading = node('strong', 'vj-title', title);
    const picture = node('canvas', 'vj-picture');
    illustrate(picture, id, art.faces.get(id));
    const body = node('div', 'vj-copy');
    body.append(caption(tag), heading, node('span', 'vj-note', note));
    article.append(picture, body);
    if (action) article.append(action);
    return article;
  }

  function journal(page, featured) {
    const sites = district.discoveries;
    const count = sites.filter(site => book.records[site.id]).length;
    if (featured) {
      const print = card(featured.id, featured.name, featured.note, featured.clue);
      print.className += ' vj-featured';
      page.append(print, caption(`${count} of ${sites.length} landmarks · inspect each one with E`));
    } else {
      page.append(caption(`${count} / ${sites.length} landmarks · Follow a clue, then inspect with E.`));
      for (const site of sites) {
        const known = book.records[site.id];
        page.append(known
          ? card(site.id, site.name, site.note, site.clue, button('On map', () => show('map', site)))
          : card(null, site.clue, site.hint, 'Field clue', track(site, site.clue)));
      }
    }
  }

  function life(page) {
    const count = activities.filter(([id]) => book.records[id]).length;
    const visited = book.places.filter(place => book.records[place.id]).length;
    page.append(caption(`${count} / ${activities.length} experiences · ${visited} places visited`));
    for (const [id, title, kind, hint] of activities) {
      const result = book.records[id];
      const place = kind && book.nearest(kind);
      const tag = !result ? 'Try this' : result.bestMs ? `Best · ${(result.bestMs / 1000).toFixed(2)} s`
        : ['mount', 'swim', 'boat'].includes(id) ? 'Discovered' : `Completed · ${result.count}`;
      const where = place && book.records[place.id] ? tag + ' · ' + place.name : tag;
      page.append(card(id, title, hint, where, place && track(place.point, place.name)));
    }
  }

  function homes(page) {
    let entries;
    const search = node('input', 'vj-select');
    search.type = 'search';
    search.placeholder = 'Find a Home by name';
    search.setAttribute('aria-label', search.placeholder);
    const list = node('div', 'vj-list');
    function filter() {
      const query = search.value.trim().toLowerCase();
      const matches = entries.filter(({ name }) => name.toLowerCase().includes(query));
      list.replaceChildren(caption(`${matches.length} Homes`));
      let shown = 0;
      function more() {
        for (const { id, name } of matches.slice(shown, shown + 20)) {
          const item = row();
          item.append(node('span', 'vj-owner', name), button('Visit', () => {
            close();
            visitHome(id);
          }));
          list.append(item);
          shown++;
        }
        if (shown < matches.length) {
          const next = button('More Homes', () => { next.remove(); more(); });
          list.append(next);
        }
      }
      more();
    }
    search.value = '';
    search.addEventListener('input', filter);
    page.append(search, list);
    // Rebuild just the results, not the dialog or focused search field.
    function sync() {
      entries = district.homes.filter(h => h.id !== me && names.has(h.id))
        .map(({ id }) => ({ id, name: names.get(id) })).sort((a, b) => a.name.localeCompare(b.name));
      filter();
    }
    sync();
    return sync;
  }

  let show;
  function open(tab = 'map', featured) {
    if (disposed) return;
    close?.();
    const content = node('div', 'vj-book');
    const nav = node('nav', 'vj-tabs'), page = node('div', 'vj-page scroll');
    const tabs = new Map();
    show = (tab, site) => {
      for (const [key, control] of tabs) control.setAttribute('aria-pressed', String(key === tab));
      page.replaceChildren();
      page.scrollTop = 0;
      if (book.failed) page.append(caption('Sync interrupted · new notes may not be saved'));
      refreshHomes = null;
      if (tab === 'map') map(page, site?.id);
      else if (tab === 'homes') refreshHomes = homes(page);
      else if (tab === 'activities') life(page);
      else journal(page, site);
      refresh = tab === 'homes' ? null : () => show(tab, site);
    };
    for (const [key, label] of [['map', 'Map'], ['journal', 'Journal'], ['activities', 'Activities'], ['homes', 'Homes']]) {
      const control = button(label, () => show(key, key === 'map' ? featured : null));
      tabs.set(key, control);
      nav.append(control);
    }
    content.append(nav, page);
    show(tab, featured);
    close = openPanel({
      title: 'Fieldbook', kicker: 'Personal journal', content,
      onClose() { close = refresh = refreshHomes = show = null; },
    });
  }

  return {
    root: art.root, targets: district.discoveries, update, open, record: book.record, nearby: book.nearby,
    syncHomes() { refreshHomes?.(); },
    use(site) {
      if (disposed || !book.inspect(site)) return false;
      if (tracking?.name === site.clue) tracking = null;
      open('journal', site);
      return true;
    },
    dispose() {
      disposed = true;
      close?.();
      book.dispose();
      art.dispose();
      cue.remove();
    },
  };
}
