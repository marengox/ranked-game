// The game's offline fixture: the demo board (GET /play/api/board?demo=1) and GET /play/api/me, produced by the server's
// own demo code so the fixture can never drift from the server's shape. Written by `node src/cli.js fixture <path>`.
import { demoBoard, DEMO_PLAYERS } from './demo.js';

export function demoFixture() {
  const me = DEMO_PLAYERS[0];
  return { generated: 'node server/src/cli.js fixture', me: { email: me.email, player: me.id, name: me.name }, board: demoBoard() };
}
