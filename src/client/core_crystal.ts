// コアブレイクのコアの絵の大きさ(px)と、核に閉じ込められた物の影。絵は main.ts の coreTex が描く（結晶の柱。素材の画像は使わない）
export const CRYSTAL = { w: 78, h: 84 };
// コアの中に閉じ込められた物の影（ドット。x＝濃い・o＝薄い）: 0 ネギ・1 リンゴ・2 アイドル風の人型・3 男性風の人型。コアごとにどれか1つ（main.ts の coreTex）
export const SHADOW = [
  ['x....x..', 'xx..xx..', '.x..x...', '.xx.x...', '..xxx...', '..xx....', '..xx....', '..oo....', '..oo....', '..oo....', '..oo....', '..oo....', '..oo....', '.oooo...', 'o.o.o...'],
  ['....x.....', '....xx.oo.', '.....xoo..', '.oxxxxxxo.', 'oxxxxxxxxo', 'xxxxxxxxxx', 'xxxxxxxxxx', 'xxxxxxxxxx', '.xxxxxxxx.', '..xxx.xx..'],
  ['..........x.', '..ooooo..x..', '.ooxxxoo.x..', 'oo.xxx.oox..', 'o..xxx..x...', 'o...x..x....', '...xxxxx....', '..x.xxx.....', '....xxx.....', '...ooooo....', '..ooooooo...', '.ooooooooo..', '....x.x.....', '....x.x.....', '....x.x.....', '...xx.xx....'],
  ['...ooo...', '..ooooo..', '..xxxxx..', '...xxx...', 'oooxxxooo', 'ooooooooo', 'xooooooox', 'x.ooooo.x', 'x.ooooo.x', 'x.ooooo.x', '..xxxxx..', '..xx.xx..', '..xx.xx..', '..xx.xx..', '..xx.xx..', '.xxx.xxx.'],
];
