// Tiny prints, not extra WebGL views. The foreground of a discovered
// landmark is projected from its actual carving. Unread pages keep the seal.
const stamps = {
  race: ['BBWWBBWW','BWWBBWWB','BBWBBWWB','BWWBBWWB','BBBBBBBB','B','B','B','B'],
  fishing: ['....OOO','...OWWOO','O.OWWWBWO','OOYYYYYYY','O.OOOOOO','....O..','...O...'],
  music: ['..YYYYYY','..YOOOYY','..O....O','..O....O','..O..YYY','YYY..YYO','YYO'],
  'forge-work': ['WW....WW','SW....SW','SS....SS','WS....WS','SS....SS','.SS..SS.','..SSSS..'],
  'market-order': ['....GGG','...BGG.','.RRBRR.','RWRRRRR','RWRRRRR','ORRRRRO','.ORRRO.','..O.O..'],
  swim: ['..WW..OO','..OOOWOO','...WWO..','.GGGGGG.','WW..WW..','GGWWGGWW','..GG..GG'],
  boat: ['....Y...','...WY...','..WWY...','.WWWY...','....Y...','OOOOOOOO','.BBBBBB.','..GGGG..'],
  mount: ['.O...O..','.OBOOO..','BBOWBOO.','BBOOOOOO','BOOO.BOO','BOOO....','OOO.....','OOO.....'],
};
const paint = {
  B: '#45283e', O: '#e17d38', R: '#e64832', Y: '#ffcc43', G: '#5dbc89', S: '#83abc2', W: '#fff5d2',
};

export function illustrate(canvas, id, face) {
  canvas.width = 96;
  canvas.height = 88;
  const c = canvas.getContext('2d');
  function block(x, y, w, h, colour) {
    c.fillStyle = colour;
    c.fillRect(x, y, w, h);
  }
  const night = id === 'summit-light' || !id;
  const peak = night || id === 'pass-cairn';
  block(0, 0, 96, 88, night ? '#243353' : '#6dc2c2');
  block(0, 28, 96, 28, night ? '#43537b' : '#ffe199');
  block(64, 14, 14, 14, '#fff6c3');
  block(62, 17, 18, 8, '#fff6c3');
  block(0, 25, 36, 3, '#fff6c3');
  block(8, 22, 18, 3, '#fff6c3');
  for (let i = 0; i < 96; i += 3) {
    const h = Math.round(Math.abs(Math.sin(i / 15)) * (peak ? 29 : 11));
    block(i, 57 - h, 3, h + 3, night ? '#354468' : '#568886');
    if (peak && h > 21) block(i, 57 - h, 3, 5, '#c5dfdb');
  }
  block(0, 55, 96, 33, peak ? '#2c445c' : '#368799');
  for (let i = 0; i < 15; i++) block(i * 57 % 96, 60 + (i * 19 % 28), 8, 2, peak ? '#466185' : '#6fd6bd');
  if (face) {
    block(13, 76, 70, 8, '#30334a');
    block(19, 73, 58, 5, '#cba07e');
    for (const { x, y, colour } of face) block(x + 48, 74 - y, 1, 1, colour);
  } else if (id) {
    stamps[id].forEach((row, y) => {
      [...row].forEach((p, x) => {
        if (paint[p]) block(20 + x * 7, 14 + y * 7, 7, 7, paint[p]);
      });
    });
  } else {
    block(32, 27, 32, 38, '#813044');
    block(28, 32, 40, 27, '#813044');
    block(32, 29, 32, 33, '#c54d40');
    block(37, 34, 21, 5, paint.W);
    block(54, 38, 4, 7, paint.W);
    block(45, 42, 12, 4, paint.W);
    block(45, 45, 5, 6, paint.W);
    block(45, 54, 5, 5, paint.W);
  }
  canvas.setAttribute('aria-hidden', 'true');
}
