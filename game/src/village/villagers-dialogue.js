// A craft, a voice, and one bit of the country this person knows well.
// The venues stay usable even when their keepers are out.
const folk = {
  guild: {
    name: 'Ari Quickstep', job: 'Guild runner', action: 'Run the circuit', trail: 'pass-cairn',
    work: 'I sew a bell into every finish flag. Best sound in the world, especially when you’re out of breath.',
    advice: 'Start at the board, then take the markers in order. Save a little breath for the run back.',
    leisure: 'I’m counting footsteps for the next circuit. Lost count when the swallows took off.',
  },
  tavern: {
    name: 'Tamsin Bellrope', job: 'Innkeeper', action: 'Echo the tune', trail: 'tide-bell',
    work: 'Hear that? A spoon on a mug. The first note of every good song in this house.',
    advice: 'Listen to the whole phrase before you play it back. I hum it under my breath so I don’t lose the first note.',
    leisure: 'Out here you can hear the water keeping time. I’m trying to borrow the rhythm.',
  },
  stable: {
    name: 'Corin Greenloop', job: 'Groom', action: 'Saddle up', trail: 'pool-heron',
    work: 'The bay mare likes a soft word and the crunchy end of a carrot. In that order.',
    advice: 'Saddle up at the stable for the long roads. Keep an eye out for the bridges if you want to stay dry.',
    leisure: 'My turn to stretch my legs for a change. No saddle, no reins.',
  },
  library: {
    name: 'Sable Reed', job: 'Keeper of maps', action: 'Read field notes', trail: 'summit-light',
    work: 'Mind the ink. I’m copying a map drawn on the back of a very small leaf.',
    advice: 'Walk the blank parts of your map. Stop at odd sights along the way and look closely to fill your journal.',
    leisure: 'The edges of maps are my favourite places. Room for corrections.',
  },
  market: {
    name: 'Ivo Greengage', job: 'Orchard keeper', action: 'Pack an order', trail: 'spring-lotus',
    work: 'I can tell an apple from a pear in the dark. Can’t say the same for my last helper.',
    advice: 'Five to a basket. Pick the quantities above the crates until the apples, pears and carrots are all accounted for.',
    leisure: 'I brought a pear for the walk and ate it before I’d even left the stall.',
  },
  forge: {
    name: 'Fenna Coalheart', job: 'Smith', action: 'Strike the iron', trail: 'summit-light',
    work: 'See the colour in the heart of the iron? That’s how I know when it’s ready.',
    advice: 'Watch the horseshoe. One strike per golden glow, three good strikes in all. Let the iron breathe between them.',
    leisure: 'A little fresh air between heats. Even my eyebrows smell of smoke.',
  },
  harbour: {
    name: 'Nessa Keel', job: 'Ferry keeper', action: 'Fish or sail', trail: 'reef-wheel',
    work: 'A good knot holds a boat. A better one lets you untie it with cold fingers.',
    advice: 'At the pier, cast a line and watch for the bite, or take a skiff out to the rocks.',
    leisure: 'Looking for sea glass. The blue bits go in my cabin window.',
  },
  fountain: {
    name: 'Lumi Wick', job: 'Lamplighter', trail: 'tide-bell',
    work: 'I keep a light for the last walker home. You’d be amazed how often it’s me.',
    advice: 'From the swallow fountain, the port road runs south across the brook. North takes you up to Blue Pass.',
    leisure: 'I like to watch the ripples catch the light. Every little wave gets a turn.',
  },
};

const given = ['Briar', 'Kel', 'Pella', 'Joss', 'Moss', 'Vera', 'Linden', 'Pip', 'Edda', 'Tarro', 'Willa', 'Kit'];
const family = ['Ash', 'Crow', 'Rush', 'Brass', 'Rain', 'Rowan', 'Brook', 'Hazel', 'Plum', 'Birch', 'Elm', 'Ember'];
const trades = {
  stable: 'bridle', forge: 'spark', tavern: 'cup', market: 'seed', guild: 'stride', library: 'quill', harbour: 'fin',
};

export function residentName({ kind, village }) {
  if (!village) return folk[kind].name;
  const i = village - 1 + Object.keys(trades).indexOf(kind) * 5;
  return `${given[i % given.length]} ${family[Math.floor(i / given.length) % family.length]}${trades[kind]}`;
}

function direction(from, place) {
  const dx = place.x - from.x, dz = place.z - from.z;
  if (Math.hypot(dx, dz) < 1.5) return 'right here';
  const winds = ['south', 'southeast', 'east', 'northeast', 'north', 'northwest', 'west', 'southwest'];
  return winds[(Math.round(Math.atan2(dx, dz) * 4 / Math.PI) + 8) % 8] + ' of here';
}

function greeting({ hour, phase, to }, person, venue) {
  const when = hour < 5 ? 'Up late too?' : hour < 12 ? 'Good morning!' : hour < 17 ? 'Good afternoon!' : 'Good evening!';
  if (phase === 'work') return `${when} ${person.work}`;
  if (phase === 'leisure') return `${when} ${person.leisure}`;
  if (phase === 'rest') return `${when} I’m resting my feet. ${person.action ? 'You can still use the place without me.' : 'The lamps can mind themselves for a little while.'}`;
  const errand = to === 'rest' ? 'home for a rest' : to === 'leisure' ? 'out for a little air' : `back to ${venue.name}`;
  return `${when} Walk with me? I’m heading ${errand}.`;
}

export function talk({ target, venue, pose }, district, openPanel, visit, onClose) {
  const person = folk[venue.kind];
  const content = document.createElement('div');
  const intro = document.createElement('p'), reply = document.createElement('p');
  const actions = document.createElement('div');
  actions.className = 'ib-row';
  content.append(intro, reply, actions);
  intro.textContent = greeting(pose, person, venue);
  const directions = `${venue.name} is ${direction(target, venue)}.`;
  reply.textContent = pose.phase === 'work' ? `${venue.name} · ${person.advice}` : directions;
  reply.setAttribute('aria-live', 'polite');
  function option(label, choose) {
    const button = document.createElement('button');
    button.className = 'ib';
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', choose);
    actions.append(button);
  }
  if (visit) option(person.action, visit);
  else option('Where do you work?', () => { reply.textContent = `${directions} ${person.advice}`; });
  option('Heard a rumour?', () => {
    const sites = district.discoveries ?? [];
    const place = sites.find(s => s.id === person.trail) ?? sites[0];
    reply.textContent = place
      ? `${place.clue ?? place.name} is ${direction(target, place)}. ${place.hint ?? 'Have a look around when you get there.'}`
      : 'Beyond the brook there’s a pier on the southern shore. Try the fishing there.';
  });
  return openPanel({ title: target.name, kicker: `${person.job} · ${venue.name}`, content, onClose });
}
