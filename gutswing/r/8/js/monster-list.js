// Names and colours only, so gore, menus and the network can use them without loading any models.
// Ids stay as they were (assets, network and saved progress use them); names and looks are update 7's.
// ability: what it does besides grabbing (every monster grabs). power: one line for the menu card.
export const MONSTERS = [
  { id: 'choirmaw', name: 'BONE GUY', blurb: 'All rack and reach. Its ribs open sideways to hold you.', home: 'ward', color: 0xd9ccaa, ability: 'grab', power: 'GRABS AND OVERPOWERS' },
  { id: 'knucklewright', name: 'KNUCKLE GUY', blurb: 'Broke its fists so often they set as boulders.', home: 'forest', color: 0x6d5540, ability: 'crush', power: 'GRABS. SLAMS THE GROUND FLAT' },
  { id: 'tallow', name: 'FIRE GUY', blurb: 'Rendered down for candles. Both hands caught.', home: 'both', color: 0xd9bd84, ability: 'flame', power: 'GRABS. THROWS FIRE EVERY 5 S' }
];
