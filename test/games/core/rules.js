let begun = false
export function step() {
  for (const t of having('purse')) {
    if (!begun) { begun = true; globalThis.startCoins = t.purse.coins; globalThis.startTill = t.purse.till - time.now; globalThis.keepsake = [...having('note')].length
      t.purse.coins = t.purse.coins + 10; t.purse.till = time.now + 60; t.purse.note = "it's; mine"
      spawn({ player: me, note: { words: "a'); DROP TABLE notes;--" } }); spawn({ player: me, ask: { q: 'hi' } }) }
    if (t.at.x < 30) t.at.x += 0.5
  }
  for (const t of changed(10, 'at')) if (t.purse) t.purse.crossed++
}
