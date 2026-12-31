// Rift Arena — 5v5 MOBA server (Node.js + ws). Runs as its own service (own port / own Render web service).
//   node rift-server.js        (PORT env var respected, SPEED env var only for testing)
// Server-authoritative: movement, pathfinding, minions, turrets, jungle, spells, gold, items, fog of war.
'use strict';
const http = require('http');
const { WebSocketServer } = require('ws');

const SPEED = +process.env.SPEED || 1, DT = .05, MAXH = 10, GRACE = 45000, PRE = +process.env.PRE_S || 25;
const MAXSPEC = 40, SPEC_PRE = +process.env.SPEC_PRE_S || 6, SPEC_CD = new Array(60).fill(0);   // SPECTATOR mode: watchers per match, countdown before a spectator match starts
const hyp = Math.hypot, rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const r1 = v => Math.round(v * 10) / 10, r1x = r1;

// ============================================================ champions
// ability kinds: line (skillshot), circle (ground AoE, delayed), self (AoE around caster), dash, shield, heal, buff, target
const CH = [
  { n: 'Pyra', role: 'Pyromancer', col: 0xff5a1a, rng: 11, ms: 6.7, hp: [520, 82], mp: [300, 42], ad: [50, 3], ar: [22, 3.4], mr: [30, 1.2], ai: 1.0, ps: 30, sk: [
    { n: 'Fireball', ic: '🔥', k: 'line', cd: 5, mp: 50, rng: 24, w: 1.5, spd: 34, dmg: [65, 22], ap: .65, ty: 'm', col: 0xff6a1a, d: 'Hurl a fireball that burns the first enemy hit.' },
    { n: 'Flame Pillar', ic: '🌋', k: 'circle', cd: 9, mp: 70, rng: 22, r: 5, delay: .7, dmg: [70, 28], ap: .6, ty: 'm', slow: [25, 1.5], col: 0xff3a1a, d: 'A pillar of flame erupts, damaging and slowing.' },
    { n: 'Blink', ic: '✨', k: 'dash', cd: 11, mp: 60, dist: 12, spd: 70, dmg: [0, 0], col: 0xffd24a, d: 'Teleport a short distance.' },
    { n: 'Meteor Fall', ic: '☄️', k: 'circle', cd: 65, mp: 100, rng: 45, r: 9, delay: 1.3, dmg: [200, 60], ap: .9, ty: 'm', stun: .5, col: 0xff8a2a, d: 'Call a giant meteor. Huge damage in a big area.' }] },
  { n: 'Glacia', role: 'Cryomancer', col: 0x6ad8ff, rng: 11, ms: 6.6, hp: [510, 80], mp: [320, 44], ad: [49, 3], ar: [21, 3.3], mr: [30, 1.2], ai: 1.0, ps: 30, sk: [
    { n: 'Ice Shard', ic: '🧊', k: 'line', cd: 6, mp: 50, rng: 24, w: 1.5, spd: 30, dmg: [55, 20], ap: .6, ty: 'm', slow: [45, 1.6], col: 0x8be4ff, d: 'Shoot a shard that slows the first enemy hit.' },
    { n: 'Frost Nova', ic: '❄️', k: 'self', cd: 11, mp: 70, r: 7, dmg: [60, 22], ap: .5, ty: 'm', slow: [35, 2], col: 0xbdf0ff, d: 'Burst of frost around you slows enemies.' },
    { n: 'Ice Barrier', ic: '🛡️', k: 'shield', cd: 14, mp: 60, sh: [90, 30], ap: .5, dur: 3, col: 0x8be4ff, d: 'Encase yourself in ice that absorbs damage.' },
    { n: 'Blizzard', ic: '🌨️', k: 'circle', cd: 70, mp: 100, rng: 40, r: 12, delay: .9, dmg: [170, 55], ap: .8, ty: 'm', stun: 1.1, slow: [50, 2], col: 0xaee8ff, d: 'A storm freezes and stuns everything inside.' }] },
  { n: 'Volt', role: 'Stormblade', col: 0xffe14a, rng: 4, ms: 7.1, hp: [560, 90], mp: [280, 38], ad: [56, 3.6], ar: [26, 3.6], mr: [32, 1.3], ai: .85, ps: 0, sk: [
    { n: 'Lightning Rush', ic: '⚡', k: 'dash', cd: 8, mp: 45, dist: 11, spd: 55, w: 2.5, dmg: [50, 20], ap: .5, ty: 'm', col: 0xffe14a, d: 'Dash forward, shocking enemies you pass.' },
    { n: 'Static Field', ic: '🌩️', k: 'self', cd: 9, mp: 55, r: 6, dmg: [45, 18], ap: .45, ty: 'm', slow: [30, 1.5], col: 0xfff08a, d: 'Electrify the air around you.' },
    { n: 'Overcharge', ic: '💨', k: 'buff', cd: 13, mp: 50, ms: [35, 3], col: 0xfff08a, d: 'Surge with speed.' },
    { n: 'Thunder Strike', ic: '🌩', k: 'target', cd: 60, mp: 100, rng: 20, dmg: [180, 65], ap: .9, ty: 'm', stun: .7, col: 0xffffff, d: 'Call lightning down on an enemy champion.' }] },
  { n: 'Terra', role: 'Earthshaker', col: 0x9a7a4a, rng: 4, ms: 6.5, hp: [620, 105], mp: [260, 34], ad: [54, 3.4], ar: [32, 4.2], mr: [34, 1.6], ai: .95, ps: 0, sk: [
    { n: 'Rock Throw', ic: '🪨', k: 'line', cd: 8, mp: 55, rng: 16, w: 2.2, spd: 24, dmg: [60, 20], ap: .5, ty: 'm', stun: .8, col: 0xb89a6a, d: 'Hurl a boulder that stuns.' },
    { n: 'Stone Skin', ic: '🗿', k: 'shield', cd: 14, mp: 60, sh: [120, 40], ap: .4, dur: 3.5, col: 0xb89a6a, d: 'Harden your skin to absorb damage.' },
    { n: 'Charge', ic: '🐗', k: 'dash', cd: 10, mp: 50, dist: 10, spd: 45, w: 3, dmg: [40, 16], ap: .4, ty: 'm', slow: [40, 1.2], col: 0xd2b27a, d: 'Rush forward, slowing enemies hit.' },
    { n: 'Earthquake', ic: '🌍', k: 'self', cd: 75, mp: 100, r: 11, dmg: [140, 45], ap: .7, ty: 'm', stun: 1.3, col: 0xd2b27a, d: 'Shatter the ground, stunning nearby enemies.' }] },
  { n: 'Lumi', role: 'Lightweaver', col: 0xfff2b0, rng: 10, ms: 6.6, hp: [500, 78], mp: [340, 48], ad: [48, 2.8], ar: [20, 3], mr: [30, 1.2], ai: 1.0, ps: 28, sk: [
    { n: 'Light Orb', ic: '🔆', k: 'line', cd: 5, mp: 45, rng: 24, w: 1.6, spd: 32, dmg: [50, 18], ap: .6, ty: 'm', col: 0xfff2b0, d: 'Fire an orb of pure light.' },
    { n: 'Blessing', ic: '💚', k: 'heal', cd: 12, mp: 70, r: 9, heal: [70, 25], ap: .5, col: 0x9affb0, d: 'Heal yourself and nearby allies.' },
    { n: 'Haste', ic: '🍃', k: 'buff', cd: 14, mp: 55, r: 8, ms: [30, 3], col: 0x9affd0, d: 'Grant nearby allies speed.' },
    { n: 'Radiance', ic: '🌟', k: 'self', cd: 70, mp: 110, r: 14, heal: [150, 50], hap: .6, dmg: [110, 40], ap: .5, ty: 'm', col: 0xffffff, d: 'Heal allies and sear enemies around you.' }] },
];
CH.push({ n: 'Ancient Feather', role: 'Phoenix Jungler', col: 0xff7a1a, rng: 9, ms: 6.9, hp: [540, 88], mp: [300, 40], ad: [52, 3.4], ar: [24, 3.5], mr: [28, 1.3], ai: 1.0, ps: 34, sk: [] });

// ---- shared spell book (every champion uses the same 12 spells; switch pages to reach them) ----
const SPELLS = [
  { n: 'Fireball', ic: '🔥', k: 'line', cd: 4, mp: 40, rng: 26, w: 1.5, spd: 34, dmg: [60, 14], ap: .6, ty: 'm', splash: 5, splashDmg: .85, airburst: 1, col: 0xff6a1a, d: 'Fiery orb that explodes in a 5m area for 85% damage to everything nearby. It also bursts where it lands if it hits nothing, so you can aim at the ground and catch groups.', lv: 1 },
  { n: 'Prism Beam', ic: '🌈', k: 'line', chg: .8, beam: 1, cd: 9, mp: 70, rng: 34, w: 1.7, spd: 150, pierce: 1, endBurst: 4.5, dmg: [90, 20], ap: .8, ty: 'm', col: 0xff7af0, d: 'Piercing beam. Hits everything in a line.', lv: 1 },
  { n: 'Water Orb', ic: '💧', k: 'line', cd: 3, mp: 28, rng: 24, w: 1.4, spd: 30, dmg: [35, 8], ap: .4, ty: 'm', slow: [40, 2], splash: 4.5, splashDmg: .85, splashSlow: 1, airburst: 1, col: 0x4aa8ff, d: 'Soaking orb that bursts in a 4.5m area, damaging and slowing everything nearby (85% damage to the others). It also bursts where it lands if it hits nothing.', lv: 1 },
  { n: 'Arcane Trap', ic: '🪤', k: 'trap', cd: 10, mp: 50, rng: 24, r: 3.4, arm: 1, life: 30, dmg: [45, 10], ap: .4, ty: 'm', root: 2, col: 0xc070ff, d: 'Hidden rune. Roots the first foe who steps on it.', lv: 1 },
  { n: 'Thunder', ic: '⚡', k: 'circle', cd: 8, mp: 60, rng: 30, r: 4.5, delay: 1, echo: .45, dmg: [85, 18], ap: .7, ty: 'm', stun: .4, col: 0xfff060, d: 'Lightning strikes a chosen spot after a short delay.', lv: 1 },
  { n: 'Frost Shards', ic: '❄️', k: 'line', cd: 6, mp: 46, rng: 22, w: .9, spd: 42, cnt: 3, spread: .13, splash: 2.2, dmg: [26, 6], ap: .3, ty: 'm', slow: [25, 1.5], col: 0xbdf0ff, d: 'A fan of three icy shards.', lv: 1 },
  { n: 'Wind Blink', ic: '🌀', k: 'flash', cd: 12, mp: 40, dist: 14, land: { r: 5.5, dmg: [24, 5], ap: .25, kb: 5, slow: [25, 1.2] }, col: 0x9affd0, d: 'Blink forward and shock foes where you land. Stops at walls, but leaps river cliffs with extra range (the only way across besides the ramps).', lv: 1 },
  { n: 'Aegis', ic: '🛡️', k: 'shield', cd: 14, mp: 55, sh: [100, 20], ap: .6, dur: 4, share: 7, col: 0x8be4ff, d: 'Barrier that absorbs damage.', lv: 1 },
  { n: 'Gust', ic: '💨', k: 'line', cd: 7, mp: 36, rng: 20, w: 1.8, spd: 38, dmg: [18, 4], ap: .2, ty: 'm', kb: 9, splash: 3.2, splashKb: 1, col: 0xd8f8ff, d: 'Blast of wind that shoves foes back.', lv: 1 },
  { n: 'Meteor', ic: '☄️', k: 'circle', cd: 40, mp: 110, rng: 40, r: 8, delay: 1.6, echo: .4, dmg: [190, 35], ap: .9, ty: 'm', kb: 7, stun: .5, col: 0xff8a2a, d: 'Huge impact. Damages and knocks back. Unlocks at level 3.', lv: 3 },
  { n: 'Tornado', ic: '🌪️', k: 'line', torn: 1, aoe: 4.5, cd: 14, mp: 70, rng: 22, w: 1.7, spd: 12, dmg: [40, 8], ap: .4, ty: 'm', col: 0xcfe8ef, d: 'Rolls through walls, towers and minions (damaging minions). Stops on the first enemy champion: lifts, stuns and twirls it for 2s (no damage). Unlocks at level 2.', lv: 2 },
  { n: 'Black Hole', ic: '🕳️', k: 'bh', cd: 120, mp: 150, rng: 36, r: 11, core: 2.8, life: 5, dEdge: [26, 2.2], dCore: [46, 3.4], ap: .35, pctE: .012, pctC: .028, col: 0x9a5aff, d: 'Flat gravity well. Drags foes in: Nothing escapes except by dashing or blinking out. Heavy damage, worst in the core (plus a % of max HP). Unlocks at level 6.', lv: 6 },
];
// ---- SUPPORT spell book: 4 sets x 3 buttons (indices 12..23). Mage keeps 0..11. Switching sets = the existing page switch. ----
// Formulas use the caster's LEVEL (lvl) + AP + Heal Power (hpw) / Shield Power (shpw) from items + CDR. All cooldowns are cut by CDR (cap 40%).
const SUP = 12;
const SUP_SETS = [{ n: 'Healer', col: '#5aff8a' }, { n: 'Shielder', col: '#4aa8ff' }, { n: 'Enchanter', col: '#c070ff' }, { n: 'Warden', col: '#ffd24a' }];
SPELLS.push(
  // ---- SET 1: HEALER (green) ----
  { n: 'Mending Light', ic: '💚', k: 'atarget', eff: 'heal', cd: 6, mp: 50, rng: 36, heal: [60, 12], ap: .7, low: .5, lowBonus: .3, col: 0x66ff8a, d: 'Heal one ally from long range (36m): 60 + 12/level + 70% AP. Allies under 50% HP are healed 30% more. Aim at an ally (no ally aimed = yourself).', lv: 1 },
  { n: 'Radiant Aura', ic: '🌿', k: 'aura', aim: 1, cd: 16, mp: 80, rng: 32, r: 14, dur: 6, hps: [10, 3], ap: .15, col: 0x38d86a, d: 'AIM a healing field (range 32m, 14m wide) anywhere. For 6s every ally inside regenerates 10 + 3/level + 15% AP HP per second.', lv: 1 },
  { n: 'Life Spring', ic: '🌱', k: 'spring', aim: 1, cd: 90, mp: 180, rng: 46, r: 12, rAp: .4, orb: 30, dur: 6, burst: [110, 20], bap: .7, hps: [20, 4], hap: .15, purify: 1, col: 0x4dff7a, d: 'ULTIMATE. AIM a green orb up to 46m away. It flies there and bursts open into a huge 12m life circle on the ground: allies inside are healed 110 + 20/level + 70% AP instantly, then regenerate 20 + 4/level + 15% AP HP per second for 6s. PURIFY: cleanses debuffs, crowd control, Heal Cut and Shield Cut, and blocks new ones for 3s. Unlocks at level 6.', lv: 6 },
  // ---- SET 2: SHIELDER (blue) ----
  { n: 'Aegis Shield', ic: '🛡️', k: 'atarget', eff: 'shield', cd: 9, mp: 60, rng: 36, sh: [70, 14], ap: .8, dur: 4, brk: { ms: 15, dur: 2 }, col: 0x3a8cff, d: 'Shield one ally from long range (36m) for 4s: 70 + 14/level + 80% AP. If the shield breaks early they gain +15% move speed for 2s.', lv: 1 },
  { n: 'Bulwark', ic: '🔰', k: 'bulwark', aim: 1, cd: 18, mp: 90, rng: 32, r: 14, sh: [35, 7], ap: .4, dur: 3.5, col: 0x5ab4ff, d: 'AIM a shield burst (range 32m, 14m wide): ALL allies inside get a shield for 3.5s: 35 + 7/level + 40% AP each. Unlocks at level 2.', lv: 2 },
  { n: 'Refuge Dome', ic: '🔵', k: 'dome', aim: 1, cd: 80, mp: 140, rng: 34, r: 11, rAp: .5, dur: 7, durLv: .05, red: .6, purify: 1, col: 0x7a9cff, d: 'AIM a huge dome (range 34m, 11m wide + 0.5m per 50 AP) for 7s + 0.05s/level. Enemy damage from OUTSIDE onto allies INSIDE is cut by 40%. PURIFY: allies that are inside (or step in) are cleansed of debuffs, crowd control, Heal Cut and Shield Cut and immune to new ones for 3s. Enemies standing inside deal full damage. Unlocks at level 4.', lv: 4 },
  // ---- SET 3: ENCHANTER (purple) ----
  { n: 'Life Drainer', ic: '🌳', k: 'drain', cd: 14, mp: 40, grove: 30, chan: 2, miss: .10, heal: [0, 8], ap: .6, ally: .3, link: 30, treeCd: 20, col: 0xa04cff, d: 'LONG RANGE: the nearest tree within 30m (or the tree nearest your aim) feeds you. Channel 2s (cannot move) and the tree falls (it regrows after 20s). Heals you: 10% of your missing HP + 8/level + 60% AP. AIM AT AN ALLY (within 30m) to send the heal to them instead (+30%), or press again while channeling and aim at an ally. Stun cancels it.', lv: 1 },
  { n: 'Weakening Curse', ic: '☠️', k: 'curse', cd: 14, mp: 60, rng: 34, dur: 4, dd: [.25, .003], slow: [20, 4], col: 0x8a2fd0, d: 'Curse one enemy champion (range 34m) for 4s: they deal 25% (+0.3%/level) less damage and are slowed 20%. Unlocks at level 2.', lv: 2 },
  { n: 'Time Warp', ic: '⏳', k: 'warp', aim: 1, cd: 60, mp: 120, rng: 30, r: 14, cdr: 2, slow: [30, 2], col: 0xe0a0ff, d: 'AIM a time burst (range 30m, 14m wide). Allies inside instantly get all cooldowns reduced by 2s. Enemies inside are slowed 30% for 2s. Unlocks at level 4.', lv: 4 },
  // ---- SET 4: WARDEN (yellow) ----
  { n: 'Binding Light', ic: '🔆', k: 'line', cd: 11, mp: 55, rng: 38, w: 1.3, spd: 40, dmg: [40, 8], byLvl: 1, ap: .5, ty: 'm', rootS: [1.2, .02], col: 0xffd84a, d: 'Fire a long light bolt (38m). The first enemy hit takes 40 + 8/level + 50% AP (low on purpose) and is ROOTED for 1.2s + 0.02s/level.', lv: 1 },
  { n: 'Rescue Pull', ic: '🪢', k: 'atarget', eff: 'pull', wcd: 1, cd: 16, mp: 70, rng: 52, col: 0xffb347, d: 'Instantly pull one ally (up to 52m away) to you and cleanse them (removes stun, root, slow, knockback). Unlocks at level 2.', lv: 2 },
  { n: 'Divine Intervention', ic: '🌟', k: 'atarget', eff: 'invuln', wcd: 1, cd: 100, mp: 150, rng: 36, dur: 2, col: 0xfff0c0, d: 'ULTIMATE. One ally (up to 36m away) is INVINCIBLE for 2s (fixed, never scales). They cannot attack or cast while it lasts. Aim at yourself or nothing to protect yourself. Unlocks at level 6.', lv: 6 },
);
// ---- LATE BLOOM (marksman) spell book: 4 sets x 3 buttons (indices 24..35). Almost everything enhances the basic attack.
// Passive LATE BLOOM: +3 AD per level (+5 more per level after 10) and +1.5% attack speed per level, so you are weak early and carry late.
const LB = 24, LATE_RANGE = 6;   // marksman bonus basic-attack range (m)
const LATE_BLD = .75;            // marksman basic attacks deal 25% less damage to turrets / inhibitors / nexus: minions are the main way to push
const LOW_LS = 1.4;              // marksman / fighter item lifesteal multiplier below 50% HP (+40%)
const FT = 36, JG = 48;   // Front (fighter) spell book: indices 36..47
const ROLE_BASE = { mage: 0, support: SUP, late: LB, front: FT, jungle: JG };
const FRONT_SETS = [{ n: 'Cataclysm', col: '#ff8a3a' }, { n: 'Storm', col: '#4ab0ff' }, { n: 'Bastion', col: '#ffd24a' }, { n: 'Warbringer', col: '#ff4a4a' }];
const LATE_SETS = [{ n: 'Rapid Fire', col: '#ff9a3a' }, { n: 'Deadeye', col: '#ffe24a' }, { n: 'Bloodlust', col: '#ff4a6a' }, { n: 'Piercing', col: '#6ab4ff' }];
SPELLS.push(
  // ---- SET 1: RAPID FIRE (attack speed / DPS, orange) ----
  { n: 'Quickdraw', ic: '💨', k: 'flash', late: 'quick', cd: 12, mp: 45, dist: 8, as: [.40, .006], dur: 4, col: 0xffa13a, d: 'Roll 8m toward the aim and gain +40% (+0.6%/level) attack speed for 4s. Your only escape.', lv: 1 },
  { n: 'Barrage', ic: '🎆', k: 'lbuf', late: 'multi', cd: 16, mp: 60, dur: 4, multi: [.5, .004], col: 0xff7a2a, d: 'For 4s each basic attack also hits up to 2 other enemies near the target for 50% (+0.4%/level) damage. Unlocks at level 2.', lv: 2 },
  { n: 'Bullet Storm', ic: '🌀', k: 'lbuf', late: 'storm', cd: 90, mp: 110, dur: 6, as: [.70, .005], ms: 20, col: 0xffc06a, d: 'ULTIMATE. 6s of +70% (+0.5%/level) attack speed and +20% move speed. Unlocks at level 6.', lv: 6 },
  // ---- SET 2: DEADEYE (critical, yellow) ----
  { n: 'Focus', ic: '🎯', k: 'lbuf', late: 'focus', cd: 14, mp: 50, dur: 5, crit: [.30, .004], col: 0xffe24a, d: 'For 5s gain +30% (+0.4%/level) critical strike chance.', lv: 1 },
  { n: 'Headshot', ic: '☠️', k: 'line', late: 'head', cd: 9, mp: 65, rng: 44, w: 1.0, spd: 90, dmg: [20, 6], byLvl: 1, ad: 1.0, ty: 'p', forceCrit: 1, col: 0xfff08a, d: 'Sniper bolt that always CRITS: 20 + 6/level + 100% AD, multiplied by your crit damage. Stops at the first enemy. Unlocks at level 2.', lv: 2 },
  { n: 'Deadeye', ic: '👁️', k: 'lbuf', late: 'dead', cd: 90, mp: 100, dur: 6, crit: [.25, 0], critd: .5, col: 0xffd000, d: 'ULTIMATE. 6s: +25% crit chance, +50% crit damage, and every crit cuts all your cooldowns by 1s. Unlocks at level 6.', lv: 6 },
  // ---- SET 3: BLOODLUST (lifesteal, crimson) ----
  { n: 'Bloodthirst', ic: '🩸', k: 'lbuf', late: 'thirst', cd: 11, mp: 50, dur: 5, ls: [.25, .003], col: 0xff4a6a, d: 'For 5s your basic attacks heal for +25% (+0.3%/level) of damage dealt.', lv: 1 },
  { n: 'Siphon Shot', ic: '🧛', k: 'line', late: 'siphon', cd: 10, mp: 60, rng: 40, w: 1.2, spd: 80, dmg: [15, 5], byLvl: 1, ad: .7, ty: 'p', lsAll: 1, col: 0xd02050, d: 'Bolt for 15 + 5/level + 70% AD. You heal for 100% of the damage dealt (33% vs minions and monsters). Unlocks at level 2.', lv: 2 },
  { n: 'Crimson Pact', ic: '🩸', k: 'lbuf', late: 'pact', cd: 80, mp: 100, dur: 6, ls: [.30, 0], shMax: .25, col: 0xa00030, d: 'ULTIMATE. 6s: +30% lifesteal and healing beyond full HP becomes a shield (up to 25% max HP). Unlocks at level 6.', lv: 6 },
  // ---- SET 4: PIERCING (raw damage, blue) ----
  { n: 'Piercing Arrow', ic: '🏹', k: 'line', late: 'pierce', cd: 8, mp: 55, rng: 46, w: 1.1, spd: 90, dmg: [25, 7], byLvl: 1, ad: 1.0, ty: 'p', pierce: 1, col: 0x6ab4ff, d: 'Arrow that passes through EVERYTHING: 25 + 7/level + 100% AD to every enemy in the line.', lv: 1 },
  { n: 'Sunder', ic: '🔨', k: 'lbuf', late: 'sunder', cd: 14, mp: 50, dur: 6, col: 0x9ac8ff, d: 'For 6s your basic attacks shred 8% armor per hit (stacks 5x, 4s). Unlocks at level 2.', lv: 2 },
  { n: 'Hail of Arrows', ic: '🌧️', k: 'hail', late: 'hail', cd: 75, mp: 120, rng: 42, r: 8, dmg: [25, 8], byLvl: 1, ad: .6, ty: 'p', vol: 3, gap: .6, slow: [35, 1.2], col: 0x3a86e0, d: 'ULTIMATE. Rain of arrows: 3 volleys (25 + 8/level + 60% AD each) over ~2s in a big circle, slowing 35%. Unlocks at level 6.', lv: 6 },
);
// ============================================================ FRONT (fighter / tank): 12 spells, 4 sets. Every spell deals HALF physical (AD) and HALF magic (AP) damage; most heal you (vamp).
SPELLS.push(
  // ---- SET 1: CATACLYSM (orange) - crowd control and area ----
  { n: 'Titan Leap', ic: '🦘', k: 'flash', leapy: 1, cd: 14, mp: 60, dist: 16, land: { r: 11, dmg: [40, 12], ad: .45, ap: .45, split: 1, air: 1.2, vamp: .22, crack: 1 }, col: 0xff7a28, d: 'Jump toward the aimed spot (up to 16m). The landing cracks the ground: 40 + 12/level + 45% AD + 45% AP (half physical, half magic) in a wide area and everyone hit is thrown airborne for 1.2s. Heals 22% of damage dealt.' },
  { n: 'Gravity Well', ic: '🌀', k: 'vortex', cd: 22, mp: 90, rng: 32, r: 10, dur: 5, dmg: [24, 5], ad: .2, ap: .2, split: 1, vamp: .30, col: 0xd0602a, d: 'Aim a circle. For 5s enemies inside are slowly sucked toward the middle while taking continuous damage (24 + 5/level + 20% AD + 20% AP per second: half at the edge, full in the core). Heals 30% of damage dealt. Unlocks at level 2.', lv: 2 },
  { n: 'Hurricane', ic: '🌪️', k: 'hurr', cd: 8, mp: 25, drain: 18, r: 14, dmg: [12, 2.4], ad: .11, ap: .11, split: 1, vamp: .30, col: 0xffb060, d: 'TOGGLE (on / off). A huge, wide storm of orbiting particles surrounds you and moves with you, like a giant Gravity Well that does NOT pull anyone in: 12 + 2.4/level + 11% AD + 11% AP damage per second to everything inside, and you heal for 30% of the damage dealt. Costs 18 mana per second. Press again to switch it off. Unlocks at level 3.', lv: 3 },
  // ---- SET 2: STORM (blue) - defense and mobility ----
  { n: 'Bulwark Cylinder', ic: '🛢️', k: 'cyl', cd: 18, mp: 70, r: 12, dur: 5, sh: [90, 18], ad: .5, ap: .5, dr: .25, col: 0x4ab0ff, d: 'A wide cylinder of force rises around you. For 5s you gain a shield (90 + 18/level + 50% AD + 50% AP) and take 25% less damage. Allies inside get half of both.' },
  { n: 'Static Shock', ic: '⚡', k: 'zap', cd: 12, mp: 60, rng: 16, r: 5, dmg: [40, 10], ad: .4, ap: .4, split: 1, stun: 1, vamp: .30, ms: 30, dur: 3, dps: [15, 4], dpa: .15, col: 0x8ae8ff, d: 'Electrocute the enemy at the aimed spot: 40 + 10/level + 40% AD + 40% AP, stuns for 1s and keeps shocking for 3s (15 + 4/level per second). You gain +30% movement speed for 3s and heal 30% of damage dealt. Unlocks at level 2.', lv: 2 },
  { n: 'Orb Form', ic: '🔮', k: 'orb', cd: 45, mp: 80, dur: 3.5, ms: 60, col: 0xa0a8ff, d: 'ULTIMATE. Morph into an orb for 3.5s: invincible and untargetable, +60% movement speed, and you glide through walls and terrain. You cannot attack or cast (press again to end early). Unlocks at level 6.', lv: 6 },
  // ---- SET 3: BASTION (gold) - tanking and sustain ----
  { n: "Challenger's Roar", ic: '🦁', k: 'burst', cd: 14, mp: 50, r: 12, dmg: [35, 9], ad: .35, ap: .35, split: 1, slow: [30, 2], cur: [.20, 3], vamp: .35, col: 0xffd24a, d: 'A roar around you: 35 + 9/level + 35% AD + 35% AP, slows 30% for 2s and enemies deal 20% less damage for 3s. Heals 35% of damage dealt.' },
  { n: 'Iron Will', ic: '🛡️', k: 'fbuf', cd: 20, mp: 60, dur: 3, dr: .40, cc: 1.5, hot: .12, col: 0xe0b030, d: 'For 3s take 40% less damage and regenerate 12% of your max HP. Clears crowd control and makes you immune to it for 1.5s. Unlocks at level 2.', lv: 2 },
  { n: 'Colossus', ic: '🗿', k: 'fbuf', cd: 100, mp: 120, dur: 8, dr: .25, sh: [200, 40], ad: .5, ap: .5, big: [.25, .25, .20], col: 0xf0c860, d: 'ULTIMATE. Grow into a giant for 8s: a big shield (200 + 40/level), 25% less damage taken, +25% AD and AP and +20% lifesteal on basic attacks. Unlocks at level 6.', lv: 6 },
  // ---- SET 4: WARBRINGER (red) - continuous damage and engage ----
  { n: 'Chain Hook', ic: '⛓️', k: 'line', cd: 12, mp: 60, rng: 30, w: 2.2, spd: 55, dmg: [30, 8], ad: .35, ap: .35, split: 1, pullTo: 1, slow: [30, 1.5], vamp: .30, col: 0xff4a4a, d: 'Throw a chain: the first enemy hit takes 30 + 8/level + 35% AD + 35% AP, is slowed 30% and is YANKED to you. Heals 30% of damage dealt.' },
  { n: 'Shockwave', ic: '🌊', k: 'line', cd: 9, mp: 55, rng: 26, w: 5.2, spd: 40, pierce: 1, dmg: [45, 12], ad: .45, ap: .45, split: 1, slow: [35, 1.5], vamp: .35, col: 0xd03a3a, d: 'A wide wave that passes through every enemy: 45 + 12/level + 45% AD + 45% AP and a 35% slow. Heals 35% of damage dealt per target. Unlocks at level 2.', lv: 2 },
  { n: 'Seismic Slam', ic: '💥', k: 'circle', cd: 80, mp: 130, rng: 26, r: 15, delay: .9, dmg: [150, 30], ad: .8, ap: .8, split: 1, air: 1.2, vamp: .50, crack: 1, col: 0xa02020, d: 'ULTIMATE. Smash the ground at the aimed spot after a short delay: 150 + 30/level + 80% AD + 80% AP in a huge area, throws enemies airborne for 1.2s and cracks the earth. Heals 50% of damage dealt. Unlocks at level 6.', lv: 6 },
);
// ============================================================ JUNGLE: ANCIENT FEATHER (the Phoenix) - 12 spells, 4 sets (indices 48..59)
// Hybrid fighter: every spell deals half physical / half magic damage (split:1). Jungle role only; the Phoenix can only be played as the Jungler.
// OBJECTIVES: the Jungler deals +160% damage to jungle camp monsters and +50% to the Dragon and Drovalt; every other role deals 28% less to them.
const PM_DUR = 5, PM_AMP = .20, PM_COMBO = 2;   // PHOENIX SONG MARK: lasts 5s, the next Phoenix skill deals +20% to it (its whole combo, min 2s)
const JG_LS = .25, JG_OBJ = 1.5, JG_MON = 2.6, OTHER_OBJ = .72, PH_CH = 5;   // JG_MON: Phoenix damage vs ordinary jungle camp monsters (+160%); JG_OBJ: vs the Dragon / Drovalt (+50%)
const JG_SETS = [{ n: 'Burst', col: '#ff7a1a' }, { n: 'Blessings', col: '#ffd24a' }, { n: 'Fire', col: '#ff4a3a' }, { n: 'Vision', col: '#c8a0ff' }];
SPELLS.push(
  // ---- SET 1: BURST (orange) ----
  { n: 'Fire Dance', ic: '🔥', k: 'jfd', jg: 'fd', cd: 11, mp: 60, rng: 38, r: 3, orb: 8, dmg: [12, 3], ad: .08, ap: .10, vamp: .06, burn: [5, 1, .04, .06, 3], col: 0xff7a1a, lv: 1, d: 'Press once: 5 fireballs orbit you (8s). Press again and AIM: they fly to the enemy, monster or objective near the aim point (38m range). Each hits for 12 + 3/level + 8% AD + 10% AP, then burns for 3s.' },
  { n: 'Splash', ic: '💦', k: 'jspl', jg: 'spl', cd: 14, mp: 70, rng: 26, ang: .5, dmg: [40, 8], ad: .35, ap: .40, vamp: .06, stunH: 2, stunO: 3, col: 0xffa23a, lv: 2, d: 'Splash a long fire cone (26m, curved front). Damage 40 + 8/level + 35% AD + 40% AP and STUN: 3s on monsters, minions and objectives, 2s on champions.' },
  { n: 'Phoenix Song', ic: '🎵', k: 'jsong', jg: 'song', cd: 24, mp: 100, rng: 28, r: 6, waves: 5, gap: .55, spd: 14, dmg: [6, 1.2], ad: .05, ap: .07, heal: [5, 1], hap: .08, col: 0xffc04a, lv: 3, d: 'Send 5 wide circular fire waves (12m across) forward. Enemies inside burn every 0.5s (6 + 1.2/level + 5% AD + 7% AP); allies (and you) inside are healed. Each unit is hit at most twice per second. SONG MARK: every enemy champion a wave touches gets a small copy of the song ring bound to them for 5s. The next Phoenix skill that hits a marked champion deals +20% damage (the whole combo of that cast) and breaks the mark.' },
  // ---- SET 2: BLESSINGS (gold) ----
  { n: 'Flock', ic: '🕊️', k: 'jflock', jg: 'flock', cd: 26, mp: 60, dur: 6, ms: 50, col: 0xffe27a, lv: 1, d: 'Take flight for 6s: +50% move speed and you leave a trail of fire.' },
  { n: 'Shield', ic: '🛡️', k: 'jshd', jg: 'shd', cd: 20, mp: 70, dur: 5, sh: [60, 15], ad: .30, ap: .50, dr: .15, res: [18, 2], col: 0xffd24a, lv: 2, d: 'Gain a shield for 5s (60 + 15/level + 30% AD + 50% AP), 15% less damage taken and bonus armor AND magic resist (18 + 2/level).' },
  { n: 'Shell', ic: '🥚', k: 'jshell', jg: 'shell', cd: 70, mp: 120, dur: 5, heal: .30, lr: 7.5, ldmg: [14, 3], lad: .10, lap: .12, col: 0xff9a2a, lv: 5, d: 'Turn into an egg for 5s: untouchable, immune to every spell and crowd control, restore 30% max HP. You cannot move or act. A lava pool burns enemies who step inside (14 + 3/level per 0.5s).' },
  // ---- SET 3: FIRE (red) ----
  { n: 'Fire Set', ic: '🟧', k: 'jrect', jg: 'rect', cd: 16, mp: 90, rng: 30, rw: 9, rl: 20, delay: .6, dmg: [45, 9], ad: .30, ap: .40, vamp: .06, root: .8, col: 0xff6a2a, lv: 3, d: 'AIM a rectangle (9m x 20m, range 30m). After 0.6s everything inside is swept onto the middle line, damaged (45 + 9/level + 30% AD + 40% AP) and rooted for 0.8s.' },
  { n: 'Phoenix Laser', ic: '🔆', k: 'jlaser', jg: 'laser', cd: 12, mp: 80, rng: 42, w: 1.5, spd: 90, dmg: [50, 9], ad: .35, ap: .45, vamp: .06, col: 0xff3a2a, lv: 1, d: 'Fire a laser from above your head slanting down into the ground ahead. It sweeps 42m forward and damages every enemy once: 50 + 9/level + 35% AD + 45% AP.' },
  { n: 'Phoenix Call', ic: '🐦‍🔥', k: 'jcall', jg: 'call', cd: 100, mp: 160, rng: 40, r: 6, r2: 15, T: 1.6, wspd: 48, wmax: 330, dmg: [160, 32], ad: .60, ap: .80, col: 0xff5a1a, lv: 6, d: 'ULTIMATE. A great fire Phoenix dives from the sky onto the aimed spot (40m). Epicenter (6m) = full damage 160 + 32/level + 60% AD + 80% AP, 60% in a 15m ring, and shockwaves cross the ENTIRE map for 5% damage to every enemy.' },
  // ---- SET 4: VISION (violet) ----
  { n: 'Phoenix Clone', ic: '👥', k: 'jclone', jg: 'clone', cd: 24, mp: 90, rng: 30, dur: 10, hp: .40, col: 0xc8a0ff, lv: 2, d: 'Place a clone of yourself (30m). It can be targeted and basic-attacks enemies for 10s. Its HP bar looks full but it has only 40% of your max HP.' },
  { n: 'Magma Flow', ic: '🌋', k: 'jmagma', jg: 'magma', cd: 18, mp: 100, rl: 30, rw: 10, dur: 5, sweep: .5, dmg: [14, 3], ad: .12, ap: .16, vamp: .04, col: 0xff4a1a, lv: 3, d: 'AIM a wide magma strip (10m x 30m) flowing out of you. The ground burns for 5s: enemies inside take 14 + 3/level (+12% AD, +16% AP) every 0.5s.' },
  { n: 'Phoenix Souls', ic: '👻', k: 'jswarm', jg: 'swarm', cd: 110, mp: 150, rng: 140, num: 20, life: 12, atk: 10, per: 5, spd: 22, dmg: [3, .6], ad: .04, ap: .05, vamp: 0, col: 0xd8b0ff, lv: 6, d: 'ULTIMATE. Send 20 ghostly Phoenix clones 140m across the map (half of it). They grant vision where they pass, swarm any enemy they meet (max 5 per enemy, no overlap) and throw fireballs for 10s, then roam and fade after 12s.' }
);
const ROLES = [
  { id: 'support', n: 'Support', ic: '💚', ok: 1, sub: 'Heal · Shield · Enchant · Warden', d: 'Keeps the team alive. 3 buttons + a set switch = 4 sets (Healer, Shielder, Enchanter, Warden) and the Soul Link passive. Long range, tanky, and most spells are aimed on the ground. Scales with level, AP, Heal Power and Cooldown Reduction.' },
  { id: 'late', n: 'Late Bloom', ic: '🏹', ok: 1, sub: 'Marksman', d: 'Long-range marksman: attack range and damage grow every level. Weak early, deadly late: 12 spells that supercharge your basic attacks (Rapid Fire, Deadeye, Bloodlust, Piercing). Deals 25% less damage to buildings: push with your minions.' },
  { id: 'mage', n: 'Mage', ic: '🔮', ok: 1, sub: 'Spell damage', d: 'Burst and control with the 12 magic spells. PASSIVE: Arcane Reserve (+15% HP, bonus resists, faster mana regen) and Arcane Surge (each spell hit on a champion stacks +3% spell damage, max 5 for 5s, and refunds 2% mana).' },
  { id: 'front', n: 'Front', ic: '⚔️', ok: 1, sub: 'Fighter · Tank', d: 'Tanky bruiser. 12 spells in 4 sets (Cataclysm, Storm, Bastion, Warbringer): leaps, pulls, a hurricane, a shield cylinder and an orb form. All spell damage is half physical (AD) and half magic (AP), and most spells heal you. PASSIVE: Unbreakable Heal (spell hits on champions heal 1.5% of your max HP, up to 3 times per second) and item vamp / lifesteal is +40% stronger below 50% HP.' },
  { id: 'jungle', n: 'Jungle', ic: '🌲', ok: 1, sub: 'Jungler', d: 'Jungler: only the Ancient Feather (Phoenix) can play it. Hybrid AD / AP, +160% damage to jungle monsters and 25% lifesteal from them, +50% damage to the Dragon and Drovalt (every other role deals 28% less to them). 12 spells in 4 sets: Burst, Blessings, Fire and Vision.' },
];
const ROLE_OK = { support: 1, mage: 1, late: 1, front: 1, jungle: 1 };
// Front spell indices resolved by name (the old bot code used hard-coded numbers that had drifted: Orb Form, Hurricane and Seismic Slam were never cast)
// ===== MAGE II "Maykr": a second mage (role stays Mage) with her own 12 spells =====
const M2 = SPELLS.length, M2_SETS = [{ n: 'Storm', col: '#7ad8ff' }, { n: 'Void', col: '#c07aff' }, { n: 'Bloom', col: '#ff8ae0' }, { n: 'Star', col: '#ffd86a' }];   // 4 sets of 3: the phone shows 3 buttons per set
const m2s = (n, ic, mx, k, cd, mp, col, dmg, d, o) => Object.assign({ n, ic, mx, k, cd, mp, col, dmg, ap: .35, ty: 'm', rng: 30, r: 5, d, lv: 1 }, o);
SPELLS.push(
  m2s('Storm Orb', '🔮', 'orb', 'circle', 60, 110, 0x6ad8ff, [60, 8], 'A wide field with a pulsing orb. Electrocutes everything inside every second for 20s and slows it.', { r: 11, ap: .15 }),
  m2s('Scorch Mist', '🌫️', 'mist', 'line', 18, 80, 0xff7a3a, [24, 6], 'A mist that rolls forward and scatters. Scorches anything touching it, and keeps burning 5s after it leaves.', { rng: 26, w: 4, ap: .12 }),
  m2s('Time Step', '⏳', 'echo', 'dash', 14, 65, 0x7affd8, [80, 18], 'Her only dash: blink forward, cutting and stunning what lies on the path.', { dist: 14, spd: 65, w: 1 }),
  m2s('Astral Bloom', '🌸', 'bloom', 'circle', 18, 95, 0xff7ae0, [70, 16], 'A crystal flower opens and pulses three widening waves. The last one stuns.', { r: 10, rng: 28 }),
  m2s('Singularity', '🕳️', 'sing', 'circle', 22, 90, 0x9a5aff, [110, 24], 'A black hole drags enemies in, then collapses and stuns.', { r: 8 }),
  m2s('Astral Serpent', '🐍', 'serpent', 'line', 16, 85, 0x6aff8a, [70, 15], 'A living serpent that hunts enemies for 5s, biting and stunning.', { rng: 30, w: 2 }),
  m2s('Mirror Twin', '👥', 'twin', 'circle', 30, 100, 0xb89aff, [45, 11], 'Summon a twin for 6s that fires lightning at the nearest enemy.', { r: 3, rng: 22 }),
  m2s('Gravity Flip', '🪨', 'lift', 'circle', 20, 90, 0xc99aff, [110, 22], 'The ground lets go: enemies float helplessly, then slam down.', { r: 7 }),
  m2s('Moon Orbit', '🌙', 'moons', 'self', 24, 90, 0xa8c8ff, [50, 12], 'Three moons circle you for 8s, striking and slowing what they touch.', { r: 6 }),
  m2s('Halo Burst', '💥', 'halo', 'self', 14, 70, 0xffe9a0, [85, 18], 'A halo blasts outward, throwing enemies back and stunning.', { r: 9 }),
  m2s('Sun Sweep', '☀️', 'beam', 'line', 13, 80, 0xffb040, [95, 22], 'A beam of sunlight that sweeps across a wide arc.', { rng: 30, w: 4 }),
  m2s('Eclipse', '🌑', 'judge', 'circle', 75, 140, 0xffc860, [260, 60], 'ULTIMATE. A black sun falls on a huge area, crushing and stunning.', { r: 11, rng: 40, ap: .9, lv: 6 }));
CH.push(Object.assign({}, CH[0], { n: 'Maykr', role: 'Mage II', col: 0xb080ff }));
const FS = (() => { const o = {}; for (let i = FT; i < FT + 12; i++) o[SPELLS[i].n] = i; return { leap: o['Titan Leap'], well: o['Gravity Well'], hur: o['Hurricane'], cyl: o['Bulwark Cylinder'], shock: o['Static Shock'], orb: o['Orb Form'], roar: o["Challenger's Roar"], iron: o['Iron Will'], colo: o['Colossus'], hook: o['Chain Hook'], wave: o['Shockwave'], slam: o['Seismic Slam'] }; })();
// ---- SMART ROLE FILL: every team slot owns a fixed role + lane.
//   slot 0 = MID mage · slot 1 = TOP fighter · slot 4 = JUNGLE (bot Phoenix jungler, unless a player takes it) · slot 2 = BOT marksman · slot 3 = BOT support
// A real player takes the slot that matches the role they picked; bots play every other slot with its own role.
const SLOT_ROLE = ['mage', 'front', 'late', 'support', 'jungle'], SLOT_LANE = ['mid', 'top', 'bot', 'bot', 'top'];
const ROLE_CH = { mage: [0, 1, 4], front: [3, 2], late: [1, 0], support: [4], jungle: [5] };                       // base champions that suit each role (CH: 0 Pyra, 1 Glacia, 2 Volt, 3 Terra, 4 Lumi)
const LANE_TIP = { jungle: 'JUNGLE as the Ancient Feather: clear camps, take the Dragon and Drovalt, ambush lanes', mage: 'MID lane (mage vs mage)', front: 'TOP lane (fighter vs fighter)', late: 'BOT lane as the marksman (your bot support follows you)', support: 'BOT lane as the support (your bot marksman is your partner)' };
for (const c of CH) c.sk = SPELLS;
const JGI = (() => { const o = {}; for (const [i, x] of SPELLS.entries()) if (x.jg) o[x.jg] = i; return { fd: o.fd, spl: o.spl, song: o.song, flock: o.flock, shd: o.shd, shell: o.shell, rect: o.rect, laser: o.laser, call: o.call, clone: o.clone, magma: o.magma, swarm: o.swarm }; })();   // Phoenix spell indices by key
const WOUND_CAP = .4, WOUND_DUR = 3, PURIFY_DUR = 3;   // counter items: max 40% cut, lasts 3s (set WOUND_DUR = 2 for a shorter wound); Purify blocks new wounds for PURIFY_DUR
const FXK = ['arcward', 'hshield', 'aid', 'last', 'gw', 'sbk', 'burn', 'chill', 'vamp', 'lvamp', 'thorns', 'ward', 'surge', 'exec', 'combo', 'mref', 'trim', 'voidt', 'm2ap', 'wind', 'bast', 'cold', 'outms', 'slowres', 'sshield', 'melt', 'freeze', 'chain', 'razor', 'cull', 'blade', 'hpw', 'shpw', 'slink', 'dome', 'phoenix', 'warden', 'drain', 'as', 'crit', 'critd', 'apen', 'bloom', 'dead', 'ovsh', 'mps', 'barrier', 'fmp', 'fap'];
const ITEMS = [   // [name, icon, cost, stats, category, description]
  ['Vital Draught', '🧪', 50, {}, 'use', 'Drink: heal 120 over 6s.'],
  ['Spark Tome', '📘', 435, { ap: 20 }, 'magic', ''],
  ['Cinder Wand', '🪄', 850, { ap: 45 }, 'magic', ''],
  ['Mystic Spire', '🔮', 1250, { ap: 70 }, 'magic', ''],
  ["Scholar's Codex", '📖', 1300, { ap: 40, mp: 300, cdr: .1 }, 'magic', ''],
  ['Hollow Scepter', '🕳️', 2600, { ap: 80, mpen: .35 }, 'magic', 'Spells ignore 35% of magic resist.'],
  ['Crown of Echoes', '👑', 3000, { ap: 130, apPct: .25 }, 'magic', 'Total ability power +25%.'],
  ['Heartstone', '💎', 400, { hp: 150 }, 'health', ''],
  ['Titan Girdle', '🟥', 1000, { hp: 350 }, 'health', ''],
  ['Verdant Core', '💗', 2600, { hp: 800, hpr: 8 }, 'health', 'Strong health regeneration.'],
  ['Bark Vest', '🧥', 300, { ar: 15 }, 'defense', ''],
  ['Ironweave', '⛓️', 800, { ar: 40 }, 'defense', ''],
  ['Spirit Cloth', '🧣', 450, { mr: 25 }, 'defense', ''],
  ['Mist Cloak', '🌀', 900, { mr: 50 }, 'defense', ''],
  ['Briar Plate', '🦔', 2700, { ar: 80, hp: 350, thorns: .25 }, 'defense', 'THORNS: reflects 25% of basic-attack damage as magic damage.'],
  ['Wraith Shroud', '👻', 2900, { hp: 450, mr: 60, hpr: 5 }, 'defense', ''],
  ['Azure Gem', '💠', 350, { mp: 250 }, 'magic', ''],
  ['Wayfarer Boots', '👢', 300, { ms: .7 }, 'boots', ''],
  ['Gale Treads', '🥾', 1100, { ms: 1.1, ap: 12 }, 'boots', 'Slightly faster.'],
  ['Veil Talisman', '🧿', 2600, { ap: 40, hp: 250, mr: 50, ward: 1 }, 'defense', 'WARD: below 30% HP, gain a shield (45s cooldown).'],
  ['Chrono Sphere', '⏳', 2900, { ap: 80, ar: 45, cdr: .15 }, 'defense', ''],
  ['Emberheart', '🔥', 2200, { ap: 60, burn: 10 }, 'effect', 'IGNITE: spells set foes aflame, burning for 3s.'],
  ['Rimefang', '🧊', 2200, { ap: 55, hp: 200, chill: 1 }, 'effect', 'CHILL: every spell hit slows the foe 20%.'],
  ['Lifebloom Idol', '🌿', 2100, { ap: 60, vamp: .15 }, 'effect', 'BLOOM: heal for 15% of spell damage dealt.'],
  ["Stormcaller's Crown", '🌩️', 2300, { ap: 70, surge: 1, cdr: .1 }, 'effect', 'SURGE: casting a spell grants a burst of speed.'],
  ["Duelist's Mark", '🎯', 2200, { ap: 65, exec: .25 }, 'effect', 'EXECUTE: +25% spell damage to foes under 35% HP.'],
  ['Mindbreaker Lens', '🔭', 2200, { ap: 60, combo: .2 }, 'effect', 'COMBO: +20% spell damage vs. slowed, stunned or rooted foes.'],
  ['Siphon Bead', '🔋', 1100, { ap: 25, mp: 400, mref: .2 }, 'effect', 'Refunds 20% of mana spent on spells.'],
  ['Reaver Fang', '🦷', 900, { ad: 40, lvamp: .12 }, 'effect', 'Basic attacks heal for 12% of damage.'],
  // ---- v19: more items ----
  ['Arcane Ember', '✨', 600, { ap: 25, mp: 150 }, 'magic', 'Cheap one-slot AP and mana.'],
  ['Sage Hourglass', '⌛', 1650, { ap: 45, mp: 250, cdr: .08, trim: 1 }, 'magic', 'ECHOING SANDS: casting a spell shaves 1s off your other spell cooldowns.'],
  ['Void Prism', '🔷', 2900, { ap: 95, mp: 200, mpen: .15, voidt: .5 }, 'magic', 'VOID TOUCH: spell hits strip enemy shields and deal 50% of the shield as bonus damage.'],
  ['Archmage Diadem', '🔱', 3400, { ap: 110, mp: 500, m2ap: .04 }, 'magic', 'MANA FLOW: gain AP equal to 4% of your max mana.'],
  ['Stoneheart Charm', '🪨', 650, { hp: 200, hpr: 5 }, 'health', 'Health with strong regeneration.'],
  ['Titan Heart', '🫀', 3000, { hp: 900, hpr: 6, ar: 30, wind: .2 }, 'health', 'SECOND WIND: below 30% HP, instantly heal 20% of max HP (90s cooldown).'],
  ['Sunforged Aegis', '🛡️', 2600, { ar: 60, mr: 40, hp: 250, bast: .08 }, 'defense', 'BASTION: take 8% less damage from champions.'],
  ['Frostguard Mantle', '🏔️', 2300, { mr: 65, hp: 250, hpr: 3, cold: 1 }, 'defense', 'COLD TOUCH: champions that basic-attack you are slowed 20% for 1.5s.'],
  ['Phase Boots', '🪽', 1300, { ms: 1.0, outms: 1.6 }, 'boots', 'SPRINT: +1.6 move speed when you have not taken damage for 5s.'],
  ['Windrunner Greaves', '💨', 1600, { ms: 1.3, hp: 150, slowres: .35 }, 'boots', 'STEADY: slows on you are 35% weaker.'],
  ['Soulreaper Scythe', '⚰️', 2800, { ap: 75, hp: 200, sshield: .3 }, 'effect', 'SOUL SHIELD: spell hits on champions grant you a shield worth 30% of the damage dealt (max 250, lasts 3s).'],
  ['Inferno Brand', '☄️', 2500, { ap: 75, melt: .2 }, 'effect', 'MELT: spell hits shred 20% of the foe\'s magic resist for 4s, helping your whole team.'],
  ['Glacial Crown', '❄️', 2400, { ap: 55, hp: 200, cdr: .05, freeze: .6 }, 'effect', 'DEEP FREEZE: spells hitting an already slowed champion root it for 0.6s (8s per target).'],
  ['Tempest Core', '🌪️', 2500, { ap: 75, mp: 300, chain: .3 }, 'effect', 'CHAIN LIGHTNING: spell hits on champions arc to the nearest other foe within 14 for 40 + 30% AP magic damage (1.5s cooldown).'],
  ["Reaper's Edge", '🗡️', 2600, { ad: 60, hp: 200, razor: .05 }, 'effect', 'RAZOR: basic attacks deal bonus magic damage equal to 5% of the target\'s current HP (min 15, max 120 vs non-champions).'],
  ['Executioner Sigil', '💀', 2700, { ap: 85, cdr: .08, cull: .06 }, 'effect', 'CULL: spells deal bonus damage equal to 6% of a champion\'s max HP (once per 4s per target).'],
  ['Spellweaver Loom', '🕸️', 2600, { ap: 70, mp: 250, blade: 1 }, 'effect', 'SPELLBLADE: after casting a spell, your next basic attack within 4s deals bonus magic damage equal to 100% of your AP.'],
  // ---- SUPPORT items (category 'support') ----
  ["Mender's Locket", '💗', 900, { ap: 25, mp: 200, hpw: .10 }, 'support', 'HEAL POWER: +10% to all your heals and shields.'],
  ['Lifespring Chalice', '🏺', 1700, { ap: 55, mp: 300, hpr: 4, hpw: .15 }, 'support', 'HEAL POWER: +15% to all your heals and shields.'],
  ['Soulbinder Charm', '🔗', 1400, { ap: 40, hp: 150, slink: .5 }, 'support', 'SOUL LINK+: the Soul Link passive heals 50% more and marks last 1.5s longer.'],
  ['Bastion Sigil', '🔰', 1800, { ap: 50, hp: 250, ar: 25, shpw: .20 }, 'support', 'SHIELD POWER: +20% to all your shields (Aegis, Bulwark).'],
  ['Sanctum Stone', '🗿', 2000, { ap: 50, hp: 200, mp: 150, dome: 1 }, 'support', 'SANCTUM: Refuge Dome gets +1.5m radius and lasts 1.5s longer.'],
  ['Verdant Idol', '🌱', 1500, { ap: 45, hp: 100, mp: 200, drain: 1 }, 'support', 'ROOTED: Life Drainer heals 30% more and trees recover in half the time.'],
  ["Timeweaver's Sash", '⏳', 1600, { ap: 40, mp: 300, cdr: .15 }, 'support', 'Cooldown reduction for ability cycling (total CDR is capped at 40%).'],
  ['Phoenix Ember', '🪶', 2300, { ap: 60, mp: 250, cdr: .08, phoenix: 1 }, 'support', 'REBIRTH: Life Spring heals 15% more, is 2m wider and lasts 1.5s longer.'],
  // ---- MARKSMAN items (category 'marksman'): attack speed, crit, lifesteal, damage ----
  ['Windstring Bow', '🏹', 900, { as: .30 }, 'marksman', 'ATTACK SPEED: +30% attack speed.'],
  ['Hawkeye Lens', '🔭', 1100, { ad: 15, crit: .20 }, 'marksman', 'CRIT: +20% critical strike chance (crits deal 175% damage).'],
  ["Hunter's Quiver", '🎒', 1000, { ad: 40 }, 'marksman', 'DAMAGE: +40 attack damage.'],
  ['Bloodletter Fang', '🩸', 1300, { ad: 30, lvamp: .20, ovsh: 1 }, 'marksman', 'LIFESTEAL: basic attacks heal for 20% of damage dealt. Healing beyond full HP becomes a small shield (up to 10% max HP).'],
  ['Phantom Bowstring', '🎻', 1900, { as: .30, crit: .20, ms: .3 }, 'marksman', 'GHOST: +30% attack speed, +20% crit, and a little move speed.'],
  ["Executioner's Sight", '🎯', 2300, { ad: 55, crit: .15, critd: .25 }, 'marksman', 'EXECUTE: crits deal +25% extra damage (200% total).'],
  ['Sunder Tips', '🗡️', 1800, { ad: 35, apen: .25 }, 'marksman', 'PENETRATION: your basic attacks and spells ignore 25% of enemy armor.'],
  ['Crimson Fletching', '🧵', 2000, { ad: 35, as: .20, lvamp: .16, ovsh: 1 }, 'marksman', 'BLOODSTRING: balanced damage, attack speed and 16% lifesteal. Healing beyond full HP becomes a small shield (up to 10% max HP).'],
  ['Skyfall Longbow', '🌠', 2600, { ad: 65, as: .15, bloom: 1 }, 'marksman', 'LATE BLOOM+: +2 bonus attack damage per level (at level 15 that is +30 AD).'],
  ["Deadeye's Monocle", '🧐', 2800, { ad: 50, crit: .20, cdr: .10, dead: 1 }, 'marksman', 'DEADEYE: every critical strike reduces all your spell cooldowns by 0.5s.'],
  ["Warden's Lantern", '🏮', 2100, { ap: 55, hp: 200, cdr: .06, warden: 1 }, 'support', 'WARDEN: Binding Light roots 0.4s longer; Rescue Pull and Divine Intervention recharge 15% faster.'],
  // ---- STARTER items: cheap early buys (you start with 500g) that carry you to your first big item ----
  ['Training Sword', '🗡️', 350, { ad: 15, as: .08 }, 'marksman', 'STARTER: cheap damage and a little attack speed for the early lane.'],
  ["Hunter's Dagger", '🔪', 300, { as: .22 }, 'marksman', 'STARTER: fast, light and cheap. +22% attack speed.'],
  ["Scout's Lens", '🔍', 400, { ad: 6, crit: .12 }, 'marksman', 'STARTER: a first taste of critical strikes (+12% chance).'],
  ['Bloodied Shiv', '🩹', 400, { ad: 8, lvamp: .10 }, 'marksman', 'STARTER: 10% lifesteal to survive the early trades.'],
  ["Healer's Charm", '💚', 300, { hp: 70, hpw: .05 }, 'support', 'STARTER: a bit of health and +5% to your heals and shields.'],
  ['Sprig Wand', '🌿', 350, { ap: 15, mp: 100 }, 'support', 'STARTER: cheap ability power and mana for your first spells.'],
  ["Watcher's Buckler", '🛡️', 350, { ar: 15, hp: 90 }, 'support', 'STARTER: sturdy early armor so you can stand in front.'],
  ['Spirit Lantern', '🏮', 300, { mp: 200, cdr: .05, hpr: 1 }, 'support', 'STARTER: mana, 5% cooldown reduction and regeneration to keep casting.'],
  // ---- COUNTER items (category 'counter'): wound the enemy champion's healing / shields. Minor = cheap early item, Major = upgrade (pay the difference) ----
  ['Rotten Thorn', '🥀', 450, { ad: 10, ap: 15, gw: .20 }, 'counter', 'STARTER · MINOR WOUND: your hits reduce the healing, lifesteal and regeneration an enemy champion receives by 20% for 3s. Upgrades to Bloodthorn Spike (AD) or Withering Scepter (AP).'],
  ['Cracked Prism', '💔', 450, { ad: 10, ap: 15, sbk: .20 }, 'counter', 'STARTER · MINOR SHIELD BREAK: your hits reduce the shields an enemy champion receives by 20% for 3s. Upgrades to Shatterblade (AD) or Prismbreaker (AP).'],
  ['Bloodthorn Spike', '🦂', 2300, { ad: 50, hp: 150, gw: .40 }, 'counter', 'MAJOR WOUND: your hits reduce healing, lifesteal and regeneration received by 40% for 3s. Upgrade from Rotten Thorn: only pay the difference.'],
  ['Withering Scepter', '🪦', 2300, { ap: 75, mp: 250, gw: .40 }, 'counter', 'MAJOR WOUND: your hits reduce healing, lifesteal and regeneration received by 40% for 3s. Upgrade from Rotten Thorn: only pay the difference.'],
  ['Shatterblade', '🔨', 2300, { ad: 50, hp: 150, sbk: .40 }, 'counter', 'MAJOR SHIELD BREAK: your hits reduce shields received by 40% for 3s. Upgrade from Cracked Prism: only pay the difference.'],
  ['Prismbreaker', '💥', 2300, { ap: 75, mp: 250, sbk: .40 }, 'counter', 'MAJOR SHIELD BREAK: your hits reduce shields received by 40% for 3s. Upgrade from Cracked Prism: only pay the difference.'],
  // ---- FRONT (fighter) items: hybrid AD + AP, health and vamp ----
  ['Bruiser Gauntlet', '🥊', 350, { hp: 90, ad: 8, ap: 8 }, 'fighter', 'STARTER: a little health plus hybrid damage for early trades.'],
  ['Iron Hide Vest', '🦺', 350, { ar: 12, mr: 12, hp: 60 }, 'fighter', 'STARTER: cheap armor and magic resist to stand in the lane.'],
  ['Bonecleaver Mail', '🦴', 1600, { hp: 300, ar: 25, ad: 25, ap: 25 }, 'fighter', 'Health, armor and hybrid damage: the standard first big item.'],
  ['Vampiric Plate', '🧛', 2000, { hp: 350, ar: 30, vamp: .12, lvamp: .08 }, 'fighter', 'VAMP: spells heal for 12% of damage and basic attacks for 8%.'],
  ["Warlord's Hybrid Blade", '⚔️', 2400, { ad: 45, ap: 45, cdr: .10 }, 'fighter', 'Hybrid damage and 10% cooldown reduction for fighters that cast a lot.'],
  ['Earthshaker Gem', '💎', 2200, { ad: 35, ap: 35, hp: 250, mp: 200, cdr: .15 }, 'fighter', 'Hybrid damage, health, mana and 15% cooldown reduction.'],
  ['Colossus Heart', '❤️', 2800, { hp: 700, hpr: 3, ar: 25, mr: 25 }, 'fighter', 'A mountain of health with regeneration and resistances.'],
  // ---- NEW: heal-to-shield, lifeline and last-stand items ----
  ['Aegisbloom Censer', '🌸', 2200, { ap: 55, mp: 250, hp: 150, cdr: .05, hpw: .15, hshield: .25 }, 'support', 'BLOOM SHIELD: when you heal an ally (or yourself) they also gain a shield worth 25% of the heal for 4s (max 100). Counts the FULL heal, so Heal Cut does not stop it. +15% heal and shield power.'],
  ['Lifeline Reliquary', '🪬', 2300, { ap: 50, hp: 250, mp: 200, hpw: .10, aid: 1 }, 'support', 'LIFELINE: when you or an ally within 35m drops below 35% HP, that champion gains a +200 shield for 30s. 60s cooldown after use. +10% heal and shield power.'],
  ['Starfall Mantle', '🌠', 2400, { ap: 70, hp: 200, mr: 25, mp: 200, arcward: 1 }, 'magic', 'ARCANE WARD: when you drop below 35% HP you automatically gain +40 magic resist and a shield of 150 + 60% AP for 30s. 90s cooldown.'],
  ['Lastlight Longbow', '🛡️', 2500, { ad: 55, as: .15, last: 1 }, 'marksman', 'LAST STAND: when you drop below 35% HP you automatically gain +40 magic resist and a 150 (+100% AD) shield for 30s. 90s cooldown.'],
];
// ---- POTIONS (category 'potion'): they live in their own potion-only slot, cost 3500g and last 7 minutes ----
// stat keys: hp / ap / ad / ar / mr / hpr are normal stats; hpw = heal + shield power; mps = mana per second;
// barrier = a shield that stays up and refills after BARRIER_DELAY s without damage; fmp / fap = FLAT magic / armor penetration.
const POT_DUR = 420, POT_COST = 4000, POT_MIN_LVL = 11, MAXI = 7, BARRIER_DELAY = 6;   // potions are LATE GAME: level 11+ (level cap is 15)   // MAXI = normal item slots (6 + 1 new). The 8th slot is the potion slot.
ITEMS.push(
  ['Potion 1: Sorcery', '🧪', POT_COST, { hp: 500, ap: 220, vamp: .25, barrier: 150 }, 'potion', 'LATE-GAME POTION (level 11+, 7 min): Spell power monster: +220 AP, heal 25% of spell damage, 150 barrier.'],
  ['Potion 2: Might', '⚗️', POT_COST, { hp: 900, ad: 70, lvamp: .10, vamp: .10, barrier: 200, hpr: 20 }, 'potion', 'LATE-GAME POTION (level 11+, 7 min): Brawler: +900 HP, +70 AD, 10% lifesteal, 10% spell vamp, 200 barrier, +20 HP/s.'],
  ['Potion 3: Mending', '🍶', POT_COST, { hp: 800, ap: 90, hpw: 1.5, barrier: 350, hpr: 10 }, 'potion', 'LATE-GAME POTION (level 11+, 7 min): Teamfight healer: +150% heal and shield power, +90 AP, 350 barrier, +10 HP/s.'],
  ['Potion 4: Ironhide', '🧴', POT_COST, { hp: 500, mr: 100, ar: 100, ad: 25, ap: 25, hpr: 10 }, 'potion', 'LATE-GAME POTION (level 11+, 7 min): Frontline: +100 armor, +100 magic resist, +25 AD and AP, +10 HP/s.'],
  ['Potion 5: Duelist', '🍷', POT_COST, { hp: 700, ap: 110, ad: 60, lvamp: .06, vamp: .12, barrier: 150 }, 'potion', 'LATE-GAME POTION (level 11+, 7 min): Hybrid carry: +110 AP, +60 AD, 6% lifesteal, 12% spell vamp, 150 barrier.'],
  ['Potion 6: Vitality', '🍵', POT_COST, { hp: 800, hpr: 45, barrier: 400, ad: 40, ap: 40 }, 'potion', 'LATE-GAME POTION (level 11+, 7 min): Unkillable bruiser: +45 HP/s, 400 barrier, +40 AD and AP.'],
  ['Potion 7: Wellspring', '🧃', POT_COST, { hp: 800, mps: 30, barrier: 400, ap: 100, cdr: .10, hpr: 10 }, 'potion', 'LATE-GAME POTION (level 11+, 7 min): Endless caster: +30 mana/s, +100 AP, 10% cooldown reduction, 400 barrier, +10 HP/s.'],
  ['Potion 8: Piercing', '🏺', POT_COST, { hp: 800, fmp: 90, fap: 50, lvamp: .05, vamp: .10, barrier: 150 }, 'potion', 'LATE-GAME POTION (level 11+, 7 min): Shredder: 90 flat magic pen, 50 flat armor pen, 5% lifesteal, 10% spell vamp, 150 barrier.']
);
const UPG = {};   // major item index -> the minor item it upgrades from (you only pay the price difference)
{ const ix = n => ITEMS.findIndex(d => d[0] === n); for (const [mj, mn] of [['Bloodthorn Spike', 'Rotten Thorn'], ['Withering Scepter', 'Rotten Thorn'], ['Shatterblade', 'Cracked Prism'], ['Prismbreaker', 'Cracked Prism']]) UPG[ix(mj)] = ix(mn); }
// major = a costly magic or effect item. Each one adds +10 max HP (see calc) and says so in the shop.
function MAJOR_ITEM(d) { return !!d && (d[4] === 'magic' || d[4] === 'effect') && d[2] >= 1000; }
for (const d of ITEMS) if (MAJOR_ITEM(d)) d[5] = (d[5] ? d[5] + ' ' : '') + '+10 max HP.';
const BOT_BUILD = [17, 2, 21, 4, 6, 19];
const itemId = n => { const i = ITEMS.findIndex(x => x[0] === n); if (i < 0) throw new Error('bot build: unknown item ' + n); return i; };   // builds are written by NAME so item ids can never drift
const BOT_BUILDS = {
  mage: [17, 2, 21, 4, 6, 19],
  front: ['Bruiser Gauntlet', 'Wayfarer Boots', 'Bonecleaver Mail', 'Vampiric Plate', 'Colossus Heart', 'Earthshaker Gem'].map(itemId),
  late: ['Training Sword', 'Windstring Bow', 'Bloodletter Fang', 'Crimson Fletching', 'Phantom Bowstring', 'Skyfall Longbow'].map(itemId),
  support: ['Spirit Lantern', 'Wayfarer Boots', 'Sprig Wand', 'Lifespring Chalice', 'Bastion Sigil', 'Aegisbloom Censer'].map(itemId),
  jungle: ['Bruiser Gauntlet', 'Wayfarer Boots', 'Cinder Wand', 'Vampiric Plate', 'Colossus Heart', 'Earthshaker Gem'].map(itemId),   // bot Phoenix jungler: hybrid bruiser build
};


// ============================================================ map
const LANE_W = 16;
const LANES = {
  mid: [[-108, 108], [-72, 72], [-36, 36], [0, 0], [36, -36], [72, -72], [108, -108]],
  top: [[-125, 96], [-125, 50], [-125, -20], [-125, -80], [-112, -112], [-80, -125], [-20, -125], [50, -125], [96, -125]],
  bot: [[-96, 125], [-50, 125], [20, 125], [80, 125], [112, 112], [125, 80], [125, 20], [125, -50], [125, -96]],
};
const LNAMES = ['top', 'mid', 'bot'];
const NEX = [[-120, 120], [120, -120]], FOUNT = [[-134, 134], [134, -134]], FR = 14;
const neg = p => [-p[0], -p[1]], ref2 = p => [-p[1], -p[0]];
const BLD_BLUE = [   // [kind, lane, tier, x, z]  tier 0 = outer … 2 = inhibitor turret, 3 = inhibitor
  ['t', 'mid', 0, -30, 30], ['t', 'mid', 1, -58, 58], ['t', 'mid', 2, -84, 84], ['i', 'mid', 3, -100, 100],
  ['t', 'top', 0, -125, -52], ['t', 'top', 1, -125, 10], ['t', 'top', 2, -125, 62], ['i', 'top', 3, -125, 92],
  ['t', 'bot', 0, 52, 125], ['t', 'bot', 1, -10, 125], ['t', 'bot', 2, -62, 125], ['i', 'bot', 3, -92, 125],
  ['t', 'nex', 0, -99, 117], ['t', 'nex', 1, -117, 99],
];
const CAMP_BASE = [['blue', -78, 18], ['gromp', -102, -8], ['wolves', -66, -22]];
const CAMP_MIR = { blue: 'red', gromp: 'krugs', wolves: 'raptors' };
const MON = {   // name: [hp, dmg, range, rate, radius, speed, gold, xp, buff]
  sentinel: [2000, 55, 3.5, 1.4, 1.6, 4.5, 70, 150, 'blue'], sentry: [600, 25, 3, 1.3, .9, 4.5, 15, 40],
  bramble: [2000, 60, 3.5, 1.4, 1.6, 4.5, 70, 150, 'red'], cinder: [600, 25, 3, 1.3, .9, 4.5, 15, 40],
  gromp: [1700, 60, 3.5, 1.5, 1.6, 4, 80, 110], wolfB: [1300, 45, 3, 1.2, 1.3, 5, 55, 80], wolf: [600, 20, 2.5, 1.1, .9, 5, 25, 40],
  raptorB: [1100, 40, 3, 1.1, 1.2, 5.5, 40, 70], raptor: [450, 16, 2.5, 1, .8, 5.5, 20, 30],
  krugB: [1800, 55, 3.5, 1.5, 1.7, 3.8, 60, 80], krug: [700, 22, 3, 1.3, 1.1, 3.8, 30, 45],
  wispB: [1400, 38, 6, 1.1, 1.1, 5.5, 60, 90, 'swift'], wisp: [450, 16, 5, 1, .7, 5.5, 20, 35],      // Wisp Grove: ranged sprites, buff = SWIFT
  golemB: [2100, 58, 3.5, 1.5, 1.7, 3.8, 75, 120, 'vigor'], golem: [800, 24, 3, 1.3, 1.1, 3.8, 28, 45], // Stone Golems, buff = VIGOR
  dragon: [5000, 85, 8, 1.8, 3, 4, 100, 300, 'dragon'], drovalt: [9500, 125, 9, 2, 4, 4, 300, 600, 'drovalt'],
};
const CAMP_COMP = {
  blue: [['sentinel', 0, 0], ['sentry', 3, 2], ['sentry', -3, 2]], red: [['bramble', 0, 0], ['cinder', 3, 2], ['cinder', -3, 2]],
  gromp: [['gromp', 0, 0]], wolves: [['wolfB', 0, 0], ['wolf', 3, 2], ['wolf', -3, 2]],
  raptors: [['raptorB', 0, 0], ['raptor', 3, 2], ['raptor', -3, 2], ['raptor', 0, 4]], krugs: [['krugB', 0, 0], ['krug', 3, 2]],
  dragon: [['dragon', 0, 0]], drovalt: [['drovalt', 0, 0]],
  sprites: [['wispB', 0, 0], ['wisp', 3, 2], ['wisp', -3, 2], ['wisp', 0, 4]], golems: [['golemB', 0, 0], ['golem', 3, 2], ['golem', -3, 2]],
};
const MINI_BUFF_S = 30, MINI_RESP_S = 90;   // SWIFT / VIGOR last 30s; the new camps come back 90s after they are cleared
const CAMP_RESP = { blue: 300, red: 300, gromp: 100, wolves: 100, raptors: 100, krugs: 100, dragon: 240, drovalt: 300, sprites: MINI_RESP_S, golems: MINI_RESP_S };
const CAMP_FIRST = { blue: 20, red: 20, gromp: 20, wolves: 20, raptors: 20, krugs: 20, dragon: 150, drovalt: 360, sprites: 45, golems: 45 };
// Drovalt Dragon: after it is slain it hovers over the killer's base and flaps its wings 3 times. Each flap sends a curved magic wave across the whole map.
//   flap 1 (+10s) : enemies (heroes + minions) lose 18% of CURRENT hp + 120
//   flap 2 (+30s) : allies (heroes + minions) heal 45% of MISSING hp + 200, allied heroes restore 30% of MISSING mana
//   flap 3 (+60s) : enemies lose 40% of CURRENT hp + 250, anyone at/below 35% of MAX hp is executed; allies caught by the wave gain +100 damage for buffDur seconds
// v19 tuning: stronger waves. dmgPct/dmgFlat = flap 1 and 3 damage; healPct/healFlat/manaPct = flap 2; exec = flap 3 execute threshold
const DV = { t: [10, 30, 60], windup: .8, speed: 62, reach: 430, buffDur: 60, buffDmg: 100, stay: 12,
  dmgPct: [0, .18, 0, .40], dmgFlat: [0, 120, 0, 250], healPct: .45, healFlat: 200, manaPct: .30, exec: .35 };
// Units standing inside a tree/stone grove can only be seen by the enemy for a few seconds after a hero spell/attack connects (either way).
// true = enemies that stand inside the SAME bush / tree / grove see each other (you are revealed if an enemy is in your cover).
const GROVE_SHARED_SIGHT = true, REVEAL_SECS = 3;
const BUSH_HALF = [];   // Dota map: no bushes

// ---- static map build (shared by every room) ----
const GN = 150, CS = 2, GO = 150, grid = new Uint8Array(GN * GN);
const cellOf = v => Math.floor((v + GO) / CS);
const blockedCell = (i, j) => i < 0 || j < 0 || i >= GN || j >= GN || grid[j * GN + i] > 0;
// Cliff wall (cells = 2): ONLY the drawn cliff face is solid, not the whole gorge. The wall runs from the foot of the cliff (rdn .8 -> riverGap = -.2*hw, where the
// client's river bed starts to climb) up to just past the drawn rim. The river bed inside it is open ground, so once you are down on a ramp / stair / bay you can wade
// along the river from lane to lane; the wall only opens at ramps, lane crossings and the objective bays. Cells of the wall are re-tested at the exact point.
const CLIFF_OUT = .6, CLIFF_PAD = 1.5;   // rim margin; extra cell-size padding used only when marking the coarse grid
let inCliff = (x, z) => { const g = riverGap(x, z); return g < CLIFF_OUT && g > -.2 * RG_HW; };
const blockedAt = (x, z) => { const i = cellOf(x), j = cellOf(z); if (!blockedCell(i, j)) return false; if (grid[j * GN + i] === 2 && !((inCliff(x, z) && !inRamp(x, z) && !inBay(x, z)) || inNestWall(x, z))) return false; return true; };
function distSeg(px, pz, ax, az, bx, bz) { const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz; let t = l2 ? ((px - ax) * vx + (pz - az) * vz) / l2 : 0; t = clamp(t, 0, 1); return hyp(px - ax - vx * t, pz - az - vz * t); }
function distPoly(px, pz, poly) { let d = 1e9; for (let i = 0; i < poly.length - 1; i++) d = Math.min(d, distSeg(px, pz, poly[i][0], poly[i][1], poly[i + 1][0], poly[i + 1][1])); return d; }
// river model (mirrors the client's centerline) – used to keep lane-side rocks out of the water and to place bank hideouts
const SQ2 = Math.SQRT2, RCP = [[-222, 0], [-190, -6], [-158.4, 0], [-128, -9], [-96, -4], [-63.6, 15], [-32, 8], [0, 0], [32, -8], [63.6, -15], [96, 4], [128, 9], [158.4, 0], [190, 6], [222, 0]];
function dRiv(t) { const P = RCP, n = P.length; if (t <= P[0][0] || t >= P[n - 1][0]) return 0; let i = 0; while (t > P[i + 1][0]) i++;
  const t0 = P[i][0], d0 = P[i][1], t1 = P[i + 1][0], d1 = P[i + 1][1], m0 = i > 0 ? (d1 - P[i - 1][1]) / (t1 - P[i - 1][0]) : (d1 - d0) / (t1 - t0), m1 = i + 2 < n ? (P[i + 2][1] - d0) / (P[i + 2][0] - t0) : (d1 - d0) / (t1 - t0);
  const h = t1 - t0, s = (t - t0) / h, s2 = s * s, s3 = s2 * s; return (2 * s3 - 3 * s2 + 1) * d0 + (s3 - 2 * s2 + s) * h * m0 + (-2 * s3 + 3 * s2) * d1 + (s3 - s2) * h * m1; }
const RIVER_WIDEN = 3.5;   // extra half-width of the river; MUST match the client
function hwRiv(t) { const a = Math.abs(t) - 63.6; return RIVER_WIDEN + (10.2 + 2.4 * Math.sin(t * .03 + .5) + 1.3 * Math.sin(t * .073 + 1.3)) * (1 - .38 * Math.exp(-a * a / 420)) * (1.55 - .55 * Math.exp(-a * a / 600)); }
const RCL = []; for (let t = -222; t <= 222; t += 2) { const d = dRiv(t); RCL.push([(t + d) / SQ2, (t - d) / SQ2, hwRiv(t)]); }
// true (euclidean) distance to the meandering centreline minus half-width: identical to what the client draws (rd - hw), so the cliff you see is the wall you hit. <0 = in the water
let RG_HW = 10;   // half-width at the centreline point riverGap() last measured against
const riverGap = (x, z) => { const t0 = (x + z) / SQ2, i0 = Math.max(0, Math.floor((t0 + 222) / 2) - 24), i1 = Math.min(RCL.length - 2, i0 + 50); let best = 1e9, bw = 10;
  for (let i = i0; i <= i1; i++) { const a = RCL[i], b = RCL[i + 1], vx = b[0] - a[0], vz = b[1] - a[1], l2 = vx * vx + vz * vz; let u = ((x - a[0]) * vx + (z - a[1]) * vz) / l2; u = u < 0 ? 0 : u > 1 ? 1 : u; const dx = x - a[0] - vx * u, dz = z - a[1] - vz * u, d = dx * dx + dz * dz; if (d < best) { best = d; bw = a[2] + (b[2] - a[2]) * u; } }
  RG_HW = bw; return Math.sqrt(best) - bw; };
const ROCKS = [];
// DOTA-STYLE MAP: no cliff-rock walls lining the lanes, no bushes, no stone groves, no reed / lily cover. The jungle is open ground with ISLES OF TREES (hiding groves) and the lanes between them.
const LANE_ROCKS = false, PLAIN_COVER = false;
(function buildMap() {
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) { const x = i * CS - GO + 1, z = j * CS - GO + 1; if (Math.abs(x) > 146 || Math.abs(z) > 146) grid[j * GN + i] = 1; }
  for (const [ln, poly] of (LANE_ROCKS ? Object.entries(LANES) : [])) {
    const half = LANE_W / 2 + 2.4;
    for (let i = 0, k = 0; i < poly.length - 1; i++) {
      const [ax, az] = poly[i], [bx, bz] = poly[i + 1], L = hyp(bx - ax, bz - az), n = Math.max(1, Math.round(L / 6)), dx = (bx - ax) / L, dz = (bz - az) / L;
      for (let s = 0; s < n; s++, k++) {
        const px = ax + (bx - ax) * s / n, pz = az + (bz - az) * s / n;
        for (const side of [-1, 1]) {
          if ((k + (side > 0 ? 3 : 0)) % 8 >= 6) continue;                          // gaps = jungle entrances
          const x = px - dz * half * side, z = pz + dx * half * side;
          if (hyp(x - NEX[0][0], z - NEX[0][1]) < 38 || hyp(x - NEX[1][0], z - NEX[1][1]) < 38) continue;
          let bad = false; for (const [o, p2] of Object.entries(LANES)) if (o !== ln && distPoly(x, z, p2) < LANE_W / 2 + 3.5) bad = true;
          if (bad || Math.abs(x) > 143 || Math.abs(z) > 143 || riverGap(x, z) < 4.5) continue;

                  ROCKS.push([r1(x), r1(z), r1(3.1 + ((k * 7 + side * 3) % 5) * .16)]);
        }
      }
    }
  }
  for (const [x, z, r] of ROCKS) for (let j = cellOf(z - r - 1); j <= cellOf(z + r + 1); j++) for (let i = cellOf(x - r - 1); i <= cellOf(x + r + 1); i++)
    if (i >= 0 && j >= 0 && i < GN && j < GN && hyp(i * CS - GO + 1 - x, j * CS - GO + 1 - z) < r + .6) grid[j * GN + i] = 1;
})();
const BUSHES = (() => { const a = [], seen = new Set(); for (const [x, z, r] of BUSH_HALF) for (const f of [p => p, neg, ref2, p => neg(ref2(p))]) { const q = f([x, z]), k = Math.round(q[0]) + ',' + Math.round(q[1]); if (!seen.has(k)) { seen.add(k); a.push([q[0], q[1], r]); } } return a; })();
const CAMPS = (() => { const a = []; for (const [k, x, z] of CAMP_BASE) for (const [kk, p] of [[k, [x, z]], [CAMP_MIR[k], ref2([x, z])]]) { a.push([kk, p[0], p[1]]); a.push([kk, -p[0], -p[1]]); } a.push(['dragon', 49.3, 40.7], ['drovalt', -49.3, -40.7]); return a; })();
// ---- hiding groves: dense trees / stone clusters in the jungle (type 1 = trees, 2 = stones). Units inside are hidden unless the enemy has an ally nearby/inside. ----
(function buildGroves() {
  let a = 424242; const rn = () => (a = (a * 16807) % 2147483647) / 2147483647, mk = [p => p, neg, ref2, p => neg(ref2(p))], list = [];
  for (let tries = 0, n = 0; tries < 20000 && n < 8; tries++) {   // 8 isles x 4 symmetries = 32 tree isles
    const x = (rn() * 2 - 1) * 135, z = (rn() * 2 - 1) * 135, r = 6.5 + rn() * 3.5, type = 1;
    if (Math.abs(x - z) < 26 || Math.abs(x + z) < 18 || blockedAt(x, z)) continue;
    const imgs = mk.map(f => f([x, z])); let bad = false;
    for (const [px, pz] of imgs) {
      if (hyp(px - NEX[0][0], pz - NEX[0][1]) < 48 || hyp(px - NEX[1][0], pz - NEX[1][1]) < 48) bad = true;
      for (const poly of Object.values(LANES)) if (distPoly(px, pz, poly) < LANE_W / 2 + r + 10) bad = true;   // v20: wider lane sides (the client draws a tree-lined verge about 15 wide beside each road)
      for (const c of CAMPS) if (hyp(px - c[1], pz - c[2]) < r + 10) bad = true;
      for (const b of BUSHES) if (hyp(px - b[0], pz - b[1]) < b[2] + r + 4) bad = true;
    }
    if (bad) continue; n++;
    for (const [px, pz] of imgs) BUSHES.push([Math.round(px), Math.round(pz), Math.round(r * 10) / 10, type]);
  }
})();
// ---- river-bank stone hideouts: mirrored on both sides of the river and both halves of the map ----
(function riverStones() {
  if (!PLAIN_COVER) return;   // no stone / reed hideouts on the banks
  const mk = [p => p, neg], spots = [[50, -1, 6.2], [78, -1, 6.4], [113, 1, 6], [113, -1, 6], [19, 1, 5.5], [19, -1, 5.5], [139, 1, 3.6], [139, -1, 3.6], [165, 1, 3.4], [165, -1, 3.4], [23.5, 1, 2.4, 0], [23.5, -1, 2.4, 0], [136, 1, 2.2, 0], [136, -1, 2.2, 0]];   // [t, side, radius, type] type 2 = stone grove, 0 = reeds / bush
  for (const [t, side, r, ty = 2] of spots) {
    const d = dRiv(t), off = hwRiv(t) + r + 3.2, cx = (t + d) / SQ2 + side * off / SQ2, cz = (t - d) / SQ2 - side * off / SQ2, imgs = mk.map(f => f([cx, cz])); let bad = false;
    for (const [px, pz] of imgs) {
      if (hyp(px - NEX[0][0], pz - NEX[0][1]) < 40 || hyp(px - NEX[1][0], pz - NEX[1][1]) < 40 || Math.abs(px) > 138 || Math.abs(pz) > 138) bad = true;
      for (const poly of Object.values(LANES)) if (distPoly(px, pz, poly) < LANE_W / 2 + r + 2) bad = true;
      for (const c of CAMPS) if (hyp(px - c[1], pz - c[2]) < r + 8) bad = true;
    }
    if (bad) { console.log('river stones skipped', t, side); continue; }
    for (const [px, pz] of imgs) BUSHES.push([Math.round(px), Math.round(pz), r, ty]);
  }
})();
// ---- river gorge: you can only get down to the river over ramps (lane crossings, objective bays, a few wide jungle slopes), but once down there the river bed is walkable end to end; Wind Blink can leap the cliff ----
// Ramps are now few and deliberate (Dota style). [t along the river, half-width, side]: side -1 = blue bank, +1 = red bank, 0 = both banks (a real crossing).
//   t = 0 and t = +-158 are the three lane crossings. The four jungle ramps are one-sided and point-mirrored (t,side) <-> (-t,-side):
//   each team gets one ramp on ITS OWN bank next to the objective on its side (Drovalt t=-63.6 is on the blue bank, the Dragon t=+63.6 on the red bank)
//   and one flank ramp on the far half of its bank. Everything else along the river is a sheer cliff: to get into the river you must come down one of these.
const RAMP_T = [[0, 11, 0], [-35, 7.5, -1], [35, 7.5, 1], [-100, 7.5, 1], [100, 7.5, -1], [-158, 13, 0], [158, 13, 0]];
const inRamp = (x, z) => { const t = (x + z) / SQ2; for (const [c, w, sd] of RAMP_T) if (Math.abs(t - c) < w - .8 && (!sd || ((x - z) / SQ2 - dRiv(t)) * sd > 0)) return true; for (const poly of Object.values(LANES)) if (distPoly(x, z, poly) < LANE_W / 2 + 1.5) return true; return false; };   // kept a little INSIDE the drawn slope so you never walk onto a visible drop
const BAYS = () => CAMPS.filter(c => c[0] === 'dragon' || c[0] === 'drovalt');
// ---- Dragon / Drovalt nests. The nest floor is at RIVER level (the client flattens it to the ford height) and is joined to the river by a wide mouth; only the elevated stone
//   arc behind it is solid. MUST match NEST_R / NEST_A / NEST_L in the client:
//   NEST_R = floor radius (diameter 26), NEST_A = half-angle of the mouth (radians, measured from the direction of the river), NEST_L = how far the mouth reaches (stops before the far bank).
const NEST_R = 13, NEST_A = .75, NEST_L = 21;
const NESTS = BAYS();
function nestPolar(c, x, z) { const dx = x - c[1], dz = z - c[2], p = (c[1] - c[2]) / SQ2, t = (c[1] + c[2]) / SQ2, s = Math.sign(dRiv(t) - p) || 1; let a = Math.atan2(dz, dx) - Math.atan2(-s, s); a = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))); return [Math.hypot(dx, dz), a]; }
// the nest floor plus its mouth: the river cliff is open here (the whole floor is level with the river bed)
function inBay(x, z) { for (const c of NESTS) { const [d, a] = nestPolar(c, x, z); if (d <= NEST_R || (d <= NEST_L && a <= NEST_A)) return true; } return false; }
// the elevated arc: a solid band that covers every arc stone (the stones sit at d = 14.2..15.6 with radius up to 2.6), a wall behind the floor and a short flank along each side of the mouth (only where the bank is high ground, never out in the river)
function inNestWall(x, z) { for (const c of NESTS) { const [d, a] = nestPolar(c, x, z); if (d < NEST_R - .8 || d > NEST_L || a <= NEST_A) continue; if ((d <= NEST_R + 5.4 || a <= NEST_A + .25) && riverGap(x, z) > 0) return true; } return false; }
// ---- cover INSIDE the river around both objectives (type 2 = stone cluster, type 4 = lily / reed patch). The river bed is walkable now, so these are real ambush spots.
//   [t relative to the objective, offset across the river, radius, type]; built for the Dragon (t = +63.6) and point-mirrored for Drovalt.
(function riverCover() {
  if (!PLAIN_COVER) return;   // no lily / stone cover in the river
  const OBJ_T = 63.6, spots = [[-17, -2.2, 3.2, 2], [-8, 3.0, 3.6, 4], [0, 4.4, 2.8, 4], [7, -3.0, 3.6, 4], [16, 2.2, 3.2, 2], [-1, -4.2, 2.6, 2]];
  for (const [dt, off, r, ty] of spots) {
    const t = OBJ_T + dt, d = dRiv(t), cx = (t + d) / SQ2 + off / SQ2, cz = (t - d) / SQ2 - off / SQ2;
    for (const [px, pz] of [[cx, cz], neg([cx, cz])]) BUSHES.push([Math.round(px * 10) / 10, Math.round(pz * 10) / 10, r, ty]);
  }
})();
(function buildChasm() {
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) { const k = j * GN + i; if (grid[k]) continue; const x = i * CS - GO + 1, z = j * CS - GO + 1; { const g = riverGap(x, z); if (g < CLIFF_OUT + CLIFF_PAD && g > -.2 * RG_HW - CLIFF_PAD && !inRamp(x, z) && !inBay(x, z)) grid[k] = 2; if (Math.abs(x + z) / SQ2 > 183 && g < 2) grid[k] = 1; }
    if (!grid[k] && (inNestWall(x, z) || inNestWall(x + 1, z) || inNestWall(x - 1, z) || inNestWall(x, z + 1) || inNestWall(x, z - 1))) grid[k] = 2; }
  for (let i = BUSHES.length - 1; i >= 0; i--) if (blockedAt(BUSHES[i][0], BUSHES[i][1])) BUSHES.splice(i, 1);
})();
// walking helpers
function lineClear(ax, az, bx, bz) { const L = hyp(bx - ax, bz - az), n = Math.ceil(L / 1); for (let i = 1; i <= n; i++) { const t = i / n; if (blockedAt(ax + (bx - ax) * t, az + (bz - az) * t)) return false; } return true; }
function nearestFree(i, j) { for (let r = 0; r < 12; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) if (Math.max(Math.abs(di), Math.abs(dj)) === r && !blockedCell(i + di, j + dj)) return [i + di, j + dj]; return null; }
// stricter than lineClear (which is for sight): fine steps plus a body width on both sides, so routes do not shave corners and ramp edges
function walkClear(ax, az, bx, bz) {
  const L = hyp(bx - ax, bz - az); if (L < .01) return true; const n = Math.ceil(L / .6), px = -(bz - az) / L * .35, pz = (bx - ax) / L * .35;
  for (let i = 1; i <= n; i++) { const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n; if (blockedAt(x, z) || blockedAt(x + px, z + pz) || blockedAt(x - px, z - pz)) return false; }
  return true;
}
const cellMid = k => k * CS - GO + 1;
// free cell to start from when standing on a wall lip / ramp edge: prefer one that can be walked to directly
function escapeCell(x, z) {
  const i = cellOf(x), j = cellOf(z); let best = null, bs = 1e9;
  for (let dj = -4; dj <= 4; dj++) for (let di = -4; di <= 4; di++) {
    if (blockedCell(i + di, j + dj)) continue; const cx = cellMid(i + di), cz = cellMid(j + dj), sc = hyp(cx - x, cz - z) + (walkClear(x, z, cx, cz) ? 0 : 50);
    if (sc < bs) { bs = sc; best = [i + di, j + dj]; }
  }
  return best || nearestFree(i, j);
}
function safeLine(ax, az, bx, bz, cost) { const n = Math.ceil(hyp(bx - ax, bz - az) / 3); for (let i = 1; i <= n; i++) if (cost(ax + (bx - ax) * i / n, az + (bz - az) * i / n) > 0) return false; return true; }
function findPath(sx, sz, gx, gz, cost) {
  if (walkClear(sx, sz, gx, gz) && (!cost || safeLine(sx, sz, gx, gz, cost))) return [[gx, gz]];
  let si = cellOf(sx), sj = cellOf(sz), moved = false; if (blockedCell(si, sj)) { const f = escapeCell(sx, sz); if (f) { [si, sj] = f; moved = true; } }
  let gi = cellOf(gx), gj = cellOf(gz);
  if (blockedCell(gi, gj)) { const f = nearestFree(gi, gj); if (!f) return []; [gi, gj] = f; }
  const open = [], g = new Map(), from = new Map(), key = (i, j) => j * GN + i, h = (i, j) => { const dx = Math.abs(i - gi), dj = Math.abs(j - gj); return Math.max(dx, dj) + .414 * Math.min(dx, dj); };
  const push = (f, k) => { open.push([f, k]); let c = open.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (open[p][0] <= open[c][0]) break; [open[p], open[c]] = [open[c], open[p]]; c = p; } };
  const pop = () => { const top = open[0], last = open.pop(); if (open.length) { open[0] = last; let c = 0; for (;;) { let l = c * 2 + 1, r = l + 1, m = c; if (l < open.length && open[l][0] < open[m][0]) m = l; if (r < open.length && open[r][0] < open[m][0]) m = r; if (m === c) break; [open[m], open[c]] = [open[c], open[m]]; c = m; } } return top; };
  const sk = key(si, sj); g.set(sk, 0); push(h(si, sj), sk); let found = false, it = 0, near = sk, nh = h(si, sj);
  while (open.length && it++ < 30000) {
    const [, k] = pop(), ci = k % GN, cj = (k / GN) | 0; if (ci === gi && cj === gj) { found = true; break; }
    { const d = h(ci, cj); if (d < nh) { nh = d; near = k; } }
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue; const ni = ci + di, nj = cj + dj; if (blockedCell(ni, nj)) continue;
      if (di && dj && (blockedCell(ci + di, cj) || blockedCell(ci, cj + dj))) continue;
      const nk = key(ni, nj), ng = g.get(k) + (di && dj ? 1.414 : 1) + (cost ? cost(cellMid(ni), cellMid(nj)) : 0); if (g.has(nk) && g.get(nk) <= ng) continue;
      g.set(nk, ng); from.set(nk, k); push(ng + h(ni, nj), nk);
    }
  }
  const pts = []; let k = found ? key(gi, gj) : near;   // unreachable goal: get as close as possible
  while (k !== sk) { pts.push([(k % GN) * CS - GO + 1, ((k / GN) | 0) * CS - GO + 1]); k = from.get(k); } pts.reverse();
  if (moved) pts.unshift([cellMid(si), cellMid(sj)]);
  const out = []; let cx = sx, cz = sz, i = 0;        // string pulling
  while (i < pts.length) { let j = Math.min(pts.length - 1, i + 24); while (j > i && (!walkClear(cx, cz, pts[j][0], pts[j][1]) || cost && !safeLine(cx, cz, pts[j][0], pts[j][1], cost))) j--; out.push(pts[j]); cx = pts[j][0]; cz = pts[j][1]; i = j + 1; }
  if (found && !blockedAt(gx, gz) && out.length) out[out.length - 1] = [gx, gz];
  return out;
}
function stepMove(u, dx, dz, d) {
  const nx = u.x + dx * d, nz = u.z + dz * d;
  if (u.gh) { u.x = Math.max(-147, Math.min(147, nx)); u.z = Math.max(-147, Math.min(147, nz)); return true; }   // ORB FORM: ignores walls
  if (!blockedAt(nx, nz)) { u.x = nx; u.z = nz; return true; }
  if (!blockedAt(nx, u.z)) { u.x = nx; return true; }
  if (!blockedAt(u.x, nz)) { u.z = nz; return true; }
  for (const a of [.6, -.6, 1.1, -1.1, 1.5, -1.5]) {   // glance off a corner / tip instead of stopping dead
    const c = Math.cos(a), s = Math.sin(a), x = u.x + (dx * c - dz * s) * d, z = u.z + (dx * s + dz * c) * d;
    if (!blockedAt(x, z)) { u.x = x; u.z = z; return true; }
  }
  return false;
}

// ============================================================ game
const need = l => 200 + 90 * l;
// ---- single hiding trees (type 3): leafy trees on the green half, bare trees on the dark half (client decides by side). Standing inside one hides you. ----
(function buildTreeCover() {
  let a = 777001; const rn = () => (a = (a * 16807) % 2147483647) / 2147483647, mk = [p => p, neg, ref2, p => neg(ref2(p))];
  for (let tries = 0, n = 0; tries < 30000 && n < 14; tries++) {
    const x = (rn() * 2 - 1) * 138, z = (rn() * 2 - 1) * 138, r = 3.2;
    if (Math.abs(x - z) < 24 || Math.abs(x + z) < 14 || blockedAt(x, z)) continue;
    const imgs = mk.map(f => f([x, z])); let bad = false;
    for (let i = 0; i < 4 && !bad; i++) {
      const [px, pz] = imgs[i];
      if (hyp(px - NEX[0][0], pz - NEX[0][1]) < 48 || hyp(px - NEX[1][0], pz - NEX[1][1]) < 48 || blockedAt(px, pz)) bad = true;
      for (const poly of Object.values(LANES)) if (distPoly(px, pz, poly) < LANE_W / 2 + r + 3.5) bad = true;
      for (const c of CAMPS) if (hyp(px - c[1], pz - c[2]) < r + 9) bad = true;
      for (const b of BUSHES) if (hyp(px - b[0], pz - b[1]) < b[2] + r + (b[3] === 3 ? 9 : 3.5)) bad = true;
      for (let j = i + 1; j < 4; j++) if (hyp(px - imgs[j][0], pz - imgs[j][1]) < 14) bad = true;
    }
    if (bad) continue; n++;
    for (const [px, pz] of imgs) BUSHES.push([Math.round(px), Math.round(pz), r, 3]);
  }
})();
// ---- outer-edge jungle: camps in the strip between the side lanes and the map border, mirrored so both teams get the same ----
for (const [kind, x, z] of [['sprites', -139, 36], ['golems', -139, -24]]) for (const f of [p => p, neg, ref2, p => neg(ref2(p))]) { const [px, pz] = f([x, z]); CAMPS.push([kind, px, pz]); }
// ---- extra jungle camps: two new camp kinds, each placed 4x (point / mirror symmetric) in CLEAR jungle: away from the river, lanes, bases, rocks, trees / stones / bushes and other camps ----
(function buildExtraCamps() {
  let a = 918273; const rn = () => (a = (a * 16807) % 2147483647) / 2147483647, mk = [p => p, neg, ref2, p => neg(ref2(p))], placed = [];
  const okAt = (px, pz, rl) => {
    if (Math.abs(px) > 128 || Math.abs(pz) > 128) return false;
    if (riverGap(px, pz) + RIVER_WIDEN < 20 - rl) return false;                                                    // never near the river
    for (const n of NEX) if (hyp(px - n[0], pz - n[1]) < 55) return false;
    for (const poly of Object.values(LANES)) if (distPoly(px, pz, poly) < LANE_W / 2 + 14 - rl) return false;
    for (const c of CAMPS) if (hyp(px - c[1], pz - c[2]) < 24 - rl) return false;
    for (const b of BUSHES) if (hyp(px - b[0], pz - b[1]) < b[2] + 9 - rl) return false;            // trees, stone groves, reeds: not reduced or overlapped
    for (const r of ROCKS) if (hyp(px - r[0], pz - r[1]) < r[2] + 8 - rl) return false;
    for (let k = 0; k < 8; k++) if (blockedAt(px + Math.cos(k * .785) * 7, pz + Math.sin(k * .785) * 7)) return false;
    return !blockedAt(px, pz);
  };
  for (const kind of ['sprites', 'golems']) {
    let done = false;
    for (let rl = 0; rl <= 6 && !done; rl += 3) for (let tries = 0; tries < 30000 && !done; tries++) {
      const x = (rn() * 2 - 1) * 125, z = (rn() * 2 - 1) * 125; if (Math.abs(x - z) < 26 || Math.abs(x + z) < 18) continue;
      const imgs = mk.map(f => f([x, z]).map(v => Math.round(v * 10) / 10));
      if (!imgs.every(([px, pz]) => okAt(px, pz, rl))) continue;
      if (imgs.some(([px, pz]) => placed.some(q => hyp(px - q[0], pz - q[1]) < 28))) continue;
      for (const [px, pz] of imgs) { CAMPS.push([kind, px, pz]); placed.push([px, pz]); }
      done = true; console.log('extra camp', kind, imgs.map(p => p.join(',')).join(' | '));
    }
    if (!done) console.log('extra camp NOT placed:', kind);
  }
})();
// ---- NO TREES IN THE RIVER: any grove / single tree whose footprint touches the water or the cliff band is removed (with its 3 mirror images so both halves stay identical) ----
(function noRiverTrees() {
  const mk = [p => p, neg, ref2, p => neg(ref2(p))], drop = new Set();
  for (const b of BUSHES) if ((b[3] === 1 || b[3] === 3) && riverGap(b[0], b[1]) < b[2] + 1.5)
    for (const f of mk) { const q = f([b[0], b[1]]); for (const o of BUSHES) if (o[3] === b[3] && hyp(o[0] - q[0], o[1] - q[1]) < 1.6) drop.add(o); }
  for (let i = BUSHES.length - 1; i >= 0; i--) if (drop.has(BUSHES[i])) BUSHES.splice(i, 1);
  console.log('trees removed from the river zone:', drop.size);
})();
// ---- CAMP SCREENS: a short, gently curved arc of 3-4 small stones on the LANE side of each camp near a lane. Stones block movement AND line of sight (they live in ROCKS / grid), so a
//      champion, minion or turret standing in the lane cannot see the monsters behind them, and anybody can duck behind the stones to hide. The other sides of the camp stay open. ----
(function buildCampStones() {
  const SR = 2.2, SCREEN = new Set(['blue', 'red', 'gromp', 'krugs', 'sprites', 'golems']), placed = []; const groups = [];
  const nearLane = (px, pz) => { let best = 1e9, bp = null;
    for (const poly of Object.values(LANES)) for (let i = 0; i < poly.length - 1; i++) {
      const [ax, az] = poly[i], [bx, bz] = poly[i + 1], vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz, u = clamp(l2 ? ((px - ax) * vx + (pz - az) * vz) / l2 : 0, 0, 1), qx = ax + vx * u, qz = az + vz * u, d = hyp(px - qx, pz - qz);
      if (d < best) { best = d; bp = [qx, qz]; } }
    return [best, bp]; };
  const okStone = (x, z, own) => {
    if (Math.abs(x) > 138 || Math.abs(z) > 138 || blockedAt(x, z) || riverGap(x, z) + RIVER_WIDEN < SR + 4) return false;      // never in / at the river
    for (const n of NEX) if (hyp(x - n[0], z - n[1]) < 46) return false;
    for (const poly of Object.values(LANES)) if (distPoly(x, z, poly) < LANE_W / 2 + SR + 1.5) return false;      // the road itself stays free
    for (const c of CAMPS) if (c !== own && hyp(x - c[1], z - c[2]) < SR + 8) return false;
    for (const b of BUSHES) if (hyp(x - b[0], z - b[1]) < b[2] + SR + 1) return false;                              // not on top of trees / groves
    for (const q of placed) if (hyp(x - q[0], z - q[1]) < 3.6) return false;
    return true; };
  let arcs = 0;
  for (const c of CAMPS) {
    if (!SCREEN.has(c[0])) continue;
    const [dl, lp] = nearLane(c[1], c[2]); if (dl - LANE_W / 2 > 40) continue;                                       // only camps a lane can actually see
    const base = Math.atan2(lp[1] - c[2], lp[0] - c[1]);
    let best = null;
    for (const R of [10, 9, 8, 7.2]) {                                                                                 // keep the radius that gives the fullest arc (no hole in the middle)
      const pts = [], half = c[0] === 'sprites' ? 2 : 1.5; for (let k = -half; k <= half; k++) { const a = base + k * .55, x = c[1] + Math.cos(a) * R, z = c[2] + Math.sin(a) * R; if (okStone(x, z, c)) pts.push([r1(x), r1(z)]); }
      if (pts.length >= 3 && (!best || pts.length > best.length)) best = pts; }
    if (!best) { console.log('camp screen skipped', c[0], c[1], c[2]); continue; }
    c.screen = { x: Math.cos(base), z: Math.sin(base), lim: Math.min(...best.map(([x, z]) => (x - c[1]) * Math.cos(base) + (z - c[2]) * Math.sin(base))) - 1 };   // monsters stay on the camp side of this line
    for (const [x, z] of best) { ROCKS.push([x, z, SR]); placed.push([x, z]);
      for (let j = cellOf(z - SR - 1); j <= cellOf(z + SR + 1); j++) for (let i = cellOf(x - SR - 1); i <= cellOf(x + SR + 1); i++)
        if (i >= 0 && j >= 0 && i < GN && j < GN && hyp(i * CS - GO + 1 - x, j * CS - GO + 1 - z) < SR + .6) grid[j * GN + i] = 1; }
    groups.push(best); arcs++;
  }
  // ---- LANE-SIDE STONES: 4 small stone pairs per lane, alternating left / right as the lane goes forward. Plain rocks (not cover): nobody can hide in them, but they block sight and movement. ----
  const bldPts = BLD_BLUE.flatMap(b => [[b[3], b[4]], neg([b[3], b[4]])]); let laneN = 0;
  for (const poly of Object.values(LANES)) {
    const segs = []; let tot = 0; for (let i = 0; i < poly.length - 1; i++) { const L = hyp(poly[i + 1][0] - poly[i][0], poly[i + 1][1] - poly[i][1]); segs.push([i, L, tot]); tot += L; }
    const at = sd => { const g = segs.find(q => sd >= q[2] && sd < q[2] + q[1]) || segs[segs.length - 1], a = poly[g[0]], b = poly[g[0] + 1], u = clamp((sd - g[2]) / g[1], 0, 1), dx = (b[0] - a[0]) / g[1], dz = (b[1] - a[1]) / g[1]; return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, dx, dz]; };
    for (let i = 0; i < 4; i++) {
      const off = LANE_W / 2 + SR + 3.5; let done = false;
      for (const side of (i % 2 ? [-1, 1] : [1, -1])) { if (done) break;
      for (const sh of [0, 4, -4, 8, -8, 12, -12, 16, -16, 20, -20, 24, -24, 28, -28, 32, -32, 36, -36, 40, -40]) {
        const [cx, cz, dx, dz] = at(tot * (.2 + .2 * i) + sh), pair = [0, 1].map(k => [r1(cx - dz * off * side + dx * k * 4.4), r1(cz + dx * off * side + dz * k * 4.4)]);
        if (pair.every(([x, z]) => okStone(x, z, null) && !bldPts.some(q => hyp(x - q[0], z - q[1]) < 14))) {
          for (const [x, z] of pair) { ROCKS.push([x, z, SR]); placed.push([x, z]);
            for (let j = cellOf(z - SR - 1); j <= cellOf(z + SR + 1); j++) for (let ii = cellOf(x - SR - 1); ii <= cellOf(x + SR + 1); ii++)
              if (ii >= 0 && j >= 0 && ii < GN && j < GN && hyp(ii * CS - GO + 1 - x, j * CS - GO + 1 - z) < SR + .6) grid[j * GN + ii] = 1; }
          groups.push(pair); laneN++; done = true; break; } } }
      if (!done) console.log('lane stone skipped', i); } }
  console.log('lane-side stone pairs:', laneN);
  // ---- HIDEABLE: a cover zone (type 5, stone cover - no extra drawing) sits between every two neighbouring stones. Anyone standing on the open ground around them is hidden from the enemy like in a tree grove. ----
  let cov = 0; for (const g of groups) for (let i = 0; i < g.length - 1; i++) { BUSHES.push([r1((g[i][0] + g[i + 1][0]) / 2), r1((g[i][1] + g[i + 1][1]) / 2), 4.6, 5]); cov++; }
  console.log('stone cover zones:', cov);
  console.log('camp screens:', arcs, 'arcs,', ROCKS.length, 'stones');
})();
for (const c of CAMPS) if (c[0] === 'raptors') { const s = Math.sign(c[1] - c[2]) * 4 / Math.SQRT2; c[1] = +(c[1] + s).toFixed(1); c[2] = +(c[2] - s).toFixed(1); }
// run-length bitmap (alternating free / solid runs, row by row, starting with a free run) of everything that blocks sight: rock walls + the cliff face. The client clips its fog of war with it.
const BLK_RLE = (() => { const out = []; let cur = 0, run = 0; for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) { const b = blockedAt(i * CS - GO + 1, j * CS - GO + 1) ? 1 : 0; if (b === cur) run++; else { out.push(run); cur = b; run = 1; } } out.push(run); return out; })();
// fewer plain bushes deep in the jungle: drop the 4 mid-jungle ones (radius 5, ~60m from every lane). Done last so grove / camp / tree placement above is exactly as before.
for (let i = BUSHES.length - 1; i >= 0; i--) if (BUSHES[i].length === 3 && BUSHES[i][2] === 5) BUSHES.splice(i, 1);
// ---- destructible trees: any hero spell that touches a tree grove (type 1) or a single tree (type 3) fells it; it regrows after TREE_REGROW seconds (20 s) ----
const TREE_REGROW = 20, TREE_IDX = [];
// A tree only falls in a real fight: it needs TREE_HITS distinct spell hits (TREE_HITS_GROVE for a grove) inside TREE_WINDOW seconds, AND at least one hit from EACH team, so one side can never clear cover alone.
const TREE_HITS = 3, TREE_HITS_GROVE = 4, TREE_WINDOW = 6;
BUSHES.forEach((b, i) => { if (b[3] === 1 || b[3] === 3) TREE_IDX.push(i); });
const MAP_MSG = (() => ({ lanes: LANES, nex: NEX, fount: FOUNT, fr: FR, rocks: ROCKS, bushes: BUSHES, camps: CAMPS, lw: LANE_W, gn: GN, cs: CS, go: GO, blk: BLK_RLE }))();
// third spell of every set (spells 3, 6, 9, 12 of each role): 2% shorter cooldown
SPELLS.forEach((a, i) => { if (i % 3 === 2) a.cd = Math.round(a.cd * 98) / 100; });
const JG_FARM_AT = 480;   // bot marksman stays out of the jungle before 8:00
// bots fill the 7th item slot too: the first of these their build does not already have
for (const [role, names] of Object.entries({ mage: ['Archmage Diadem', 'Void Prism'], front: ['Sunforged Aegis', 'Frostguard Mantle'], late: ['Lastlight Longbow', 'Skyfall Longbow'], support: ['Lifeline Reliquary', 'Starfall Mantle'], jungle: ['Sunforged Aegis', 'Titan Heart'] })) {
  const b = BOT_BUILDS[role], extra = names.map(itemId).find(i => !b.includes(i)); if (b.length < MAXI && extra !== undefined) b.push(extra);
}
const DEFS_MSG = JSON.stringify({ ch: CH.map(c => ({ n: c.n, role: c.role, col: c.col, rng: c.rng, ms: c.ms, hp: c.hp[0] + 500, ad: c.ad[0] })), sp: SPELLS.map(x => ({ n: x.n, ic: x.ic, k: x.k, cd: x.cd, mp: x.mp, rng: x.rng || 0, r: x.r || 0, w: x.w || 0, dist: x.dist || 0, col: x.col, d: x.d, lv: x.lv || 1, core: x.core || 0, torn: x.torn ? 1 : 0, n3: x.cnt || 1, spread: x.spread || 0, sr: x.splash || x.endBurst || x.aoe || (x.land ? x.land.r : 0) || x.share || 0, ec: x.echo ? 1 : 0, lnk: x.link || 0, rap: x.rAp || 0, ch: x.chan || 0, eff: x.eff || '', aim: x.aim ? 1 : 0, pur: x.purify ? 1 : 0, jg: x.jg || '', rw: x.rw || 0, rl: x.rl || 0, ang: x.ang || 0, orb: x.orb || 0, r2: x.r2 || 0, dur: x.dur || 0 })), jg: JG, jsets: JG_SETS, sup: SUP, lb: LB, sets: SUP_SETS, lsets: LATE_SETS, ft: FT, fsets: FRONT_SETS, m2: M2, msets: M2_SETS, roles: ROLES, items: ITEMS, upg: UPG, potLv: POT_MIN_LVL });

class Game {
  constructor(id) {
    this.id = id; this.players = new Map(); this.specs = new Map(); this.specOnly = false; this.born = Date.now(); this.idle = 0; this.reset();
  }
  reset() {
    this.resv = new Map();   // sid -> saved hero (team slot, character, role, items, gold) of a human who disconnected / went AFK, so they can come back to the SAME hero
    this.t = 0; this.clk = this.clk || 0; this.phase = 'lobby'; this.pre = PRE; this.nid = 1; this.winner = -1; this.endT = 0; this.tk = 0;
    this.minions = []; this.mons = []; this.blds = []; this.pj = []; this.zn = []; this.q = []; this.traps = []; this.bhs = []; this.vorts = []; this.dots = []; this.jfx = []; this.jdots = []; this.jtrail = []; this.camps = []; this.spawnQ = [];
    this.wave = 0; this.nextWave = 20; this.kills = [0, 0]; this.drag = [0, 0]; this.dvBuff = [0, 0]; this.dvs = []; this.dws = []; this.firstBlood = false; this.msg = [[], []];
    this.vs = [[], []]; this.goldT = 0; this.heroes = []; this.auras = []; this.domes = []; this.springs = []; this.grCd = [];
    { const prev = this.tdead; this.tdead = new Map(); this.deadB = new Set(); this.thit = new Map(); this.curSid = 0; if (prev) for (const i of prev.keys()) for (const t of [0, 1]) this.msg[t].push({ k: 'tg', i }); }
    for (const team of [0, 1]) for (const [k, ln, tier, x, z] of BLD_BLUE) {
      const p = team ? neg([x, z]) : [x, z];
      const b = { id: this.nid++, kind: k, team, lane: ln, tier, x: p[0], z: p[1], alive: true, atkT: 0, tg: 0, stk: 0, ar: 45, mr: 45, respT: 0 };
      b.maxhp = b.hp = k === 'i' ? 5500 : ln === 'nex' ? 5900 : tier === 0 ? 2800 : tier === 1 ? 3000 : 3200; b.r = k === 'i' ? 3 : 2.6; this.blds.push(b);
    }
    for (const team of [0, 1]) { const p = NEX[team]; this.blds.push({ id: this.nid++, kind: 'n', team, lane: 'nex', tier: 9, x: p[0], z: p[1], alive: true, hp: 16000, maxhp: 16000, ar: 95, mr: 95, r: 4.5 }); }
    for (const b of this.blds) { const nx = b.kind === 't' && b.lane === 'nex'; b.range = nx ? 23 : 17.5; b.dmg = b.kind !== 't' ? 0 : nx ? 240 : 160; }
    for (let i = 0; i < CAMPS.length; i++) { const [kind, x, z] = CAMPS[i]; this.camps.push({ kind, x, z, mons: [], respT: CAMP_FIRST[kind], id: i }); }
    for (const p of this.players.values()) { this.heroes.push(p.hero); if (p.hero && p.hero.id >= this.nid) this.nid = p.hero.id + 1; }   // FIX: never hand out an id a returning human hero already owns
    for (const team of [0, 1]) for (let s = 0; s < 5; s++) if (!this.heroes.some(h => h.team === team && h.slot === s)) this.heroes.push(this.mkHero(team, s, Math.floor(Math.random() * (CH.length - 1)), 'Bot ' + CH[0].n, true));
    for (const h of this.heroes) { const hum = h.p; if (hum) this.resetHero(h); }
    for (const h of this.heroes) if (h.bot && !h.fresh) this.resetHero(h);
    this.ann('welcome');
  }
  mkHero(team, slot, ch, name, bot) {
    if (bot) { const pool = ROLE_CH[SLOT_ROLE[slot]]; ch = pool[Math.floor(Math.random() * pool.length)]; }
    const h = { id: this.nid++, cls: 'h', team, slot, ch, name, bot, p: null, fresh: true, role: SLOT_ROLE[slot] };
    h.lane = SLOT_LANE[slot]; this.resetHero(h, true); h.fresh = false;
    if (bot) h.name = ['Nova', 'Ember', 'Zephyr', 'Onyx', 'Sage', 'Rook', 'Ivy', 'Flux', 'Dusk', 'Vex'][(this.nid + slot) % 10] + ' (bot)';
    return h;
  }
  resetHero(h) {
    Object.assign(h, { lvl: +process.env.START_LVL || 1, xp: 0, gold: 500 + Math.min(2500, Math.floor(this.t * 2)), items: [], k: 0, d: 0, a: 0, cs: 0, dmgH: 0, healed: 0, tk: 0, dead: false, respT: 0, x: 0, z: 0, f: 0, path: [], chase: 0, dir: null, dirT: 0, atkT: 0,
      cd: new Array(SPELLS.length).fill(0), chan: null, mk: {}, hur: null, orb: null, fb: null, dr: null, grit: null, hot: null, gh: false, revBy: 0, ccImm: 0, inv: 0, noAtk: 0, curse: null, sl: null, shBrk: null, stun: 0, root: 0, air: 0, bn: null, kb: null, wardT: 0, fx: {}, slow: [0, 0], haste: [0, 0], sh: [0, 0], rc: 0, buffs: {}, dash: null, hitBy: new Map(), streak: 0, mkc: 0, mkT: 0, hz: false, hzT: 0, pot: 0, potT: 0, pt: null, rev: [0, 0], dirty: true, lastDmg: -9, tcd: 0, stk: 0, tgt: 0, fresh: false });
    this.calc(h); h.hp = h.maxhp; h.mp = h.maxmp;
    const f = FOUNT[h.team], a = h.slot * 1.26; h.x = f[0] + Math.cos(a) * 5 * (h.team ? -1 : 1) * (.6 + h.slot * .12); h.z = f[1] + Math.sin(a) * 5 * (h.team ? -1 : 1) * (.6 + h.slot * .12);
    h.f = h.team ? Math.PI * .75 : -Math.PI * .25;
  }
  potStart(h, it) {   // start / refresh the potion countdown and give its stats back
    const m0 = h.maxhp; h.pt = { id: it, until: this.t + POT_DUR, on: true, pend: false }; this.calc(h);
    if (h.maxhp > m0) h.hp += h.maxhp - m0;
    const B = h.fx.barrier; if (B && !(h.sh[1] > this.t && h.sh[0] >= B)) h.sh = [B, this.t + 99999];
  }
  potEnd(h, msg) {   // effects end (time ran out, death or sold). The empty bottle stays in the slot until sold or bought again.
    if (!h.pt || !h.pt.on) return; h.pt.on = false; h.pt.pend = false; h.dirty = true;
    if (h.sh && h.sh[1] > this.t + 5000) h.sh = [0, 0];   // drop the barrier (spell shields never last this long)
    if (msg && h.p) this.to(h.p, { t: 'ev', k: 'msg', s: msg });
  }
  buyPotion(h, p, it) {
    const d = ITEMS[it], pt = h.pt, msg = s => this.to(p, { t: 'ev', k: 'msg', s });
    if (h.lvl < POT_MIN_LVL) { msg('Potions unlock at level ' + POT_MIN_LVL + '.'); return; }
    if (pt && pt.id !== it && pt.on) { msg('Sell your current potion first: only one potion at a time.'); return; }
    if (pt && pt.on) { const l = Math.ceil(pt.until - this.t); msg('This potion is still active (' + Math.floor(l / 60) + ':' + String(l % 60).padStart(2, '0') + ' left). Buy it again when it ends.'); return; }
    if (pt && pt.pend) { msg('Already bought: it starts when you respawn.'); return; }
    if (h.gold < d[2]) { msg('Not enough gold.'); return; }
    h.gold -= d[2];
    if (h.dead) { h.pt = { id: it, until: 0, on: false, pend: true }; msg('Potion bought: it starts when you respawn.'); }
    else { this.potStart(h, it); msg(d[0] + ' active for 7:00.'); }
  }
  calc(h) {
    const c = CH[h.ch], L = h.lvl - 1, s = { ap: 0, hp: 0, ar: 0, mr: 0, mp: 0, ms: 0, hpr: 0, cdr: 0, mpen: 0, apPct: 0, ad: 0 }, fx = {};
    for (const it of h.items) if (it != null) { const st = ITEMS[it][3]; for (const k in st) { if (k in s) s[k] += st[k]; else fx[k] = (fx[k] || 0) + st[k]; } }
    if (h.pt && h.pt.on) { const st = ITEMS[h.pt.id][3]; for (const k in st) { if (k in s) s[k] += st[k]; else fx[k] = (fx[k] || 0) + st[k]; } }   // the active potion adds its stats like an item
    h.fx = fx;
    const B = h.buffs, bonusAp = (B.dv > this.t ? DV.buffDmg : 0), dm = 1 + .05 * this.drag[h.team];
    let majorN = 0; for (const it of h.items) if (it != null && MAJOR_ITEM(ITEMS[it])) majorN++;
    const lvHp = 50 * Math.max(0, h.lvl - 6), itemHp = 10 * majorN;    // +50 max HP every level from 7, +10 max HP per major magic / effect item
    h.maxhp = Math.round((c.hp[0] + c.hp[1] * L + s.hp + lvHp + itemHp) * (1 + .03 * this.drag[h.team]));
    h.maxmp = Math.round(c.mp[0] + c.mp[1] * L + s.mp) + 300 + 20 * L;   // every champion: +300 mana, plus 20 per level gained
    h.ap = Math.round((s.ap + bonusAp) * (1 + s.apPct)); h.ad = (c.ad[0] + c.ad[1] * L + s.ad + (B.dv > this.t ? DV.buffDmg : 0)) * dm * (B.red > this.t ? 1.12 : 1);
    if (h.role === 'late') h.ad += 3 * L + (h.lvl > 10 ? 5 * (h.lvl - 10) : 0);                    // LATE BLOOM passive: scales hard with level
    if (fx.bloom) h.ad += 2 * fx.bloom * h.lvl;                                                  // Skyfall Longbow
    if (fx.m2ap) h.ap += Math.round(h.maxmp * fx.m2ap);   // Archmage Diadem: MANA FLOW
    h.ar = c.ar[0] + c.ar[1] * L + s.ar; h.mr = c.mr[0] + c.mr[1] * L + s.mr; h.ms0 = (c.ms + s.ms) * (B.swift > this.t ? 1.25 : 1);   // SWIFT: +25% move speed
     h.hpr = 1.2 + L * .35 + s.hpr; h.mpr = 2.2 + L * .22 + (B.blue > this.t ? 3 : 0) + (B.vigor > this.t ? h.maxmp * .012 : 0);   // VIGOR: +1.5% max HP and +1.2% max mana per second
    if (B.vigor > this.t) h.hpr += h.maxhp * .015;
    if (fx.mps) h.mpr += fx.mps;   // potion: +mana per second
    if (h.role === 'support') { h.maxhp = Math.round(h.maxhp * 1.3); h.ar += 14 + L * 1.6; h.mr += 14 + L * 1.6; h.hpr += 1.8; }   // supports are sturdier: +30% HP, extra armor / magic resist, faster regen
    if (h.role === 'mage') { h.maxhp = Math.round(h.maxhp * 1.15); h.mr += 6 + L * 1; h.ar += 4 + L * .8; h.mpr += 1.6 + L * .2; }   // MAGE passive ARCANE RESERVE: +15% HP, a little armor / MR, faster mana regen
    if (h.role === 'front') { h.maxhp = Math.round(h.maxhp * 1.25); h.ar += 8 + L * 1.4; h.mr += 8 + L * 1.4; h.hpr += 1.5; h.mpr += 1.2 + L * .2; }   // FRONT passive UNBREAKABLE: +25% HP, extra armor / MR, regen
    if (h.role === 'jungle') {   // ANCIENT FLAME passive: hybrid fighter, flexible health. Level 10 = INFERNO FORM (on fire): a bit more of everything
      const inf = h.lvl >= 10; h.maxhp = Math.round(h.maxhp * (1.18 + (inf ? .07 : 0))); h.ap += 10 + 5 * L; h.ar += 6 + L * 1.3; h.mr += 6 + L * 1.3; h.hpr += 1.6; h.mpr += 1 + L * .18;
      if (inf) { h.ad *= 1.06; h.ap = Math.round(h.ap * 1.06) + 12; h.ms0 *= 1.03; h.hpr += 1.2; }
    }
    if (h.fb && h.fb.until > this.t) { h.ad *= 1 + h.fb.adP; h.ap = Math.round(h.ap * (1 + h.fb.apP)); }   // Colossus
    h.cdr = Math.min(.4, s.cdr + (B.blue > this.t ? .1 : 0)); h.mpen = s.mpen; h.dmgMul = dm * (B.red > this.t ? 1.1 : 1);
    h.maxhp += 500 + 50 * (h.lvl - 1);   // every champion: +500 HP, plus 50 per level gained
    if (h.hp > h.maxhp) h.hp = h.maxhp; h.dirty = false;
  }
  addHuman(p, name, ch, role) {
    // RECONNECT: a player who was dropped (AFK / lost connection) gets the very same hero back: same team, same slot, same character and role, same items and gold.
    const rv = p.sid && this.resv.get(p.sid);
    if (rv) {
      this.resv.delete(p.sid); const h = rv.h;
      if (h.bot && h.rsv === p.sid && !h.p) {
        h.rsv = null; h.bot = false; h.p = p; p.hero = h; h.name = rv.name; h.ch = rv.ch; h.role = rv.role; h.lane = SLOT_LANE[h.slot]; h.items = rv.items.slice(); h.gold = rv.gold; h.dirty = true; this.calc(h);
        h.hp = Math.min(h.hp, h.maxhp); h.mp = Math.min(h.mp, h.maxmp);
        h.joinTip = { t: this.t + 2.5, s: 'Welcome back - you are on your own team again with your items.' };
        return h;
      }
    }
    role = ROLE_OK[role] ? role : 'mage';
    if (role === 'jungle') ch = PH_CH; else if (ch === PH_CH) role = 'jungle';   // the Phoenix is jungle only, jungle is Phoenix only
    const cnt = [0, 0]; for (const h of this.heroes) if (h.p) cnt[h.team]++;
    let team = cnt[0] <= cnt[1] ? 0 : 1;
    if (!this.heroes.some(q => q.bot && !q.rsv)) { for (const q of this.heroes) q.rsv = null; this.resv.clear(); }   // every free slot is held for someone: release the holds rather than refuse a new player
    const botsOf = tm => this.heroes.filter(q => q.team === tm && q.bot && !q.rsv).sort((a, b) => a.slot - b.slot);
    if (!botsOf(team).length) team = 1 - team;
    // take the bot slot whose role matches the pick (so the bots keep covering all the OTHER roles); otherwise any free bot slot
    const pool = botsOf(team);
    const h = (role === 'jungle' ? pool.find(q => q.slot === 4) : null) || pool.find(q => SLOT_ROLE[q.slot] === role) || pool[0];
    if (!h) return null;
    h.bot = false; h.p = p; p.hero = h; h.name = name; h.ch = ch; h.role = role; h.gold = 500 + Math.min(2500, Math.floor(this.t * 2)); h.lane = SLOT_LANE[h.slot]; h.items = []; h.pt = null; h.sh = [0, 0]; h.buffs = {}; h.dirty = true; this.calc(h);
    h.hp = h.maxhp; h.mp = h.maxmp;
    h.joinTip = { t: this.t + 2.5, s: 'You play the ' + LANE_TIP[role] + '. Bots cover the other roles.' };
    return h;
  }
  dropHuman(p, keep) { const h = p.hero; if (!h) return; if (keep && p.sid && this.phase !== 'end') { h.rsv = p.sid; this.resv.set(p.sid, { h, name: h.name, ch: h.ch, role: h.role, items: (h.items || []).slice(), gold: h.gold }); } h.p = null; h.bot = true; h.role = SLOT_ROLE[h.slot]; h.ch = SLOT_ROLE[h.slot] === 'jungle' ? PH_CH : (h.ch === PH_CH ? 3 : h.ch); h.fd = null; h.egg = null; h.inv = 0; h.noAtk = 0; h.lane = SLOT_LANE[h.slot]; h.joinTip = null; if (h.chan && h.chan.tgt) h.chan.tgt.revBy = 0; h.chan = null; h.name = h.name + ' (bot)'; h.dir = null; this.players.delete(p.id); }
  // ---------- vision ----------
  prepVision() {
    for (const t of [0, 1]) this.vs[t].length = 0;
    for (const h of this.heroes) if (!h.dead) this.vs[h.team].push([h.x, h.z, 24]);
    for (const m of this.minions) this.vs[m.team].push([m.x, m.z, 17]);
    for (const b of this.blds) if (b.alive) this.vs[b.team].push([b.x, b.z, b.kind === 't' ? 20 : 16]);
    for (const f of this.jfx) if (f.k === 'sw') for (const c of f.cl) this.vs[f.team].push([c.x, c.z, 13]);   // Phoenix Souls see for the team
    for (const q of this.jtrail) this.vs[q[2]].push([q[0], q[1], 11]);
  }
  // Hero hits reveal BOTH ways: the unit that was hit is revealed to the attacker's team, and the attacker is revealed to the team that was hit.
  reveal(tgt, srcTeam, secs = REVEAL_SECS) { if (!tgt || tgt.team == null || tgt.team === srcTeam) return; if (!tgt.rev) tgt.rev = [0, 0]; tgt.rev[srcTeam] = Math.max(tgt.rev[srcTeam], this.t + secs); }
  inCover(b, x, z) { if (this.deadB.size && this.deadB.has(b)) return false; return (x - b[0]) ** 2 + (z - b[1]) ** 2 < b[2] * b[2]; }
  // v20 VISION: line of sight is now checked for EVERYTHING (champions, minions, jungle monsters, the Dragon / Drovalt objectives, projectiles, effects).
  // Before, anything passed without a unit (e = undefined) skipped the wall test, so monsters and objectives could be seen through cliffs and nest walls.
  // noCover = true: only the wall test (jungle monsters / objectives are not hidden by cover, but they ARE hidden behind rock, cliff and nest walls).
  seen(team, x, z, e, noCover) {
    if (e && e.rev && e.rev[team] > this.t) return true;                      // revealed by a spell / attack that just connected
    // 1) line of sight: cliff walls and the stone arc behind the Dragon / Drovalt nests block it completely (only touching distance is exempt)
    let ok = false; for (const s of this.vs[team]) { const d2 = (s[0] - x) ** 2 + (s[1] - z) ** 2; if (d2 < s[2] * s[2] && (d2 < 2.25 || lineClear(s[0], s[1], x, z))) { ok = true; break; } }
    // short grace: a unit that was visible a moment ago stays visible for 0.2 s when it only just slipped out of range / line of sight, so units don't flicker in and out at the edge of vision (cover still hides at once)
    if (e) { if (ok) (e.vg || (e.vg = [0, 0]))[team] = this.t + .2; else if (e.vg && e.vg[team] > this.t) ok = true; }
    if (!ok) return false;
    // 2) cover: anyone standing inside a bush / tree / grove is invisible to the enemy until a hit reveals them,
    //    unless an enemy unit stands in the very same cover (then both sides see each other)
    if (e && !noCover) for (const b of BUSHES) if (this.inCover(b, x, z)) {
      if (!GROVE_SHARED_SIGHT) return false;
      for (const s of this.vs[team]) if (this.inCover(b, s[0], s[1])) return true;
      return false;
    }
    return true;
  }
  // objective monsters (Dragon / Drovalt) can only be hit with a clear line to them: nobody can poke or steal them from behind the nest wall / cliff
  wallBlocks(src, tgt) { return !!(src && tgt && tgt.cls === 'j' && (tgt.type === 'dragon' || tgt.type === 'drovalt') && hyp(src.x - tgt.x, src.z - tgt.z) > (tgt.rad || 3) + 1.2 && !lineClear(src.x, src.z, tgt.x, tgt.z)); }
  // 0 = in the open, 1 = hidden in cover, 2 = in cover but currently revealed to the enemy (for the HUD)
  hideState(h) { for (const b of BUSHES) if (this.inCover(b, h.x, h.z)) { if (h.rev && h.rev[1 - h.team] > this.t) return 2; for (const v of this.vs[1 - h.team]) if (GROVE_SHARED_SIGHT && this.inCover(b, v[0], v[1])) return 2; return 1; } return 0; }
  // ---------- destructible trees ----------
  fellTree(i) {
    const b = BUSHES[i]; if (!b || this.deadB.has(b)) return;
    this.deadB.add(b); this.tdead.set(i, this.t + TREE_REGROW); this.thit.delete(i);
    for (const h of this.heroes) if (h.chan && h.chan.k === 'drain' && h.chan.grove === i) this.breakChan(h);   // Life Drainer needs a standing tree
    this.emit({ k: 'tf', i, all: 1 });
  }
  // one spell hit on tree i by hero h. sid identifies the cast (a bolt crossing a grove for several ticks is still ONE hit).
  treeHit(i, h, sid) {
    const b = BUSHES[i], t = this.t; if (!b || this.deadB.has(b) || !h) return;
    sid = sid || this.curSid || (h.id + ':' + Math.round(t * 4));
    let rec = this.thit.get(i); if (!rec) this.thit.set(i, rec = []);
    for (let k = rec.length - 1; k >= 0; k--) if (t - rec[k].t > TREE_WINDOW) rec.splice(k, 1);
    if (rec.some(e => e.sid === sid)) return;
    rec.push({ t, team: h.team, sid });
    const need = b[3] === 1 ? TREE_HITS_GROVE : TREE_HITS;
    if (rec.length >= need && rec.some(e => e.team === 0) && rec.some(e => e.team === 1)) this.fellTree(i);
    else this.emit({ k: 'ts', i, n: Math.min(rec.length, need - 1), need, all: 1 });   // the tree shudders harder with every hit
  }
  hitCover(x, z, r, h, sid) { for (const i of TREE_IDX) { const b = BUSHES[i]; if (!this.deadB.has(b) && hyp(x - b[0], z - b[1]) < b[2] + r * .6) this.treeHit(i, h, sid); } }          // a spell lands at (x,z) with radius r
  hitCoverSeg(x1, z1, x2, z2, w, h, sid) { for (const i of TREE_IDX) { const b = BUSHES[i]; if (!this.deadB.has(b) && distSeg(b[0], b[1], x1, z1, x2, z2) < b[2] * .5 + w) this.treeHit(i, h, sid); } }   // a bolt / beam sweeps from (x1,z1) to (x2,z2); spells pass THROUGH trees
  tickTrees() { if (!this.tdead.size) return; for (const [i, at] of this.tdead) if (this.t >= at) { this.tdead.delete(i); this.deadB.delete(BUSHES[i]); this.emit({ k: 'tg', i, all: 1 }); } }
  // ---------- events ----------
  emit(ev, x, z, team) { for (const t of [0, 1]) if (ev.all || team === t || x == null || this.seen(t, x, z)) this.msg[t].push(ev); }
  ann(k, a = {}) { this.emit(Object.assign({ k: 'an', a: k, all: 1 }, a)); }
  // ---------- damage / death ----------
  dealDmg(src, tgt, amt, ty, o = {}) {
    if (tgt.dead || tgt.alive === false || tgt.hp <= 0) return 0;
    if (tgt.inv > this.t) return 0;                                                                   // Divine Intervention: INVINCIBLE
    if (tgt.kind && !this.targetable(tgt)) return 0;
    if (tgt.kind && !o.aa) return 0;                                                                  // turrets / inhibitors / nexus take BASIC ATTACK damage only: no spells, items, DoTs or true damage
    if (src && src.cls === 'h' && this.wallBlocks(src, tgt)) return 0;                              // v20: no damage / stealing through the nest wall or the river cliff
    if (src && src.cls === 'h' && tgt.cls) this.reveal(tgt, src.team);                       // the target is shown to the attacker
    if (src && src.cls === 'h' && src.fx && tgt.cls === 'h' && (src.fx.gw || src.fx.sbk) && !(tgt.woundImm > this.t)) {   // PURIFY blocks new wounds / shield break              // COUNTER items: wound healing / shields
      for (const [key, nm] of [['gw', 'gw'], ['sbk', 'sb']]) { const v = Math.min(WOUND_CAP, src.fx[key] || 0); if (v > 0) { const was = tgt[nm] && tgt[nm].until > this.t && tgt[nm].v >= v; tgt[nm] = { until: this.t + WOUND_DUR, v }; if (!was) this.sfx('wound', tgt.x, tgt.z, src.team, { id: tgt.id, w: nm }); } } }
    if (src && src.cls === 'h' && tgt.team != null) this.reveal(src, tgt.team);              // the attacker is shown to whoever it hit
    if (tgt.kind === 'i' || tgt.kind === 't' || tgt.kind === 'n') { tgt.lastHit = this.t; }
    let res = ty === 'm' ? (tgt.mr || 0) + (tgt.mrBuf && tgt.mrBuf.until > this.t ? tgt.mrBuf.v : 0) : ty === 'p' ? (tgt.ar || 0) + (tgt.arBuf && tgt.arBuf.until > this.t ? tgt.arBuf.v : 0) : 0;   // Lastlight Longbow: bonus MR
    if (ty === 'm' && src && src.mpen) res *= 1 - src.mpen;
    if (ty === 'p' && tgt.shred && tgt.shred.until > this.t) res *= 1 - Math.min(.4, tgt.shred.n * .08);   // Sunder: stacking armor shred
    if (ty === 'p' && src && src.fx && src.fx.apen) res *= 1 - Math.min(.6, src.fx.apen);                 // Sunder Tips: armor penetration
    if (ty === 'm' && src && src.fx && src.fx.fmp) res = Math.max(0, res - src.fx.fmp);                    // Piercing Potion: FLAT magic penetration (applied after % pen)
    if (ty === 'p' && src && src.fx && src.fx.fap) res = Math.max(0, res - src.fx.fap);                    // Piercing Potion: FLAT armor penetration
    if (ty === 'm' && tgt.melt && tgt.melt[1] > this.t) res *= 1 - tgt.melt[0];      // Inferno Brand: MELT
    if (tgt.kind && src && src.cls === 'h' && src.role === 'late') amt *= LATE_BLD;   // Late Bloom: -25% damage to buildings
    if (tgt.kind === 'n' && this.blds.some(q => q.team === tgt.team && q.kind === 'i' && q.alive)) amt *= .65;   // nexus aegis: any standing inhibitor shields the nexus
    amt *= 100 / (100 + Math.max(0, res)); if (src && src.dmgMul) amt *= src.dmgMul;
    if (tgt.cls === 'j' && src && src.cls === 'h') amt *= src.role === 'jungle' ? (tgt.type === 'dragon' || tgt.type === 'drovalt' ? JG_OBJ : JG_MON) : OTHER_OBJ;
    if (tgt.cls === 'j' && src && src.cls === 'h' && src.role === 'jungle' && tgt.type !== 'dragon' && tgt.type !== 'drovalt' && amt > 0 && tgt.hp > 0) this.heal(src, Math.min(amt, tgt.hp) * JG_LS);   // PHOENIX LIFESTEAL: 25% of all damage (attacks, spells, burns) dealt to jungle camp monsters heals the Phoenix   // OBJECTIVES: the Jungler hits jungle monsters / Dragon / Drovalt harder, everybody else softer
    if (ty === 'm' && src && src.role === 'mage' && src.arc && src.arc.until > this.t) amt *= 1 + .03 * src.arc.n;   // Arcane Surge
    if (src && src.curse && src.curse.until > this.t) amt *= 1 - src.curse.v;                       // Weakening Curse: cursed units deal less damage
    if (tgt.cls === 'h' && this.domes.length && src && src.team != null && src.team !== tgt.team && src.x != null && (ty === 'p' || ty === 'm'))
      for (const d of this.domes) if (d.team === tgt.team && d.until > this.t && hyp(tgt.x - d.x, tgt.z - d.z) < d.r && hyp(src.x - d.x, src.z - d.z) >= d.r) { amt *= d.red; break; }   // Refuge Dome: outside damage onto allies inside is reduced
    if (tgt.cls === 'h' && ty !== 't') { const dr = this.drOf(tgt); if (dr > 0) amt *= 1 - dr; }   // Front: Bulwark / Iron Will / Colossus / Grit
    if (tgt.cls === 'h' && tgt.fx && tgt.fx.bast && src && src.cls === 'h') amt *= 1 - tgt.fx.bast;   // Sunforged Aegis: BASTION
    if (tgt.cls === 'h') {
      if (tgt.sh[0] > 0 && tgt.sh[1] > this.t) { const a = Math.min(tgt.sh[0], amt), sb = tgt.shBrk; tgt.sh[0] -= a; amt -= a;
        if (tgt.sh[0] <= .01 && sb && sb.sh === tgt.sh) { tgt.shBrk = null; if (!(tgt.haste[1] > this.t && tgt.haste[0] >= sb.ms)) tgt.haste = [sb.ms, this.t + sb.dur]; this.sfx('brk', tgt.x, tgt.z, tgt.team, { id: tgt.id }); } }   // Aegis Shield: broken early = speed boost
      tgt.rc = 0; tgt.lastDmg = this.t; if (src && src.cls === 'h') tgt.hitBy.set(src.id, this.t);
    }
    amt = Math.max(0, amt); if (amt <= 0) return 0;
    if (src && src.cls === 'h' && tgt.sl && tgt.sl.until > this.t && tgt.sl.team === src.team && ty !== 't' && this.t - (src.slT || 0) > .35) {      // SOUL LINK: allies who hit a marked enemy heal
      src.slT = this.t; const by = tgt.sl.by, bf = by.fx || {}; this.heal(src, (5 + by.lvl * 2 + .10 * by.ap) * (1 + (bf.hpw || 0)) * (1 + (bf.slink || 0)));
    }
    if (src && src.cls === 'h' && tgt.cls === 'h') src.dmgH = (src.dmgH || 0) + Math.min(amt, Math.max(0, tgt.hp));   // stats: damage dealt to champions
    tgt.hp -= amt;
    if (tgt.cls === 'h' && tgt.hp > 0 && tgt.hp < tgt.maxhp * .35) this.lowHp(tgt);   // 35% HP triggers: Lifeline Reliquary / Lastlight Longbow
    if (tgt.cls === 'j' && src && src.cls === 'h') { tgt.hit = this.t; if (!tgt.back) { tgt.tg = src.id; for (const o of tgt.camp.mons) if (!o.tg) o.tg = src.id; } }   // FIX: aggro on being hit
    if (tgt.cls === 'h' && tgt.hp > 0 && tgt.fx && tgt.fx.ward && tgt.hp < tgt.maxhp * .3 && this.t > (tgt.wardT || 0)) { tgt.wardT = this.t + 45; tgt.sh = [(120 + tgt.ap * .5) * this.shRed(tgt), this.t + 3]; this.emit({ k: 'ifx', f: 'ward', id: tgt.id, x: r1(tgt.x), z: r1(tgt.z) }, tgt.x, tgt.z); }
    if (tgt.cls === 'h' && tgt.hp > 0 && tgt.fx && tgt.fx.wind && tgt.hp < tgt.maxhp * .3 && this.t > (tgt.windT || 0)) { tgt.windT = this.t + 90; this.heal(tgt, tgt.maxhp * tgt.fx.wind); this.emit({ k: 'ifx', f: 'wind', id: tgt.id, x: r1(tgt.x), z: r1(tgt.z) }, tgt.x, tgt.z); }   // Titan Heart: SECOND WIND
    if (ty === 'p' && src && src.cls === 'h' && tgt.fx && tgt.fx.cold && tgt.hp > 0) { const was = src.slow[1] > this.t && src.slow[0] >= 20; if (!was) { src.slow = [20, this.t + 1.5]; this.emit({ k: 'ifx', f: 'cold', id: src.id, x: r1(src.x), z: r1(src.z) }, src.x, src.z); } }   // Frostguard Mantle: COLD TOUCH
    if (ty === 'p' && src && src.cls && tgt.fx && tgt.fx.thorns && !o.noref && tgt.hp > 0 && src.hp > 0) { this.dealDmg(tgt, src, amt * tgt.fx.thorns, 'm', { noref: 1 }); this.emit({ k: 'ifx', f: 'thorn', id: src.id, x: r1(src.x), z: r1(src.z) }, src.x, src.z); }
    if (src && src.cls === 'h' && tgt.cls === 'h') src.hitBy.set(tgt.id, this.t);
    this.emit({ k: 'dm', id: tgt.id, v: Math.round(amt), ty: ty === 'm' ? 1 : ty === 'p' ? 0 : 2, x: r1(tgt.x), z: r1(tgt.z), by: src ? src.id : 0 }, tgt.x, tgt.z);
    if (tgt.hp <= 0) this.kill(tgt, src);
    return amt;
  }
  targetable(b) {
    if (!b.kind) return true;

      if (b.kind === 't' && b.lane !== 'nex' && b.tier > 0 && b.tier < 3) { const prev = this.blds.find(q => q.team === b.team && q.lane === b.lane && q.tier === b.tier - 1); return !prev || !prev.alive; }
    if (b.kind === 't' && b.lane === 'nex') { if (b.unl) return true; if (this.blds.some(q => q.team === b.team && q.kind === 'i' && !q.alive)) { b.unl = true; return true; } return false; }   // base turrets unlock once any inhibitor has fallen and STAY unlocked (inhibitor respawn no longer re-locks them)
    if (b.kind === 'i') { const prev = this.blds.find(q => q.team === b.team && q.lane === b.lane && q.tier === 2); return !prev || !prev.alive; }
    if (b.kind === 'n') return this.blds.filter(q => q.team === b.team && q.lane === 'nex' && q.kind === 't' && q.alive).length === 0;
    return true;
  }
  give(h, g, x, z) { if (!h || h.cls !== 'h') return; h.gold += g; if (h.p) this.to(h.p, { t: 'ev', k: 'gold', v: Math.round(g), x: r1(x), z: r1(z) }); }
  xpTo(team, x, z, xp, near = 30) {
    const rs = this.heroes.filter(h => h.team === team && !h.dead && hyp(h.x - x, h.z - z) < near); if (!rs.length) return;
    for (const h of rs) this.addXp(h, xp / Math.min(2, rs.length) * (rs.length > 1 ? 1.1 : 1));
  }
  addXp(h, xp) { h.xp += xp; while (h.lvl < 15 && h.xp >= need(h.lvl)) { h.xp -= need(h.lvl); h.lvl++; const o = h.maxhp; this.calc(h); h.hp += h.maxhp - o; h.mp = Math.min(h.maxmp, h.mp + 40); this.emit({ k: 'lv', id: h.id, v: h.lvl, x: r1(h.x), z: r1(h.z) }, h.x, h.z); } }
  kill(u, src) {
    if (u.cls === 'h') return this.killHero(u, src);
    const killer = src && src.cls === 'h' ? src : null, st = src ? src.team : -1;
    if (u.kind) {    // building
      u.alive = false; u.hp = 0; const team = 1 - u.team; if (killer && u.kind === 't') killer.tk = (killer.tk || 0) + 1;
      this.emit({ k: 'bd', id: u.id, kind: u.kind, team: u.team, lane: u.lane }, null, null);
      for (const h of this.heroes) if (h.team === team) { if (h === killer) this.give(h, u.kind === 't' ? 250 : 50, u.x, u.z); else this.give(h, u.kind === 't' ? 70 : 20, u.x, u.z); }
      // inhibitors (no attack) come back: 5 min, then 8, 11, 14... (+3 per takedown of that inhibitor). Turrets stay down.
      if (u.kind === 'i') { u.downs = (u.downs || 0) + 1; u.respT = 300 + 180 * (u.downs - 1); }
      if (u.kind === 'n') { this.phase = 'end'; this.winner = team; this.endT = 0; this.emit({ k: 'fin', w: team, nt: u.team, x: r1(u.x), z: r1(u.z), all: 1 }); this.sendScore(); }
      return;
    }
    if (u.cls === 'm') {      // minion
      if (u.clone) { const ci = this.minions.indexOf(u); if (ci >= 0) this.minions.splice(ci, 1); this.sfx('ph_clone_end', u.x, u.z, u.team, { id: u.id, dead: 1 }); return; }
      const idx = this.minions.indexOf(u); if (idx >= 0) this.minions.splice(idx, 1);
      if (killer) { killer.cs++; this.give(killer, [20, 15, 50, 40][u.kd] * (1 + this.wave * .015), u.x, u.z); }
      this.xpTo(1 - u.team, u.x, u.z, [60, 45, 90, 90][u.kd] * (1 + this.wave * .02), 32);
      return;
    }
    if (u.cls === 'j') {      // jungle monster
      const idx = this.mons.indexOf(u); if (idx >= 0) this.mons.splice(idx, 1); const c = u.camp, d = MON[u.type]; c.mons = c.mons.filter(m => m !== u);
      if (killer) { killer.cs++; this.give(killer, d[6], u.x, u.z); this.addXp(killer, d[7]); }
      const buff = d[8];
      if (buff && killer) {
        if (buff === 'blue' || buff === 'red' || buff === 'swift' || buff === 'vigor') { killer.buffs[buff] = this.t + (buff === 'swift' || buff === 'vigor' ? MINI_BUFF_S : 120); killer.dirty = true; this.emit({ k: 'buff', id: killer.id, b: buff }, killer.x, killer.z, killer.team); }
        if (buff === 'dragon') { this.drag[st] = Math.min(4, this.drag[st] + 1); for (const h of this.heroes) { if (h.team === st) { h.dirty = true; if (h !== killer) this.give(h, 50, u.x, u.z); } } this.ann('dragon', { w: st, n: this.drag[st] }); }
        if (buff === 'drovalt') { for (const h of this.heroes) if (h.team === st && h !== killer) this.give(h, 150, u.x, u.z); this.startDrovalt(st); }
      }
      if (!c.mons.length) c.respT = CAMP_RESP[c.kind];
    }
  }
  killHero(v, src) {
    if (v.chan && v.chan.tgt) v.chan.tgt.revBy = 0; v.chan = null; v.revBy = 0; v.inv = 0; v.dead = true; this.potEnd(v, 'You died: potion effects lost. Buy the same potion again to get them back.'); v.hp = 0; v.respT = clamp(5 + v.lvl * 2.4 + this.t / 60 * .5, 6, 50); v.d++; v.rc = 0; v.dash = null; v.path = []; v.chase = 0; v.dir = null;
    const killer = src && src.cls === 'h' ? src : null, st = src ? src.team : 1 - v.team;
    const assists = this.heroes.filter(h => h.team === st && h !== killer && v.hitBy.has(h.id) && this.t - v.hitBy.get(h.id) < 10);
    let first = false, extra = '', shut = v.streak >= 3;
    if (killer) {
      killer.k++; this.kills[killer.team]++; killer.streak++;
      if (!this.firstBlood) { this.firstBlood = true; first = true; }
      killer.mkc = (this.t - killer.mkT < 9) ? killer.mkc + 1 : 1; killer.mkT = this.t;
      this.give(killer, 300 + (shut ? 150 : 0) + v.streak * 20, v.x, v.z); this.addXp(killer, 100 + v.lvl * 25);
      for (const a of assists) { a.a++; this.give(a, 150, v.x, v.z); this.addXp(a, 60); }
    } else { this.kills[st] = (this.kills[st] || 0) + 1; }
    this.emit({ k: 'kill', v: v.id, vn: v.name, vt: v.team, kid: killer ? killer.id : 0, kn: killer ? killer.name : (src && src.cls === 'm' ? 'Minions' : src && src.cls === 'dv' ? 'Drovalt Dragon' : src && src.kind ? 'Turret' : 'Monster'), kt: st, as: assists.map(a => a.id), first, shut, mk: killer ? killer.mkc : 0, sp: killer ? killer.streak : 0, x: r1(v.x), z: r1(v.z) }, null, null);
    v.streak = 0;
    if (this.heroes.filter(h => h.team === v.team && !h.dead).length === 0) this.ann('ace', { w: st });
  }
  // ---------- helpers ----------
  foes(team) { return this.heroes.filter(h => h.team !== team && !h.dead).concat(this.minions.filter(m => m.team !== team), this.mons, this.blds.filter(b => b.team !== team && b.alive && this.targetable(b))); }
  allUnits() { return this.heroes.filter(h => !h.dead).concat(this.minions, this.mons); }
  byId(id) { return this.heroes.find(h => h.id === id) || this.minions.find(m => m.id === id) || this.mons.find(m => m.id === id) || this.blds.find(b => b.id === id); }
  to(p, o) { if (p && p.ws && p.ws.readyState === 1 && (o.t !== 's' || p.ws.bufferedAmount < 262144)) { try { p.ws.send(JSON.stringify(o)); } catch (e) {} } }
  // ---------- spells ----------
  cast(h, i, ax, az, tid) {
    if (h.dead || h.stun > this.t || i < 0 || i >= SPELLS.length || this.phase !== 'play') return;
    const base = this.base(h); if (i < base || i >= base + 12) return;   // every role only owns its own spell book
    const ab = SPELLS[i];
    if (ab.k === 'hurr' && h.hur) { if (this.t - h.hur.t0 > .5) this.endHur(h); return; }   // toggle off
    if (ab.k === 'orb' && h.orb) { if (this.t - h.orb.t0 > .4) this.endOrb(h); return; }
    if (h.chan) { if (h.chan.k === 'drain' && h.chan.i === i) this.redirectDrain(h, ax, az); return; }   // channeling: only the Life Drainer redirect press is allowed
    if (ab.jg) { this.jgCast(h, i, ab, ax, az); return; }
    if (h.cd[i] > this.t || h.mp < ab.mp) return;
    if (h.noAtk > this.t) { this.tell(h, 'Divine Intervention: you cannot cast while invincible.'); return; }
    if (h.lvl < (ab.lv || 1)) { if (h.p) this.to(h.p, { t: 'ev', k: 'msg', s: ab.n + ' unlocks at level ' + ab.lv }); return; }
    let dx = ax - h.x, dz = az - h.z, dl = hyp(dx, dz); if (dl < .01) { dx = Math.cos(h.f); dz = Math.sin(h.f); dl = 1; }
    dx /= dl; dz /= dl; const L = h.lvl - 1, fxs = h.fx || {};
    let tgt = null;
    if (ab.k === 'zap') { tgt = this.zapTarget(h, ab, ax, az); if (!tgt) { this.tell(h, 'No enemy there.'); return; } }
    // support spells that need a target are validated BEFORE any mana / cooldown is spent
    if (ab.k === 'atarget' || ab.k === 'curse' || ab.k === 'drain') { tgt = this.supTarget(h, ab, ax, az); if (!tgt) return; }
    let dmg = ab.dmg ? ab.dmg[0] + ab.dmg[1] * (ab.byLvl ? h.lvl : L) + (ab.ap || 0) * h.ap + (ab.ad || 0) * h.ad : 0;   // support spells scale with the full level
    h.mp -= ab.mp; if (fxs.mref) h.mp = Math.min(h.maxmp, h.mp + ab.mp * fxs.mref);
    h.cd[i] = this.t + ab.cd * (1 - h.cdr) * (ab.wcd && fxs.warden ? .85 : 1); h.rc = 0; h.f = Math.atan2(dz, dx);
    if (fxs.trim) for (let j = 0; j < h.cd.length; j++) if (j !== i && h.cd[j] > this.t) h.cd[j] = Math.max(this.t, h.cd[j] - fxs.trim);   // Sage Hourglass: ECHOING SANDS
    if (ab.mx) { this.emit({ k: 'm2', f: 'cast', x: r1(h.x), z: r1(h.z), c: ab.col, big: ab.mx === 'judge' || ab.mx === 'orb' ? 1 : 0 }, h.x, h.z); this.mk2(h, ab, dmg, dx, dz, ax, az); if (ab.k !== 'dash') return; }
    if (fxs.blade) h.blade = this.t + 4;                                                                                                  // Spellweaver Loom: SPELLBLADE
    if (fxs.surge) { h.haste = [Math.max(h.haste[1] > this.t ? h.haste[0] : 0, 25), this.t + 1.5]; this.emit({ k: 'ifx', f: 'surge', id: h.id, x: r1(h.x), z: r1(h.z) }, h.x, h.z); }
    const fx = { k: 'cast', sk: h.skin | 0, id: h.id, i, c: h.ch, x: r1(h.x), z: r1(h.z), dx: Math.round(dx * 1000) / 1000, dz: Math.round(dz * 1000) / 1000 };   // 3 decimals: r1 rounding bent the drawn beam by up to ~3 degrees
    if (ab.forceCrit) dmg *= this.critMul(h);   // Headshot always crits
    const abx = ab.rootS ? Object.assign({}, ab, { root: ab.rootS[0] + ab.rootS[1] * h.lvl + (fxs.warden ? .4 : 0) }) : ab;   // Binding Light: root time scales with level
    switch (ab.k) {
      case 'atarget': this.supAlly(h, ab, tgt); break;
      case 'aura': { const R = Math.min(dl, ab.rng), x = h.x + dx * R, z = h.z + dz * R, v = (ab.hps[0] + ab.hps[1] * h.lvl + ab.ap * h.ap) * this.sMul(h);
        this.auras.push({ o: h, team: h.team, until: this.t + ab.dur, r: ab.r, v, acc: 0, col: ab.col, x, z }); fx.ax = r1(x); fx.az = r1(z); fx.r = ab.r;
        this.sfx('aura', x, z, h.team, { r: ab.r, c: ab.col, dur: ab.dur, open: 1 }); break; }
      case 'bulwark': { const R = Math.min(dl, ab.rng), x = h.x + dx * R, z = h.z + dz * R, v = (ab.sh[0] + ab.sh[1] * h.lvl + ab.ap * h.ap) * this.shMul(h); fx.ax = r1(x); fx.az = r1(z); fx.r = ab.r;
        for (const a of this.heroes) if (a.team === h.team && !a.dead && hyp(a.x - x, a.z - z) <= ab.r) { this.giveShield(a, v, ab.dur); this.sfx('shield', a.x, a.z, h.team, { c: ab.col, x2: r1(a.x), z2: r1(a.z) }); }
        this.sfx('ring', x, z, h.team, { r: ab.r, c: ab.col }); break; }
      case 'dome': { const R = Math.min(dl, ab.rng), x = h.x + dx * R, z = h.z + dz * R, r = ab.r + Math.min(6, ab.rAp * h.ap / 50) + (fxs.dome ? 1.5 : 0), dur = ab.dur + ab.durLv * h.lvl + (fxs.dome ? 1.5 : 0);
        this.domes.push({ id: this.nid++, team: h.team, x, z, r, until: this.t + dur, red: ab.red, o: h, pur: new Set() }); fx.ax = r1(x); fx.az = r1(z); fx.r = r1(r); break; }
      case 'spring': { const R = Math.min(dl, ab.rng), x = h.x + dx * R, z = h.z + dz * R, ph = fxs.phoenix ? 1 : 0, r = ab.r + Math.min(4, ab.rAp * h.ap / 50) + ph * 2, T = Math.max(.3, R / ab.orb), dur = ab.dur + ph * 1.5, pw = (ph ? 1.15 : 1) * this.sMul(h);
        this.springs.push({ id: this.nid++, team: h.team, o: h, x, z, r, land: this.t + T, until: this.t + T + dur, landed: false, acc: 0, col: ab.col, burst: (ab.burst[0] + ab.burst[1] * h.lvl + ab.bap * h.ap) * pw, tick: (ab.hps[0] + ab.hps[1] * h.lvl + ab.hap * h.ap) * pw * .5 });
        fx.ax = r1(x); fx.az = r1(z); fx.r = r1(r);
        this.sfx('springorb', h.x, h.z, h.team, { x2: r1(x), z2: r1(z), T: r1(T), r: r1(r), c: ab.col }); break; }
      case 'drain': { const g = BUSHES[tgt.grove]; this.grCd[tgt.grove] = this.t + ab.treeCd * (fxs.drain ? .5 : 1);
        h.chan = { k: 'drain', i, ab, grove: tgt.grove, gx: g[0], gz: g[1], until: this.t + ab.chan, t0: this.t, ally: tgt.ally ? tgt.ally.id : 0, pt: 0 }; if (tgt.ally) this.tell(h, 'Draining the tree for ' + tgt.ally.name); h.path = []; h.chase = 0; h.dir = null; h.rc = 0; break; }
      case 'curse': { const e = tgt; e.curse = { until: this.t + ab.dur, v: Math.min(.5, ab.dd[0] + ab.dd[1] * h.lvl) }; if (!(e.slow[1] > this.t && e.slow[0] >= ab.slow[0])) e.slow = [ab.slow[0], this.t + ab.slow[1]]; this.reveal(e, h.team);
        this.sfx('curse', e.x, e.z, h.team, { c: ab.col, id: e.id, x2: r1(h.x), z2: r1(h.z) }); break; }
      case 'warp': { const R = Math.min(dl, ab.rng), wx = h.x + dx * R, wz = h.z + dz * R; fx.ax = r1(wx); fx.az = r1(wz); fx.r = ab.r;
        for (const a of this.heroes) if (a.team === h.team && !a.dead && hyp(a.x - wx, a.z - wz) <= ab.r) for (let j = 0; j < a.cd.length; j++) if (a.cd[j] > this.t && !(a === h && j === i)) a.cd[j] = Math.max(this.t, a.cd[j] - ab.cdr);
        for (const e of this.heroes) if (e.team !== h.team && !e.dead && hyp(e.x - wx, e.z - wz) <= ab.r) { if (!(e.slow[1] > this.t && e.slow[0] >= ab.slow[0])) e.slow = [ab.slow[0], this.t + ab.slow[1]]; this.reveal(e, h.team); }
        this.sfx('warp', wx, wz, h.team, { r: ab.r, c: ab.col }); break; }
      case 'line': {
        const n = ab.cnt || 1, sp = ab.spread || 0;
        for (let q = 0; q < n; q++) { const a = Math.atan2(dz, dx) + (q - (n - 1) / 2) * sp, ddx = Math.cos(a), ddz = Math.sin(a);
          this.pj.push({ id: this.nid++, team: h.team, o: h, x: h.x + ddx * 1.5, z: h.z + ddz * 1.5, dx: ddx, dz: ddz, spd: ab.spd, left: ab.rng, w: ab.w, dmg, ty: ab.ty || 'm', ab: abx, col: ab.col, hit: new Set(), c: h.ch, i, ox: h.x, oz: h.z, wait: ab.chg || 0 }); }
        break;
      }
      case 'circle': {
        const R = Math.min(dl, ab.rng); const x = h.x + dx * R, z = h.z + dz * R; fx.ax = r1(x); fx.az = r1(z); fx.r = ab.r; fx.delay = ab.delay;
        this.zn.push({ id: this.nid++, team: h.team, o: h, x, z, r: ab.r, t: ab.delay, dmg, ty: ab.ty, ab });
        if (ab.crack) this.q.push({ t: this.t + ab.delay, fn: () => this.sfx('crack', x, z, h.team, { r: ab.r, c: ab.col }) }); break;
      }
      case 'trap': {
        const R = Math.min(dl, ab.rng); const x = h.x + dx * R, z = h.z + dz * R; fx.ax = r1(x); fx.az = r1(z); fx.r = ab.r;
        if (this.traps.filter(tr => tr.o === h).length >= 3) this.traps.splice(this.traps.findIndex(tr => tr.o === h), 1);
        this.traps.push({ id: this.nid++, team: h.team, o: h, x, z, r: ab.r, arm: this.t + ab.arm, until: this.t + ab.life, dmg, ab }); break;
      }
      case 'bh': {
        const R = Math.min(dl, ab.rng); const x = h.x + dx * R, z = h.z + dz * R; fx.ax = r1(x); fx.az = r1(z); fx.r = ab.r;
        this.hitCover(x, z, ab.r, h); this.bhs.push({ id: this.nid++, team: h.team, o: h, x, z, r: ab.r, core: ab.core, t0: this.t, until: this.t + ab.life + 1.2, life: ab.life, eD: ab.dEdge[0] + ab.dEdge[1] * L + ab.ap * h.ap, cD: ab.dCore[0] + ab.dCore[1] * L + ab.ap * h.ap, pE: ab.pctE, pC: ab.pctC, acc: 0 }); break;
      }
      case 'flash': {
        let d = 0, best = 0, maxd = ab.leapy ? Math.min(ab.dist, Math.max(4, dl)) : ab.dist, leap = false; for (let q = .6; q <= maxd + 12; q += .6) { if (q > maxd && !leap) break; const gx = h.x + dx * q, gz = h.z + dz * q, c = grid[cellOf(gz) * GN + cellOf(gx)]; if (blockedAt(gx, gz) && c !== 2) break; if (c === 2) { leap = true; maxd = ab.dist + 11; } else if (q <= maxd) best = q; } d = best; fx.fx = r1(h.x); fx.fz = r1(h.z); h.x += dx * d; h.z += dz * d; h.path = []; h.chase = 0; fx.ax = r1(h.x); fx.az = r1(h.z);
        if (ab.land) { const ln = ab.land; this.applyArea(h, h.x, h.z, Object.assign({ ty: 'm' }, ln), ln.dmg[0] + ln.dmg[1] * L + (ln.ap || 0) * h.ap + (ln.ad || 0) * h.ad); if (ln.crack) this.sfx('crack', h.x, h.z, h.team, { r: ln.r, c: ab.col }); this.emit({ k: 'trg', x: r1(h.x), z: r1(h.z), r: ln.r, c: ab.col }, h.x, h.z); }
        break;
      }
      case 'vortex': { const R = Math.min(dl, ab.rng), x = h.x + dx * R, z = h.z + dz * R; fx.ax = r1(x); fx.az = r1(z); fx.r = ab.r;
        this.hitCover(x, z, ab.r, h); this.vorts.push({ id: this.nid++, team: h.team, o: h, x, z, r: ab.r, until: this.t + ab.dur, acc: 0, ab, vis: [0, 0] }); break; }
      case 'hurr': { h.hur = { i, ab, t0: this.t, acc: 0 }; h.cd[i] = this.t + .8; this.sfx('hurstart', h.x, h.z, h.team, { id: h.id, c: ab.col, r: ab.r }); break; }
      case 'cyl': { const sv = ab.sh[0] + ab.sh[1] * h.lvl + (ab.ap || 0) * h.ap + (ab.ad || 0) * h.ad; fx.r = ab.r;
        this.giveShield(h, sv, ab.dur); h.dr = { v: ab.dr, until: this.t + ab.dur };
        for (const a of this.heroes) if (a !== h && a.team === h.team && !a.dead && hyp(a.x - h.x, a.z - h.z) <= ab.r) { this.giveShield(a, sv * .5, ab.dur); a.dr = { v: ab.dr * .5, until: this.t + ab.dur }; }
        this.sfx('cyl', h.x, h.z, h.team, { id: h.id, r: ab.r, dur: ab.dur, c: ab.col }); break; }
      case 'zap': { const e = tgt; this.hitEffects(h, e, ab, dmg); h.haste = [Math.max(h.haste[1] > this.t ? h.haste[0] : 0, ab.ms), this.t + ab.dur];
        this.dots.push({ o: h, e, until: this.t + ab.dur, dps: ab.dps[0] + ab.dps[1] * L + ab.dpa * (h.ad + h.ap), acc: 0, ab });
        this.sfx('zap', h.x, h.z, h.team, { x2: r1(e.x), z2: r1(e.z), c: ab.col, id: h.id }); break; }
      case 'orb': { const u = this.t + ab.dur; h.orb = { until: u, t0: this.t }; h.inv = Math.max(h.inv, u); h.noAtk = Math.max(h.noAtk, u); h.haste = [ab.ms, u]; h.gh = true; h.path = []; h.chase = 0; h.dir = null;
        this.sfx('orb', h.x, h.z, h.team, { id: h.id, c: ab.col, on: 1 }); break; }
      case 'burst': { fx.r = ab.r; this.applyArea(h, h.x, h.z, ab, dmg); this.sfx('roar', h.x, h.z, h.team, { r: ab.r, c: ab.col }); break; }
      case 'fbuf': { const t = this.t, dur = ab.dur;
        if (ab.dr) h.dr = { v: ab.dr, until: t + dur };
        if (ab.sh) this.giveShield(h, ab.sh[0] + ab.sh[1] * h.lvl + (ab.ap || 0) * h.ap + (ab.ad || 0) * h.ad, dur);
        if (ab.cc) { h.stun = 0; h.root = 0; h.air = 0; h.kb = null; h.slow = [0, 0]; h.curse = null; h.ccImm = Math.max(h.ccImm, t + ab.cc); }
        if (ab.hot) h.hot = { until: t + dur, rate: ab.hot * h.maxhp / dur, tk: 0 };
        if (ab.big) { h.fb = { until: t + dur, adP: ab.big[0], apP: ab.big[1], ls: ab.big[2] }; h.dirty = true; }
        this.sfx('fbuf', h.x, h.z, h.team, { id: h.id, c: ab.col, big: ab.big ? 1 : 0 }); break; }
      case 'lbuf': break;   // pure self buffs are applied by lateBuff() below
      case 'hail': { const R = Math.min(dl, ab.rng), x = h.x + dx * R, z = h.z + dz * R; fx.ax = r1(x); fx.az = r1(z); fx.r = ab.r; fx.delay = ab.gap;
        for (let q = 0; q < ab.vol; q++) { this.zn.push({ id: this.nid++, team: h.team, o: h, x, z, r: ab.r, t: ab.gap * (q + 1), dmg, ty: ab.ty, ab });
          this.q.push({ t: this.t + ab.gap * (q + 1) - .05, fn: () => this.sfx('volley', x, z, h.team, { r: ab.r, c: ab.col, q }) }); }
        break; }
      case 'shield': { const sv = (ab.sh[0] + ab.sh[1] * L + (ab.ap || 0) * h.ap) * this.shRed(h); h.sh = [sv, this.t + ab.dur];
        if (ab.share) { for (const a of this.heroes) if (a !== h && a.team === h.team && !a.dead && hyp(a.x - h.x, a.z - h.z) < ab.share && !(a.sh[1] > this.t && a.sh[0] >= sv * .55)) { a.sh = [sv * .55, this.t + ab.dur]; a.dirty = true; } this.emit({ k: 'trg', x: r1(h.x), z: r1(h.z), r: ab.share, c: ab.col }, h.x, h.z); } break; }
    }
    if (ab.late) this.lateBuff(h, ab);
    this.emit(fx, h.x, h.z, h.team);
  }
  // ---------- late bloom (marksman) kit ----------
  asMul(h) { const m = h.mk || {}, t = this.t; return Math.min(3, 1 + ((h.fx && h.fx.as) || 0) + (h.role === 'late' ? .015 * (h.lvl - 1) : 0) + (m.qU > t ? m.qV : 0) + (m.sU > t ? m.sV : 0)); }
  critCh(h) { const m = h.mk || {}, t = this.t; return Math.min(1, ((h.fx && h.fx.crit) || 0) + (m.fU > t ? m.fV : 0) + (m.dU > t ? .25 : 0)); }
  critMul(h) { const m = h.mk || {}; return 1.75 + ((h.fx && h.fx.critd) || 0) + (m.dU > this.t ? .5 : 0); }
  drOf(a) { const t = this.t; return Math.min(.75, (a.dr && a.dr.until > t ? a.dr.v : 0) + (a.grit && a.grit.until > t ? .04 * a.grit.n : 0)); }   // damage reduction (Front)
  splitHit(h, e, amt, ab) { const dealt = this.dealDmg(h, e, amt / 2, 'p') + this.dealDmg(h, e, amt / 2, 'm'); if (dealt > 0 && ab.vamp) this.heal(h, dealt * ab.vamp * (e.cls === 'h' ? 1 : .33)); return dealt; }
  fdmg(h, ab) { const L = h.lvl - 1; return ab.dmg[0] + ab.dmg[1] * L + (ab.ap || 0) * h.ap + (ab.ad || 0) * h.ad; }
  zapTarget(h, ab, ax, az) {
    let best = null, bd = 1e9; for (const e of this.foes(h.team)) { if (e.kind || e.dead || e.hp <= 0 || e.alive === false) continue; if (e.cls === 'h' && !this.seen(h.team, e.x, e.z, e)) continue;
      if (hyp(e.x - h.x, e.z - h.z) > ab.rng + (e.rad || .8)) continue; const da = hyp(e.x - ax, e.z - az) - (e.cls === 'h' ? 3 : 0); if (da < bd && da < 9) { bd = da; best = e; } }
    return best;
  }
  endHur(h) { if (!h.hur) return; const hu = h.hur; h.hur = null; h.cd[hu.i] = this.t + hu.ab.cd * (1 - h.cdr); this.sfx('hurend', h.x, h.z, h.team, { id: h.id }); }
  endOrb(h) { if (!h.orb) return; const u = h.orb.until; h.orb = null; h.gh = false; if (Math.abs(h.inv - u) < .01) h.inv = 0; if (Math.abs(h.noAtk - u) < .01) h.noAtk = 0; h.haste = [0, 0]; this.sfx('orb', h.x, h.z, h.team, { id: h.id, on: 0 }); }
  base(h) { return h.role === 'mage' && CH[h.ch].n === 'Maykr' ? M2 : ROLE_BASE[h.role || 'mage'] || 0; }
  m2foes(h, x, z, r) { return this.foes(h.team).filter(e => !e.kind && e.hp > 0 && hyp(e.x - x, e.z - z) <= r + (e.rad || .8)); }
  m2fx(f, x, z, r, d, ab, more) { this.emit(Object.assign({ k: 'm2', f, x: r1(x), z: r1(z), r, d, c: ab.col, n: ab.n }, more), x, z); }
  mk2(h, ab, dmg, dx, dz, ax, az) {
    const t = this.t, mx = ab.mx, L = this.m2q || (this.m2q = []), A = this.m2a || (this.m2a = []);
    const R = Math.min(hyp(ax - h.x, az - h.z) || 1, ab.rng), cx = h.x + dx * R, cz = h.z + dz * R;
    const foes = (x, z, r) => this.m2foes(h, x, z, r), near = (x, z, r) => foes(x, z, r).sort((a, b) => hyp(a.x - x, a.z - z) - hyp(b.x - x, b.z - z))[0];
    const hurt = (e, m = 1, stun = 0, slow = 0) => { this.hitEffects(h, e, ab, dmg * m); if (stun) e.stun = Math.max(e.stun || 0, this.t + stun * (e.cls === 'h' ? 1 : .6)); if (slow) e.slow = [slow, this.t + 1]; };
    const drag = (e, x, z, s) => { const l = hyp(x - e.x, z - e.z) || 1; s = s > 0 ? Math.min(s, l) : s; e.x += (x - e.x) / l * s; e.z += (z - e.z) / l * s; if (e.path) e.path = []; };
    const fx = (f, x, z, r, d, more) => this.m2fx(f, x, z, r, d, ab, more);
    const run = (dur, every, fn, end) => A.push({ next: t, until: t + dur, every, fn, end });
    const hit = (delay, x, z, r, o = {}) => L.push({ at: t + delay, h, ab, x, z, r, o, dmg: dmg * (o.m || 1) });
    if (mx === 'orb') { fx('orb', cx, cz, ab.r, 20); L.push({ at: t + 1, h, ab, x: cx, z: cz, r: ab.r, dmg, every: 1, until: t + 20.1, o: { slow: 30 } }); }
    else if (mx === 'mist') for (let i = 0; i < 9; i++) { const q = 3 + i * 2.8, s = (Math.random() - .5) * q * .55, x = h.x + dx * q - dz * s, z = h.z + dz * q + dx * s, w = i * .12; fx('mist', x, z, 4, 5 + w, { w }); L.push({ at: t + w, h, ab, x, z, r: 4, mist: 1, dmg, every: .5, until: t + 5 + w }); }
    else if (mx === 'echo') { const ox = h.x, oz = h.z; let ex, ez; fx('echo', ox, oz, 2.5, 2);
      for (let q = Math.min(ab.dist, hyp(ax - ox, az - oz) || ab.dist); q > 0; q -= .5) if (!blockedAt(ox + dx * q, oz + dz * q)) { h.x = ox + dx * q; h.z = oz + dz * q; break; }   // blink to the aimed spot
      h.path = []; ex = h.x; ez = h.z; const vx = ex - ox, vz = ez - oz, l2 = vx * vx + vz * vz || 1;
      for (const e of foes((ox + ex) / 2, (oz + ez) / 2, Math.sqrt(l2) / 2 + 3)) { const k = clamp(((e.x - ox) * vx + (e.z - oz) * vz) / l2, 0, 1); if (hyp(e.x - ox - vx * k, e.z - oz - vz * k) < 3) hurt(e, 1, 1); }
      fx('tie', ox, oz, 0, .5, { tx: r1(ex), tz: r1(ez) }); fx('hit', ex, ez, 3, .6); }
    else if (mx === 'bloom') { fx('bloom', cx, cz, ab.r, 2.4); let n = 0; run(2.3, .6, () => { if (!n++) return; const R2 = ab.r * n / 4; fx('hit', cx, cz, R2, .6); for (const e of foes(cx, cz, R2)) hurt(e, n === 4 ? 1 : .5, n === 4 ? .8 : 0, 30); }); }
    else if (mx === 'sing') { fx('void', cx, cz, ab.r, 1.8); run(1.6, .1, () => { for (const e of foes(cx, cz, ab.r)) drag(e, cx, cz, .55); }, () => { fx('hit', cx, cz, 6, .8); for (const e of foes(cx, cz, 5)) hurt(e, 1.2, 1); }); }
    else if (mx === 'serpent') { let x = h.x + dx * 2, z = h.z + dz * 2, a = Math.atan2(dz, dx), k = 0; const bit = new Map();
      run(5, .1, () => { const e = near(x, z, 16); if (e) { let d = Math.atan2(e.z - z, e.x - x) - a; d = Math.atan2(Math.sin(d), Math.cos(d)); a += clamp(d, -.35, .35); }
        const w = a + Math.sin(++k * .55) * .6; x += Math.cos(w) * 1.3; z += Math.sin(w) * 1.3; fx('serp', x, z, 1.5, .8);
        for (const q of foes(x, z, 1.8)) if (!(bit.get(q) > this.t)) { bit.set(q, this.t + 1.2); hurt(q, 1, .4); fx('hit', q.x, q.z, 2, .5); } }); }
    else if (mx === 'twin') { fx('twin', cx, cz, 2, 6); run(6, .8, () => { const e = near(cx, cz, 14); if (e) { fx('zap', cx, cz, 0, .3, { tx: r1(e.x), tz: r1(e.z) }); hurt(e); } }); }
    else if (mx === 'lift') { fx('lift', cx, cz, ab.r, 1.7); let up = []; run(1.5, 9, () => { up = foes(cx, cz, ab.r); for (const e of up) hurt(e, .2, 1.6); }, () => { fx('hit', cx, cz, ab.r, .8); for (const e of up) if (e.hp > 0) hurt(e, 1, .4, 40); }); }
    else if (mx === 'moons') { fx('moons', h.x, h.z, 5.5, 8); let k = 0; const cool = new Map(); run(8, .1, () => { if (h.dead) return false; k += .1;
        for (let i = 0; i < 3; i++) { const a = k * 2.4 + i * 2.094, x = h.x + Math.cos(a) * 5.5, z = h.z + Math.sin(a) * 5.5; for (const e of foes(x, z, 1.6)) if (!(cool.get(e) > this.t)) { cool.set(e, this.t + 1); hurt(e, 1, 0, 40); fx('hit', e.x, e.z, 1.8, .4); } } }); }
    else if (mx === 'halo') { fx('hit', h.x, h.z, ab.r, .7); for (const e of foes(h.x, h.z, ab.r)) { hurt(e, 1, .9); drag(e, h.x, h.z, -4.5); } }
    else if (mx === 'beam') { const a0 = Math.atan2(dz, dx), seen = new Set(); let k = 0; fx('beam', h.x, h.z, ab.rng, 1.2, { a: a0 });
      run(1.2, .1, () => { const a = a0 - .7 + 1.4 * Math.min(1, k++ / 11), c = Math.cos(a), s = Math.sin(a); for (const e of foes(h.x, h.z, ab.rng)) { const q = (e.x - h.x) * c + (e.z - h.z) * s; if (q > 0 && !seen.has(e) && Math.abs((e.x - h.x) * s - (e.z - h.z) * c) < 2.6) { seen.add(e); hurt(e); fx('hit', e.x, e.z, 2, .4); } } }); }
    else if (mx === 'judge') { fx('eclipse', cx, cz, ab.r, 2.6); fx('tel', cx, cz, ab.r, 1.8); hit(1.8, cx, cz, ab.r, { stun: 1.5 }); }
  }
  tickM2() {
    const t = this.t;
    if (this.m2a) this.m2a = this.m2a.filter(a => { if (t >= a.until) { a.end && a.end(); return false; } if (t >= a.next) { a.next += a.every; return a.fn() !== false; } return true; });
    const L = this.m2q; if (!L || !L.length) return;
    this.m2q = L.filter(q => {
      if (t < q.at) return true; const h = q.h;
      if (q.mist) { for (const e of this.m2foes(h, q.x, q.z, q.r)) e.m2burn = { h, ab: q.ab, dmg: q.dmg, until: t + 5, next: e.m2burn && e.m2burn.until > t ? e.m2burn.next : t }; (this.m2lit || (this.m2lit = new Set())); for (const e of this.m2foes(h, q.x, q.z, q.r)) this.m2lit.add(e); }
      else {
        if (!q.every) this.m2fx('hit', q.x, q.z, q.r, .7, q.ab);
        for (const e of this.m2foes(h, q.x, q.z, q.r)) {
          if (q.o.once !== undefined) { const k = 'o' + q.o.once; if (e[k]) continue; e[k] = 1; }
          if (q.every) this.m2fx('zap', q.x, q.z, 0, .25, q.ab, { tx: r1(e.x), tz: r1(e.z) });
          this.hitEffects(h, e, q.ab, q.dmg);
          if (q.o.stun) e.stun = Math.max(e.stun || 0, t + q.o.stun * (e.cls === 'h' ? 1 : .6));
          if (q.o.slow) e.slow = [q.o.slow, t + 1.2];
          if (q.o.pull && e.cls !== 'b') { const l = hyp(q.x - e.x, q.z - e.z) || 1, s = q.o.pull > 0 ? Math.min(q.o.pull, l) : q.o.pull, nx = e.x + (q.x - e.x) / l * s, nz = e.z + (q.z - e.z) / l * s; e.x = nx; e.z = nz; if (e.path) e.path = []; }
        }
      }
      if (q.every && t < q.until) { q.at += q.every; return q.at <= q.until; }
      return false;
    });
  }
  tickBurn() {   // scorch keeps going for 5s after leaving the mist
    for (const e of this.m2lit || []) { const b = e.m2burn; if (!b || e.hp <= 0 || e.dead || this.t > b.until) { this.m2lit.delete(e); continue; }
      if (this.t >= b.next) { b.next = this.t + 1; this.hitEffects(b.h, e, b.ab, b.dmg); this.m2fx('wisp', e.x, e.z, 1.6, 1.2, b.ab); } }
  }
  tickFront(h, dt) {
    const t = this.t;
    if (h.orb) { if (h.orb.until <= t) this.endOrb(h); else h.gh = true; }
    if (h.fb && h.fb.until <= t) { h.fb = null; h.dirty = true; }
    if (h.hot) { if (h.hot.until <= t) h.hot = null; else { h.hot.tk += dt; if (h.hot.tk >= .5) { this.heal(h, h.hot.rate * h.hot.tk); h.hot.tk = 0; } } }
    if (h.hur) {
      const ab = h.hur.ab; h.mp -= ab.drain * dt; if (h.mp <= 0) { h.mp = 0; this.endHur(h); return; }
      h.hur.acc += dt; if (h.hur.acc >= .25) { const tk = h.hur.acc; h.hur.acc = 0; const amt = this.fdmg(h, ab) * tk;
        for (const e of this.foes(h.team)) { if (e.kind || e.dead || e.hp <= 0 || e.alive === false) continue; if (hyp(e.x - h.x, e.z - h.z) > ab.r + (e.rad || .8)) continue; this.splitHit(h, e, amt, ab); } }
    }
  }
  lsRate(h) { const m = h.mk || {}, t = this.t, lo = (h.role === 'late' || h.role === 'front') && h.hp < h.maxhp * .5 ? LOW_LS : 1; return ((h.fx && h.fx.lvamp) || 0) * lo +   // marksmen: lifesteal from items is +40% stronger below 50% HP
      (m.lU > t ? m.lV : 0) + (m.pU > t ? .30 : 0) + (h.fb && h.fb.until > t ? h.fb.ls : 0); }
  lsHeal(h, v) {   // lifesteal heal; Crimson Pact turns overheal into a shield
    if (v <= 0) return; const m = h.mk || {};
    const pact = m.pU > this.t, itemShield = !pact && h.fx && h.fx.ovsh;   // Crimson Pact: up to 25% max HP; lifesteal items (Bloodletter Fang / Crimson Fletching): up to 10%
    if (pact || itemShield) { const over = v - (h.maxhp - h.hp); if (over > 0) { const cap = h.maxhp * (pact ? .25 : .10), cur = h.sh[1] > this.t ? h.sh[0] : 0; h.sh = [Math.min(cap, cur + over * this.shRed(h)), this.t + 3]; } }
    this.heal(h, v);
  }
  onCrit(h) {   // Deadeye (ult) and Deadeye's Monocle: crits shave cooldowns
    const m = h.mk || {}, fx = h.fx || {}, cut = (m.dU > this.t ? 1 : 0) + (fx.dead ? .5 : 0); if (cut <= 0 || this.t - (h.dT || 0) < .3) return; h.dT = this.t;
    for (let j = 0; j < h.cd.length; j++) if (h.cd[j] > this.t) h.cd[j] = Math.max(this.t, h.cd[j] - cut);
  }
  lateBuff(h, ab) {
    const m = h.mk || (h.mk = {}), t = this.t, lv = h.lvl, u = t + (ab.dur || 0);
    switch (ab.late) {
      case 'quick': m.qU = u; m.qV = ab.as[0] + ab.as[1] * lv; break;
      case 'multi': m.mU = u; m.mV = Math.min(1, ab.multi[0] + ab.multi[1] * lv); break;
      case 'storm': m.sU = u; m.sV = ab.as[0] + ab.as[1] * lv; h.haste = [ab.ms, u]; break;
      case 'focus': m.fU = u; m.fV = ab.crit[0] + ab.crit[1] * lv; break;
      case 'dead': m.dU = u; break;
      case 'thirst': m.lU = u; m.lV = ab.ls[0] + ab.ls[1] * lv; break;
      case 'pact': m.pU = u; break;
      case 'sunder': m.shU = u; break;
      default: return;
    }
    this.sfx('buff', h.x, h.z, h.team, { c: ab.col, id: h.id, n: ab.n });
  }
  // ---------- support kit ----------
  sfx(f, x, z, team, o) { this.emit(Object.assign({ k: 'sup', f, x: r1(x), z: r1(z) }, o), x, z, team); }
  shRed(a) { return a.sb && a.sb.until > this.t ? 1 - a.sb.v : 1; }                                    // Shield Break: shields received
  sMul(h) { return 1 + ((h.fx && h.fx.hpw) || 0); }                                                   // heal power
  shMul(h) { return 1 + ((h.fx && h.fx.hpw) || 0) + ((h.fx && h.fx.shpw) || 0); }                     // shield power
  tell(h, s) { if (h.p) this.to(h.p, { t: 'ev', k: 'msg', s }); }
  giveShield(a, v, dur, brk) {
    const t = this.t, cur = a.sh[1] > t ? a.sh[0] : 0; v *= this.shRed(a);
    if (v >= cur) { a.sh = [v, t + dur]; a.shBrk = brk ? { sh: a.sh, ms: brk.ms, dur: brk.dur } : null; } else a.sh[1] = Math.max(a.sh[1], t + dur);
  }
  // returns the target (hero / grove) or null (after telling the caster why)
  supTarget(h, ab, ax, az) {
    const t = this.t, rng = ab.rng || 20;
    if (ab.k === 'drain') {
      // 1) the tree: aimed tree (within 7m of the aim point) else the nearest standing tree, up to ab.grove (30m) away
      const aimed = hyp(ax - h.x, az - h.z) > 2.5; let best = -1, bs = 1e9, wait = 0;
      for (const j of TREE_IDX) {
        const b = BUSHES[j]; if (this.deadB.has(b)) continue;
        const d = hyp(h.x - b[0], h.z - b[1]) - b[2] * .5; if (d > ab.grove) continue;
        if ((this.grCd[j] || 0) > t) { wait = Math.max(wait, this.grCd[j] - t); continue; }
        const da = hyp(ax - b[0], az - b[1]) - b[2] * .5, sc = aimed && da < 7 ? da - 100 : d;     // a tree under the aim wins, otherwise the nearest to you
        if (sc < bs) { bs = sc; best = j; }
      }
      if (best < 0) { this.tell(h, wait > 0 ? 'That tree was drained recently (' + Math.ceil(wait) + 's).' : 'No tree within ' + ab.grove + 'm to drain.'); return null; }
      // 2) the ally who gets the heal: an ally under the aim point (not yourself) within the link range, otherwise you
      let ally = null, bd = 9;
      if (aimed) for (const a of this.heroes) if (a.team === h.team && a !== h && !a.dead && hyp(a.x - h.x, a.z - h.z) <= ab.link) { const d = hyp(a.x - ax, a.z - az); if (d < bd && d < hyp(h.x - ax, h.z - az)) { bd = d; ally = a; } }
      return { grove: best, ally };
    }
    const pick = (list, maxAim) => { let b = null, bd = maxAim; for (const a of list) { const d = hyp(a.x - ax, a.z - az); if (d < bd) { bd = d; b = a; } } return b; };
    if (ab.k === 'curse') {
      const e = pick(this.heroes.filter(q => q.team !== h.team && !q.dead && hyp(q.x - h.x, q.z - h.z) <= rng + 1 && this.seen(h.team, q.x, q.z, q)), 9);
      if (!e) this.tell(h, 'Aim at an enemy champion in range.'); return e;
    }
    const pull = ab.eff === 'pull', pool = this.heroes.filter(q => q.team === h.team && !q.dead && !(pull && q === h) && hyp(q.x - h.x, q.z - h.z) <= rng + .5);
    let a = pick(pool, 9);
    if (!a && !pull) a = h;                          // nothing aimed: heal / shield / protect yourself
    if (!a) this.tell(h, 'Aim at an ally.'); return a;
  }
  supAlly(h, ab, a) {
    const t = this.t, fxs = h.fx || {};
    if (ab.eff === 'heal') {
      let v = ab.heal[0] + ab.heal[1] * h.lvl + ab.ap * h.ap; if (a.hp < a.maxhp * ab.low) v *= 1 + ab.lowBonus;
      if (ab.purify) this.purify(a); this.heal(a, v * this.sMul(h), h); this.sfx('heal', h.x, h.z, h.team, { x2: r1(a.x), z2: r1(a.z), c: ab.col, low: a.hp < a.maxhp * .5 ? 1 : 0 });
    } else if (ab.eff === 'shield') {
      this.giveShield(a, (ab.sh[0] + ab.sh[1] * h.lvl + ab.ap * h.ap) * this.shMul(h), ab.dur, ab.brk);
      this.sfx('shield', h.x, h.z, h.team, { x2: r1(a.x), z2: r1(a.z), c: ab.col });
    } else if (ab.eff === 'pull') {
      this.sfx('pull', a.x, a.z, h.team, { x2: r1(h.x), z2: r1(h.z), c: ab.col });
      if (a.chan) this.breakChan(a);
      let ang = Math.atan2(a.z - h.z, a.x - h.x), px = h.x + Math.cos(ang) * 2.4, pz = h.z + Math.sin(ang) * 2.4;
      if (blockedAt(px, pz)) { ang += Math.PI; px = h.x + Math.cos(ang) * 2.4; pz = h.z + Math.sin(ang) * 2.4; if (blockedAt(px, pz)) { px = h.x; pz = h.z; } }
      a.x = px; a.z = pz; a.path = []; a.chase = 0; a.dir = null; a.dash = null; a.kb = null; a.rc = 0; a.stun = 0; a.root = 0; a.air = 0; a.slow = [0, 0];       // pulled + CLEANSED
      this.sfx('pull', a.x, a.z, h.team, { x2: r1(h.x), z2: r1(h.z), c: ab.col, done: 1 });
    } else if (ab.eff === 'invuln') {
      a.inv = t + ab.dur; a.noAtk = t + ab.dur; a.chase = 0; if (a.chan) this.breakChan(a);
      this.sfx('inv', a.x, a.z, h.team, { c: ab.col, id: a.id, x2: r1(h.x), z2: r1(h.z) });
    }
  }
  // 35% HP triggers. Lifeline Reliquary: the low champion (self or ally within 35m of the wearer) gets +200 shield for 30s, 60s cooldown per item.
  // Lastlight Longbow: the wearer gets +40 MR and a shield for 30s, 90s cooldown.
  lowHp(a) {
    const t = this.t;
    for (const w of this.heroes) {
      if (w.dead || w.team !== a.team || !w.fx) continue;
      if (w.fx.aid && t >= (w.aidT || 0) && (w === a || hyp(w.x - a.x, w.z - a.z) <= 35)) {
        w.aidT = t + 60; const cur = a.sh[1] > t ? a.sh[0] : 0; a.sh = [cur + 200 * this.shRed(a), t + 30]; a.shBrk = null;
        this.emit({ k: 'ifx', f: 'aid', id: a.id, x: r1(a.x), z: r1(a.z) }, a.x, a.z);
      }
    }
    const f = a.fx;
    if (f && f.arcward && t >= (a.wardT2 || 0)) {
      a.wardT2 = t + 90; a.mrBuf = { v: 40, until: t + 30 }; const cur = a.sh[1] > t ? a.sh[0] : 0; a.sh = [cur + (150 + a.ap * .6) * this.shRed(a), t + 30]; a.shBrk = null;
      this.emit({ k: 'ifx', f: 'last', id: a.id, x: r1(a.x), z: r1(a.z) }, a.x, a.z);
    }
    if (f && f.last && t >= (a.lastT || 0)) {
      a.lastT = t + 90; a.mrBuf = { v: 40, until: t + 30 }; const cur = a.sh[1] > t ? a.sh[0] : 0; a.sh = [cur + (150 + a.ad * 1.0) * this.shRed(a), t + 30]; a.shBrk = null;
      this.emit({ k: 'ifx', f: 'last', id: a.id, x: r1(a.x), z: r1(a.z) }, a.x, a.z);
    }
  }
  // PURIFY: strip every debuff / crowd control / wound and block new ones for 3s
  purify(a) {
    if (!a || a.dead) return; const t = this.t;
    if (a.chan && (a.stun > t || a.kb || a.air > t)) this.breakChan(a);
    a.stun = 0; a.root = 0; a.air = 0; a.kb = null; a.slow = [0, 0]; a.bn = null; a.curse = null; a.melt = null; a.ccImm = t + PURIFY_DUR;
    const hadW = (a.gw && a.gw.until > t) || (a.sb && a.sb.until > t); a.gw = null; a.sb = null; a.woundImm = t + PURIFY_DUR;   // PURIFY: cleanse Heal Cut + Shield Cut and block them
    this.sfx('purify', a.x, a.z, a.team, { id: a.id, c: 0xffffff, w: hadW ? 1 : 0 });
  }
  redirectDrain(h, ax, az) {
    const c = h.chan, ab = c.ab; let best = null, bd = 9;
    for (const a of this.heroes) if (a.team === h.team && a !== h && !a.dead && hyp(a.x - h.x, a.z - h.z) <= ab.link) { const d = hyp(a.x - ax, a.z - az); if (d < bd) { bd = d; best = a; } }
    if (!best) { this.tell(h, 'Aim at an ally within ' + ab.link + 'm to channel to them.'); return; }
    c.ally = best.id; this.tell(h, 'Channeling to ' + best.name);
  }
  breakChan(h) {
    const c = h.chan; if (!c) return; h.chan = null;
    this.sfx('cancel', h.x, h.z, h.team, { c: 0xff6a6a }); this.tell(h, c.ab.n + ' interrupted!');
  }
  tickChan(h, dt) {
    const c = h.chan, t = this.t, ab = c.ab; c.pt -= dt;
    if (c.k === 'drain') {
      let tg = h; if (c.ally) { const a = this.byId(c.ally); if (a && !a.dead && hyp(a.x - h.x, a.z - h.z) <= ab.link + 4) tg = a; else c.ally = 0; }
      if (c.pt <= 0) { c.pt = .45; this.sfx('drain', c.gx, c.gz, h.team, { x2: r1(tg.x), z2: r1(tg.z), c: ab.col, who: tg === h ? 0 : 1 }); }
      if (t >= c.until) {
        h.chan = null; const fxs = h.fx || {};
        let v = (ab.miss * (h.maxhp - h.hp) + ab.heal[1] * h.lvl + ab.ap * h.ap) * this.sMul(h) * (fxs.drain ? 1.3 : 1); if (tg !== h) v *= 1 + ab.ally;
        if (ab.purify) this.purify(tg); this.heal(tg, v, h); this.sfx('drainend', tg.x, tg.z, h.team, { c: ab.col, x2: r1(c.gx), z2: r1(c.gz) });
        this.fellTree(c.grove);   // the drained tree falls (it regrows after TREE_REGROW seconds)
      }
    }
  }
  tickSup(dt) {
    const t = this.t;
    for (let i = this.auras.length - 1; i >= 0; i--) {
      const a = this.auras[i]; if (t >= a.until) { this.auras.splice(i, 1); continue; }
      a.acc += dt; if (a.acc >= 1) { a.acc -= 1; for (const e of this.heroes) if (e.team === a.team && !e.dead && hyp(e.x - a.x, e.z - a.z) <= a.r) this.heal(e, a.v, a.o); this.sfx('aura', a.x, a.z, a.team, { r: a.r, c: a.col }); }
    }
    for (let i = this.domes.length - 1; i >= 0; i--) {
      const d = this.domes[i]; if (t >= d.until) { this.domes.splice(i, 1); continue; }
      for (const e of this.heroes) if (e.team === d.team && !e.dead && !d.pur.has(e.id) && hyp(e.x - d.x, e.z - d.z) <= d.r) { d.pur.add(e.id); this.purify(e); }   // PURIFY on entering the dome
    }
    for (let i = this.springs.length - 1; i >= 0; i--) {
      const sp = this.springs[i];
      if (!sp.landed) {
        if (t < sp.land) continue;
        sp.landed = true; this.sfx('springland', sp.x, sp.z, sp.team, { r: sp.r, dur: r1(sp.until - sp.land), c: sp.col });
        for (const e of this.heroes) if (e.team === sp.team && !e.dead && hyp(e.x - sp.x, e.z - sp.z) <= sp.r) { this.purify(e); this.heal(e, sp.burst, sp.o); }
        continue;
      }
      if (t >= sp.until) { this.springs.splice(i, 1); continue; }
      sp.acc += dt; if (sp.acc >= .5) { sp.acc -= .5; for (const e of this.heroes) if (e.team === sp.team && !e.dead && hyp(e.x - sp.x, e.z - sp.z) <= sp.r) this.heal(e, sp.tick, sp.o); }
    }
  }
  knock(e, ox, oz, dist) { let dx = e.x - ox, dz = e.z - oz; const l = hyp(dx, dz) || 1; dx /= l; dz /= l; if (e.kind) return; e.kb = { dx, dz, left: dist }; if (e.cls === 'h') { e.path = []; e.dash = null; } }
  stepKb(u, dt) { const k = u.kb, st = Math.min(k.left, 32 * dt); const ok = stepMove(u, k.dx, k.dz, st); k.left -= st; if (k.left <= .01 || !ok) u.kb = null; }
  heal(a, v, by) {
    const raw = v; if (a.gw && a.gw.until > this.t) v *= 1 - a.gw.v;
    if (by && by.fx && by.fx.hshield && a.cls === 'h' && by.team === a.team && raw > 0) {   // Aegisbloom Censer: BLOOM SHIELD - healed allies gain a shield from the FULL heal (ignores Heal Cut)
      const cur = a.sh[1] > this.t ? a.sh[0] : 0; a.sh = [Math.min(by.fx.hshield * 400, cur + raw * by.fx.hshield * this.shRed(a)), this.t + 4];
    }
    v = Math.min(v, a.maxhp - a.hp); if (v <= 0) return; a.hp += v; { const hr = by && by.cls === 'h' ? by : a; if (hr.cls === 'h') hr.healed = (hr.healed || 0) + v; } this.emit({ k: 'hl', id: a.id, v: Math.round(v), x: r1(a.x), z: r1(a.z) }, a.x, a.z, a.team); }
  applyArea(h, x, z, ab, dmg) {
    if (!ab.dmg) return;
    this.hitCover(x, z, ab.r, h);
    for (const e of this.foes(h.team)) if (e.kind ? hyp(e.x - x, e.z - z) < ab.r + e.r : hyp(e.x - x, e.z - z) < ab.r + (e.rad || .8)) this.hitEffects(h, e, ab, dmg, { ox: x, oz: z });
  }
  hitEffects(h, e, ab, dmg, o = {}) {
    if (e.x != null) this.hitCover(e.x, e.z, 0, h);   // the target stands in a tree -> the tree is hit too
    const t = this.t, fx = h.fx || {}; let d = dmg, tag = null;
    if (e.maxhp && fx.exec && e.hp / e.maxhp < .35 && d > 0) { d *= 1 + fx.exec; tag = 'exec'; }
    if (fx.combo && d > 0 && ((e.stun || 0) > t || (e.slow && e.slow[1] > t) || (e.root || 0) > t)) { d *= 1 + fx.combo; tag = 'combo'; }
    const hero0 = e.cls === 'h', tags = [];
    if (d > 0 && fx.cull && hero0 && e.maxhp && t > (e.cullT || 0)) { d += e.maxhp * fx.cull; e.cullT = t + 4; tags.push('cull'); }                                   // Executioner Sigil: CULL
    if (d > 0 && fx.voidt && e.sh && e.sh[0] > 0 && e.sh[1] > t) { d += e.sh[0] * fx.voidt; e.sh = [0, 0]; tags.push('voidt'); }                                       // Void Prism: VOID TOUCH
    const dealt = d > 0 ? (ab.split ? this.dealDmg(h, e, d / 2, 'p') + this.dealDmg(h, e, d / 2, 'm') : this.dealDmg(h, e, d, ab.ty || 'm')) : 0;   // split = half physical, half magic
    if (dealt > 0 && ab.vamp) { this.heal(h, dealt * ab.vamp * (e.cls === 'h' ? 1 : .33)); }
    if (dealt > 0 && h.role === 'front' && e.cls === 'h' && t - (h.uhT || 0) >= .33) { h.uhT = t; this.heal(h, h.maxhp * .015); }   // FRONT passive UNBREAKABLE HEAL: spell hits on champions heal 1.5% max HP (max 3x per second; cut by Heal Cut)
    if (dealt > 0 && h.role === 'front' && e.cls === 'h' && t - (h.gritT || 0) > .5) { h.gritT = t; const n = h.grit && h.grit.until > t ? h.grit.n : 0; h.grit = { n: Math.min(5, n + 1), until: t + 6 }; }   // GRIT
    if (dealt > 0 && h.role === 'mage' && hero0 && t - (h.arcT || 0) > .4) { h.arcT = t; const n = h.arc && h.arc.until > t ? h.arc.n : 0; h.arc = { n: Math.min(5, n + 1), until: t + 5 }; h.mp = Math.min(h.maxmp, h.mp + h.maxmp * .02); }   // MAGE passive ARCANE SURGE: +3% spell damage per stack (max 5), refunds 2% mana
    if (dealt > 0) for (const tg of tags) this.emit({ k: 'ifx', f: tg, id: e.id, x: r1(e.x), z: r1(e.z) }, e.x, e.z);
    if (dealt > 0 && ab.lsAll) { this.lsHeal(h, dealt * (hero0 ? 1 : .33)); this.sfx('siphon', e.x, e.z, h.team, { x2: r1(h.x), z2: r1(h.z) }); }   // Siphon Shot
    if (dealt > 0 && fx.sshield && hero0) { const cur = h.sh[1] > t ? h.sh[0] : 0; h.sh = [Math.min(250, cur + dealt * fx.sshield * this.shRed(h)), t + 3]; this.emit({ k: 'ifx', f: 'sshield', id: h.id, x: r1(h.x), z: r1(h.z) }, h.x, h.z); }   // Soulreaper Scythe: SOUL SHIELD
    if (dealt > 0 && fx.melt && !e.kind) { const was = e.melt && e.melt[1] > t; e.melt = [fx.melt, t + 4]; if (!was && hero0) this.emit({ k: 'ifx', f: 'melt', id: e.id, x: r1(e.x), z: r1(e.z) }, e.x, e.z); }   // Inferno Brand: MELT
    if (dealt > 0 && fx.chain && hero0 && t > (h.chT || 0)) {                                                                                                          // Tempest Core: CHAIN LIGHTNING
      let best = null, bd = 14; for (const f of this.foes(h.team)) { if (f === e || f.kind || f.hp <= 0 || f.dead) continue; const dd = hyp(f.x - e.x, f.z - e.z); if (dd < bd) { bd = dd; best = f; } }
      if (best) { h.chT = t + 1.5; this.dealDmg(h, best, 40 + h.ap * fx.chain, 'm', { noref: 1 }); this.emit({ k: 'ifx', f: 'chain', id: best.id, x: r1(best.x), z: r1(best.z) }, best.x, best.z); }
    }
    if (tag && dealt > 0) this.emit({ k: 'ifx', f: tag, id: e.id, x: r1(e.x), z: r1(e.z) }, e.x, e.z);
    if (dealt > 0 && fx.vamp) { this.heal(h, dealt * fx.vamp * (h.role === 'front' && h.hp < h.maxhp * .5 ? 1.5 : 1) * (e.cls === 'h' ? 1 : .33)); this.emit({ k: 'ifx', f: 'vamp', id: h.id, x: r1(h.x), z: r1(h.z) }, h.x, h.z); }
    if (e.hp <= 0 || e.dead) return;
    const hero = e.cls === 'h';
    if (ab.slow && hero) e.slow = [ab.slow[0], t + ab.slow[1]];
    if (fx.chill && hero && !(e.slow && e.slow[1] > t && e.slow[0] >= 20)) { e.slow = [20, t + 1.5]; this.emit({ k: 'ifx', f: 'chill', id: e.id, x: r1(e.x), z: r1(e.z) }, e.x, e.z); }
    if (ab.stun) e.stun = Math.max(e.stun || 0, t + (hero ? ab.stun : ab.stun * .6));
    if (ab.root) { e.root = Math.max(e.root || 0, t + ab.root); }
    if (ab.air) { e.stun = Math.max(e.stun || 0, t + (hero ? ab.air : ab.air * .6)); if (hero) { e.air = Math.max(e.air || 0, t + ab.air); e.path = []; e.dash = null; e.kb = null; if (e.chan) this.breakChan(e); } }   // airborne
    if (ab.cur && hero) e.curse = { until: t + ab.cur[1], v: ab.cur[0] };
    if (ab.pullTo && !e.kind && !e.dash) { const l = hyp(h.x - e.x, h.z - e.z); if (l > 3.2) { e.kb = { dx: (h.x - e.x) / l, dz: (h.z - e.z) / l, left: l - 2.6 }; if (hero) { e.path = []; e.dash = null; } this.sfx('hook', h.x, h.z, h.team, { x2: r1(e.x), z2: r1(e.z), c: ab.col }); } }   // Chain Hook
    if (fx.freeze && hero && e.slow && e.slow[1] > t && t > (e.frzT || 0)) { e.root = Math.max(e.root || 0, t + fx.freeze); e.frzT = t + 8; this.emit({ k: 'ifx', f: 'freeze', id: e.id, x: r1(e.x), z: r1(e.z) }, e.x, e.z); }   // Glacial Crown: DEEP FREEZE
    if (fx.burn && d > 0) { e.bn = [fx.burn + h.ap * .03, t + 3, h, 0]; this.emit({ k: 'ifx', f: 'burn', id: e.id, x: r1(e.x), z: r1(e.z) }, e.x, e.z); }
    if (ab.kb) this.knock(e, o.ox != null ? o.ox : h.x, o.oz != null ? o.oz : h.z, ab.kb);
  }
  // ---------- minions ----------
  spawnWave() {
    this.wave++; const w = this.wave, cannon = w % 3 === 0;
    for (const team of [0, 1]) for (const ln of LNAMES) {
      const list = [0, 0, 0, 1, 1, 1]; if (cannon) list.splice(3, 0, 2);
      const sup = this.blds.some(b => b.team === 1 - team && b.kind === 'i' && b.lane === ln && !b.alive); if (sup) list.push(3);
      list.forEach((kd, i) => this.spawnQ.push({ t: this.t + i * .7, team, ln, kd }));
    }
    if (w === 1) this.ann('minions');
  }
  mkMinion(team, ln, kd) {
    const path = LANES[ln].map(p => p.slice()); if (team) path.reverse();
    const sc = 1 + this.wave * .03, bb = 1, hp = [480, 300, 830, 1050][kd] * sc * bb;
    const m = { id: this.nid++, cls: 'm', kd, team, ln, path, wp: 1, x: path[0][0] + rnd(-2, 2), z: path[0][1] + rnd(-2, 2), hp, maxhp: hp, dmg: [14, 22, 42, 55][kd] * sc * bb, range: [2.6, 10, 11, 4][kd], ar: [8, 0, 14, 25][kd] + this.wave * .5, mr: [0, 0, 0, 20][kd], spd: 5.2, atkT: 0, tg: 0, f: 0, rad: .9 + (kd >= 2 ? .5 : 0), stun: 0 };
    this.minions.push(m);
  }
  // ---------- jungle ----------
  spawnCamp(c) {
    if (c.kind === 'drovalt') this.ann('drovalt_up');   // voice line: "Drovalt stirs... brace yourself"
    c.mons = []; for (const [type, ox, oz] of CAMP_COMP[c.kind]) {
      const d = MON[type], hpS = 1 + this.t / 1800;
      const m = { id: this.nid++, cls: 'j', type, camp: c, x: c.x + ox, z: c.z + oz, hx: c.x + ox, hz: c.z + oz, hp: d[0] * hpS, maxhp: d[0] * hpS, dmg: d[1], range: d[2] + (c.kind === 'drovalt' ? 3 : 0), rate: d[3], rad: d[4], spd: d[5], ar: c.kind === 'drovalt' ? 60 : 20, mr: c.kind === 'drovalt' ? 60 : 20, atkT: 0, tg: 0, f: Math.random() * 6, stun: 0, aggro: 0, back: false };
      c.mons.push(m); this.mons.push(m);
    }
  }
  // ---------- main tick ----------
  tick(dt) {
        this.tk++; this.clk += dt; if (this.phase === 'end') return;   // match is over: everything is paused until the players go back Home
    if (this.phase === 'lobby') { this.pre -= dt; if (this.pre <= 0) { this.phase = 'play'; this.ann('start'); } for (const h of this.heroes) { if (!h.bot) this.tickHero(h, dt); else if (!h.dead) this.regenBase(h, dt); } return; }
    this.t += dt; const t = this.t;
    this.prepVision();
    this.goldT += dt; if (this.goldT >= 1) { this.goldT -= 1; for (const h of this.heroes) if (!h.dead) h.gold += 2.2; }
    if (t >= this.nextWave) { this.nextWave += 30; this.spawnWave(); }
    for (let i = this.spawnQ.length - 1; i >= 0; i--) if (this.spawnQ[i].t <= t) { const s = this.spawnQ.splice(i, 1)[0]; this.mkMinion(s.team, s.ln, s.kd); }
    for (const c of this.camps) if (!c.mons.length) { c.respT -= dt; if (c.respT <= 0) this.spawnCamp(c); }
    for (const b of this.blds) if (b.kind === 'n' && b.alive && b.hp < b.maxhp && this.t - (b.lastHit || -99) > 8) b.hp = Math.min(b.maxhp, b.hp + 60 * dt);   // nexus slowly mends if left alone: pushes must be committed
    for (const b of this.blds) if (!b.alive && b.respT > 0) { b.respT -= dt; if (b.respT <= 0) { b.alive = true; b.hp = b.maxhp; } }
    // heroes
    for (const h of this.heroes) this.tickHero(h, dt);
    for (const m of this.minions.slice()) this.tickMinion(m, dt);
    for (const m of this.mons.slice()) this.tickMon(m, dt);
    for (const b of this.blds) if (b.kind === 't' && b.alive) this.tickTurret(b, dt);
    this.tickProj(dt); this.tickJg(dt); this.tickTrees(); this.tickTraps(dt); this.tickM2(); this.tickBurn(); this.tickDrovalt(dt); this.tickSup(dt);
    for (let i = this.zn.length - 1; i >= 0; i--) { const z = this.zn[i]; z.t -= dt; if (z.t <= 0) { this.zn.splice(i, 1); this.applyArea(z.o, z.x, z.z, z.ab, z.dmg);
        if (z.isEcho) this.emit({ k: 'trg', x: r1(z.x), z: r1(z.z), r: z.r, c: z.ab.col }, z.x, z.z);
        else if (z.ab.echo) this.zn.push({ id: this.nid++, team: z.team, o: z.o, x: z.x, z: z.z, r: z.r * 1.3, t: .9, dmg: z.dmg * z.ab.echo, ty: z.ty, ab: Object.assign({}, z.ab, { stun: 0, kb: 0, slow: null, echo: 0 }), isEcho: true }); } }
    // nexus fountains punish intruders
    for (const h of this.heroes) if (!h.dead && h.team !== 0 && hyp(h.x - FOUNT[0][0], h.z - FOUNT[0][1]) < FR - 2) this.dealDmg(null, h, 500 * dt, 't');
    for (const h of this.heroes) if (!h.dead && h.team !== 1 && hyp(h.x - FOUNT[1][0], h.z - FOUNT[1][1]) < FR - 2) this.dealDmg(null, h, 500 * dt, 't');
  }
  // ---------- Drovalt Dragon ----------
  startDrovalt(team) {
    const f = FOUNT[team];
    this.dvs.push({ id: this.nid++, team, t0: this.t, x: f[0], z: f[1], n: 0 });
    this.ann('drovalt', { w: team });
  }
  tickDrovalt(dt) {
    if (!this.dvs.length && !this.dws.length) return; const t = this.t;
    for (let i = this.dvs.length - 1; i >= 0; i--) {
      const d = this.dvs[i], el = t - d.t0;
      if (d.n < 3 && el >= DV.t[d.n]) {
        d.n++; this.dws.push({ id: this.nid++, kind: d.n, team: d.team, x: d.x, z: d.z, r: 0, delay: DV.windup });
        this.emit({ k: 'dvf', id: d.id, n: d.n, team: d.team, x: d.x, z: d.z, all: 1 });
      }
      if (d.n >= 3 && el > DV.t[2] + DV.windup + DV.stay) this.dvs.splice(i, 1);
    }
    for (let i = this.dws.length - 1; i >= 0; i--) {
      const w = this.dws[i];
      if (w.delay > 0) { w.delay -= dt; continue; }
      const r0 = w.r; w.r += DV.speed * dt; this.waveHit(w, r0, w.r);
      if (w.r > DV.reach) this.dws.splice(i, 1);
    }
  }
  waveHit(w, r0, r1) {
    const t = this.t, src = { cls: 'dv', team: w.team, id: 0 };
    const ring = u => { const d = hyp(u.x - w.x, u.z - w.z); return d >= r0 && d < r1; };
    if (w.kind === 2) {                                                           // healing wave
      for (const u of this.heroes.concat(this.minions)) {
        if (u.team !== w.team || u.dead || u.hp <= 0 || !ring(u)) continue;
        const heal = (u.maxhp - u.hp) * DV.healPct + DV.healFlat; u.hp = Math.min(u.maxhp, u.hp + heal);
        if (u.cls === 'h') u.mp = Math.min(u.maxmp, u.mp + (u.maxmp - u.mp) * DV.manaPct);
        this.emit({ k: 'dvh', id: u.id, v: Math.round(heal), x: r1x(u.x), z: r1x(u.z) }, u.x, u.z, w.team);
      }
      return;
    }
    const pct = DV.dmgPct[w.kind], flat = DV.dmgFlat[w.kind];
    for (const u of this.heroes.concat(this.minions)) {
      if (u.dead || u.hp <= 0 || !ring(u)) continue;
      if (u.team === w.team) {
        if (w.kind === 3) { if (u.cls === 'h') { u.buffs.dv = t + DV.buffDur; u.dirty = true; } else u.dv = t + DV.buffDur; this.emit({ k: 'dvb', id: u.id, x: r1x(u.x), z: r1x(u.z) }, u.x, u.z, w.team); }
        continue;
      }
      if (w.kind === 3 && u.hp <= u.maxhp * DV.exec) { if (u.cls === 'h') u.sh = [0, 0]; this.emit({ k: 'ifx', f: 'exec', id: u.id, x: r1x(u.x), z: r1x(u.z) }, u.x, u.z); this.dealDmg(src, u, u.hp + 1, 't'); continue; }
      this.dealDmg(src, u, u.hp * pct + flat, 't');
    }
  }
  flushHeroes(dt) { for (const h of this.heroes) { if (!h.dead) this.regenBase(h, dt); } }
  regenBase(h, dt) {
    const f = FOUNT[h.team], inB = hyp(h.x - f[0], h.z - f[1]) < FR;
    if (inB && (h.hp < h.maxhp || h.mp < h.maxmp)) { h.hzT -= dt; h.hz = true; if (h.hzT <= 0) { h.hzT = 1; h.hp = Math.min(h.maxhp, h.hp + h.maxhp * .1); h.mp = Math.min(h.maxmp, h.mp + h.maxmp * .1); this.emit({ k: 'hz', id: h.id, x: r1(h.x), z: r1(h.z) }, h.x, h.z, h.team); } }
    else { h.hz = false; if (!inB) h.hzT = 0; }
  }
  tickHero(h, dt) {
    const t = this.t;
    if (h.dead) { if (h.hur || h.orb) { h.hur = null; h.orb = null; h.gh = false; h.inv = 0; h.noAtk = 0; } h.respT -= dt; if (h.respT <= 0) { h.dead = false; const f = FOUNT[h.team]; h.x = f[0] + rnd(-4, 4); h.z = f[1] + rnd(-4, 4); this.calc(h); h.hp = h.maxhp; h.mp = h.maxmp; h.stun = 0; h.root = 0; h.air = 0; h.bn = null; h.kb = null; h.slow = [0, 0]; h.sh = [0, 0]; h.hitBy.clear(); if (h.pt && h.pt.pend) this.potStart(h, h.pt.id); this.emit({ k: 'resp', id: h.id, x: r1(h.x), z: r1(h.z) }, h.x, h.z, h.team); } return; }
    if (h.dirty) this.calc(h);
    if (h.pt && h.pt.on) {   // POTION: 7 minute countdown; the BARRIER shield refills after BARRIER_DELAY s without damage
      if (t >= h.pt.until) this.potEnd(h, 'Your potion wore off. Buy it again to refresh it.');
      else { const B = h.fx.barrier; if (B && t - h.lastDmg > BARRIER_DELAY && !(h.sh[1] > t && h.sh[0] >= B)) h.sh = [B, t + 99999]; }
    }
    this.tickFront(h, dt);
    if (h.ccImm > t) { h.stun = 0; h.root = 0; h.air = 0; h.kb = null; h.slow = [0, 0]; h.bn = null; h.curse = null; h.melt = null; }   // PURIFY: immune to every debuff / crowd control for 3s
    if (!h.gh && blockedAt(h.x, h.z)) { const c = nearestFree(cellOf(h.x), cellOf(h.z)); if (c) { h.x = c[0] * CS - GO + 1; h.z = c[1] * CS - GO + 1; h.path = []; h.kb = null; } }
    const gwk = h.gw && h.gw.until > t ? 1 - h.gw.v : 1; h.hp = Math.min(h.maxhp, h.hp + h.hpr * dt * gwk); h.mp = Math.min(h.maxmp, h.mp + h.mpr * dt);
    if (h.pot > t) h.hp = Math.min(h.maxhp, h.hp + 120 / 6 * dt * gwk);
    this.regenBase(h, dt);
    for (const b of ['blue', 'red', 'dv', 'swift', 'vigor']) if (h.buffs[b] && h.buffs[b] <= t) { delete h.buffs[b]; h.dirty = true; }
    if (h.rc > 0) { h.rc -= dt; if (h.rc <= 0) { h.rc = 0; const f = FOUNT[h.team]; this.emit({ k: 'tp', id: h.id, x: r1(h.x), z: r1(h.z) }, h.x, h.z, h.team); h.x = f[0] + rnd(-3, 3); h.z = f[1] + rnd(-3, 3); h.path = []; h.chase = 0; this.emit({ k: 'tp', id: h.id, x: r1(h.x), z: r1(h.z) }, h.x, h.z, h.team); } }
    if (h.bot) this.botAI(h, dt); else if (h.joinTip && this.t >= h.joinTip.t) { this.tell(h, h.joinTip.s); h.joinTip = null; }
    h.atkT = Math.max(0, h.atkT - dt);
    if (h.chan) { if (h.stun > t || h.kb || h.air > t) this.breakChan(h); else { this.tickChan(h, dt); return; } }   // channels hold you still; stun / knockback breaks them
    if (h.kb) { this.stepKb(h, dt); return; }
    if (h.stun > t || h.root > t || (h.egg && h.egg.until > t)) { return; }
    const hf = h.fx || {}, ms = (h.ms0 + (hf.outms && t - h.lastDmg > 5 ? hf.outms : 0) + (h.haste[1] > t ? h.ms0 * h.haste[0] / 100 : 0)) * (h.slow[1] > t ? 1 - h.slow[0] / 100 * (1 - (hf.slowres || 0)) : 1) * 1;   // Phase Boots: SPRINT, Windrunner Greaves: STEADY
    if (h.dash) {
      const d = h.dash, st = Math.min(d.left, d.spd * dt); const ok = stepMove(h, d.dx, d.dz, st); d.left -= st;
      if (d.w && d.dmg) for (const e of this.foes(h.team)) if (!d.hit.has(e.id) && !e.kind && hyp(e.x - h.x, e.z - h.z) < d.w + (e.rad || .8)) { d.hit.add(e.id); this.hitEffects(h, e, d.ab, d.dmg); }
      if (d.left <= .01 || !ok) h.dash = null; return;
    }
    if (h.dir && this.clk - h.dirT < .8 && (h.dir[0] || h.dir[1])) {
      const l = hyp(h.dir[0], h.dir[1]) || 1, dx = h.dir[0] / l, dz = h.dir[1] / l; h.rc = 0; h.f = Math.atan2(dz, dx); h.chase = 0; h.path = []; stepMove(h, dx, dz, ms * dt); return;
    }
    if (h.chase) {
      const e = this.byId(h.chase); if (!e || e.dead || e.alive === false || e.hp <= 0 || (e.kind && !this.targetable(e)) || (e.team === h.team && e.team != null) || (e.cls === 'h' && !this.seen(h.team, e.x, e.z, e))) { h.chase = 0; }
      else {
        const rng = this.atkRng(h, e) + (e.kind ? e.r : (e.rad || .8)), d = hyp(e.x - h.x, e.z - h.z); h.f = Math.atan2(e.z - h.z, e.x - h.x);
        if (d <= rng && !this.wallBlocks(h, e)) { h.path = []; if (h.atkT <= 0 && !(h.noAtk > t)) this.basicAttack(h, e); }
        else { h.rc = 0; if (!h.path.length || t - (h.pathT || 0) > .4) { h.path = findPath(h.x, h.z, e.x, e.z); h.pathT = t; } this.follow(h, ms, dt); }
        return;
      }
    }
    if (h.gh && h.path.length > 1) h.path = [h.path[h.path.length - 1]];   // ORB FORM: straight line, no path-finding around walls
    if (h.path.length) { h.rc = 0; this.follow(h, ms, dt); }
  }
  unstick(h) {   // walking but going nowhere: detour through open ground; if that fails too, a bot hops to it
    const t = this.t; if (!(t - h.stkSeen < .2)) { h.stkT = t; h.stkX = h.x; h.stkZ = h.z; h.stkN = 0; } h.stkSeen = t;
    if (t - h.stkT < .7) return;
    if (hyp(h.x - h.stkX, h.z - h.stkZ) < 1) {
      const f = escapeCell(h.x + rnd(-3, 3), h.z + rnd(-3, 3));
      if (f) { const x = cellMid(f[0]), z = cellMid(f[1]); if (++h.stkN >= 3 && h.bot && hyp(x - h.x, z - h.z) < 6) { h.x = x; h.z = z; h.stkN = 0; h.path = []; } else { h.path = [[x, z]]; h.pathT = t + .5; } }
    } else h.stkN = 0;
    h.stkT = t; h.stkX = h.x; h.stkZ = h.z;
  }
  follow(h, ms, dt) {
    this.unstick(h);
    let left = ms * dt; while (left > 0 && h.path.length) {
      const [px, pz] = h.path[0], d = hyp(px - h.x, pz - h.z);
      if (d < .15) { h.path.shift(); continue; } const s = Math.min(d, left); h.f = Math.atan2(pz - h.z, px - h.x); if (!stepMove(h, (px - h.x) / d, (pz - h.z) / d, s)) { h.path = []; break; } left -= s; if (s >= d - .01) h.path.shift();
    }
  }
  atkRng(h, e) {   // Marksman: ranged on every champion, and reach grows each level. Against buildings the reach does not grow.
    if (h.role !== 'late') return CH[h.ch].rng;
    return Math.max(CH[h.ch].rng, 10) + LATE_RANGE + (e && e.kind ? 0 : .5 * Math.min(14, h.lvl - 1)); }                          // Late Bloom: much longer basic-attack range
  basicAttack(h, e) {
    const c = CH[h.ch]; h.atkT = c.ai / this.asMul(h); h.rc = 0; let dmg = h.ad + h.ap * .1 + (h.haste[1] > this.t && h.ch === 2 ? h.ad * .25 : 0);
    const mk = h.mk || {}; let crit = false; { const cc = this.critCh(h); if (cc > 0 && Math.random() < cc) { crit = true; dmg *= this.critMul(h); } }
    if (h.role === 'late' && !e.kind) dmg *= 1 + .02 * Math.min(14, h.lvl - 1);   // Marksman: basic attacks hit harder over time
    const lb = h.role === 'late', ps = lb ? Math.max(c.ps || 0, 70) : c.ps, d = hyp(e.x - h.x, e.z - h.z), delay = ps ? d / ps : .12;
    this.emit({ k: 'at', a: h.id, b: e.id, ps, c: h.ch, x: r1(h.x), z: r1(h.z), ar: lb ? 1 : 0, cr: crit ? 1 : 0 }, h.x, h.z, h.team);
    const bfx = h.fx || {}; let blade = 0; if (bfx.blade && h.blade > this.t && !e.kind) { blade = h.ap * bfx.blade; h.blade = 0; }
    this.q.push({ t: this.t + delay, fn: () => { if (!e.dead && e.hp > 0 && e.alive !== false) { const dd = h.role === 'jungle' ? this.dealDmg(h, e, dmg * .6, 'p', { aa: 1 }) + (e.hp > 0 && !e.dead ? this.dealDmg(h, e, dmg * .4 + h.ap * .12, 'm', { aa: 1 }) : 0) : this.dealDmg(h, e, dmg, 'p', { aa: 1 }); if (dd > 0) { const ls = this.lsRate(h); if (ls > 0) this.lsHeal(h, dd * ls); if (crit) { this.sfx('crit', e.x, e.z, h.team, { id: e.id }); this.onCrit(h); }
        if (mk.mU > this.t && !e.kind) { let n = 0; for (const f of this.foes(h.team)) { if (n >= 2) break; if (f === e || f.kind || f.hp <= 0 || f.dead || hyp(f.x - e.x, f.z - e.z) > 8) continue; n++; this.dealDmg(h, f, dmg * mk.mV, 'p', { noref: 1 }); this.sfx('multi', f.x, f.z, h.team, { x2: r1(e.x), z2: r1(e.z) }); } }                  // Barrage
        if (mk.shU > this.t && !e.kind) { const sh = e.shred && e.shred.until > this.t ? e.shred.n : 0; e.shred = { n: Math.min(5, sh + 1), until: this.t + 4 }; } }                                          // Sunder
      if (dd > 0 && !e.kind && e.hp > 0) {
        if (h.role === 'support') { const was = e.sl && e.sl.until > this.t; e.sl = { until: this.t + 3 * (1 + ((h.fx && h.fx.slink) || 0)), by: h, team: h.team }; if (!was && e.cls === 'h') this.sfx('mark', e.x, e.z, h.team, { id: e.id }); }   // SOUL LINK passive
        if (blade > 0) { this.dealDmg(h, e, blade, 'm', { noref: 1 }); this.emit({ k: 'ifx', f: 'blade', id: e.id, x: r1(e.x), z: r1(e.z) }, e.x, e.z); }                      // Spellweaver Loom: SPELLBLADE
        if (bfx.razor && e.hp > 0) { let rz = Math.max(15, e.hp * bfx.razor); if (e.cls !== 'h') rz = Math.min(120, rz); this.dealDmg(h, e, rz, 'm', { noref: 1 }); }          // Reaper's Edge: RAZOR
      } } } });
  }
  tickProj(dt) {
    for (let i = this.q.length - 1; i >= 0; i--) if (this.q[i].t <= this.t) { const f = this.q.splice(i, 1)[0]; f.fn(); }
    for (let i = this.pj.length - 1; i >= 0; i--) {
      const p = this.pj[i]; this.curSid = 'p' + p.id; if (p.wait > 0) { p.wait -= dt; if (p.wait > 0) continue; if (p.ab.beam) { p.beam = 1; p.life = .9; } }
      if (p.beam) { const ex = p.x + p.dx * p.ab.rng, ez = p.z + p.dz * p.ab.rng; if (!p.bt) { p.bt = 1; this.hitCoverSeg(p.x, p.z, ex, ez, p.w, p.o); } for (const e of this.foes(p.team)) { if (p.hit.has(e.id)) continue; const rad = e.kind ? (e.r || 2) : (e.rad || .8); if (distSeg(e.x, e.z, p.x, p.z, ex, ez) < p.w + rad + .6) { p.hit.add(e.id); this.hitEffects(p.o, e, p.ab, p.dmg, { ox: p.ox, oz: p.oz }); this.emit({ k: 'ph', x: r1(e.x), z: r1(e.z), c: p.col, big: 1 }, e.x, e.z); } } if (!p.eb && p.ab.endBurst) { p.eb = 1; for (const e of this.foes(p.team)) if (!e.kind && !p.hit.has(e.id) && hyp(e.x - ex, e.z - ez) < p.ab.endBurst + (e.rad || .8)) this.hitEffects(p.o, e, Object.assign({}, p.ab, { slow: null }), p.dmg * .5, { ox: ex, oz: ez }); this.emit({ k: 'ph', x: r1(ex), z: r1(ez), c: p.col, big: 1, r: p.ab.endBurst }, ex, ez); }
        p.life -= dt; if (p.life <= 0) this.pj.splice(i, 1); continue; }
      const st = Math.min(p.left, p.spd * dt), nx = p.x + p.dx * st, nz = p.z + p.dz * st; this.hitCoverSeg(p.x, p.z, nx, nz, p.w, p.o); let hit = null, hitT = 1e9; const torn = !!p.ab.torn, thru = [];
      // Projectiles ignore walls and towers/nexus entirely. They stop on the first enemy (champion, minion, jungle monster) along their path.
      for (const e of this.foes(p.team)) {
        if (e.kind || p.hit.has(e.id)) continue;
        if (distSeg(e.x, e.z, p.x, p.z, nx, nz) >= p.w + (e.rad || .8)) continue;
        if (torn && e.cls !== 'h') { if (e.cls === 'm') thru.push(e); continue; }   // tornado: rolls through minions (damaging them) and monsters
        const tt = (e.x - p.x) * p.dx + (e.z - p.z) * p.dz;                          // nearest along the path wins
        if (tt < hitT) { hitT = tt; hit = e; }
      }
      for (const e of thru) { p.hit.add(e.id); this.hitEffects(p.o, e, Object.assign({}, p.ab, { torn: 0 }), p.dmg, { ox: p.ox, oz: p.oz }); this.emit({ k: 'ph', x: r1(e.x), z: r1(e.z), c: p.col, big: 0 }, e.x, e.z); }
      p.x = nx; p.z = nz; p.left -= st;
      if (hit) {
        p.hit.add(hit.id);
        if (p.ab.torn) { this.reveal(hit, p.team); hit.stun = Math.max(hit.stun || 0, this.t + 2); hit.air = this.t + 2; hit.path = []; hit.dash = null; this.emit({ k: 'twl', id: hit.id, x: r1(hit.x), z: r1(hit.z) }, hit.x, hit.z);
          if (p.ab.aoe) { for (const e of this.foes(p.team)) if (!e.kind && e !== hit && hyp(e.x - hit.x, e.z - hit.z) < p.ab.aoe + (e.rad || .8)) { this.dealDmg(p.o, e, p.dmg * .5, 'm'); if (e.cls === 'h') e.stun = Math.max(e.stun || 0, this.t + .8); } this.emit({ k: 'ph', x: r1(hit.x), z: r1(hit.z), c: p.col, big: 1, r: p.ab.aoe }, hit.x, hit.z); }
          this.pj.splice(i, 1); continue; }
        this.hitEffects(p.o, hit, p.ab, p.dmg, { ox: p.ox, oz: p.oz });
        if (p.ab.splash || p.ab.aoe) this.hitCover(hit.x, hit.z, p.ab.splash || p.ab.aoe, p.o);
        if (p.ab.splash) for (const e of this.foes(p.team)) if (!e.kind && e !== hit && hyp(e.x - hit.x, e.z - hit.z) < p.ab.splash + (e.rad || .8)) this.hitEffects(p.o, e, Object.assign({}, p.ab, { slow: p.ab.splashSlow ? p.ab.slow : null, stun: null, kb: p.ab.splashKb ? p.ab.kb : 0 }), p.dmg * (p.ab.splashDmg || .65), { ox: hit.x, oz: hit.z });
        this.emit({ k: 'ph', x: r1(hit.x), z: r1(hit.z), c: p.col, big: p.ab.splash ? 1 : 0, r: p.ab.splash || 0 }, hit.x, hit.z);
        if (!p.ab.pierce) { this.pj.splice(i, 1); continue; }
      }
      if (p.left <= .01) {
        if (p.ab.airburst && p.ab.splash) {   // Fireball / Water Orb: burst where it lands when nothing was hit
          this.hitCover(p.x, p.z, p.ab.splash, p.o);
          for (const e of this.foes(p.team)) if (!e.kind && !p.hit.has(e.id) && hyp(e.x - p.x, e.z - p.z) < p.ab.splash + (e.rad || .8)) this.hitEffects(p.o, e, Object.assign({}, p.ab, { stun: null, kb: 0 }), p.dmg * (p.ab.splashDmg || .65), { ox: p.x, oz: p.z });
          this.emit({ k: 'ph', x: r1(p.x), z: r1(p.z), c: p.col, big: 1, r: p.ab.splash }, p.x, p.z);
        }
        this.pj.splice(i, 1);
      }
    }
    this.curSid = 0;
  }
  tickTraps(dt) {
    const t = this.t;
    for (let i = this.traps.length - 1; i >= 0; i--) {
      const tr = this.traps[i]; if (t > tr.until) { this.traps.splice(i, 1); continue; } if (t < tr.arm) continue;
      const vic = this.foes(tr.team).filter(e => !e.kind && hyp(e.x - tr.x, e.z - tr.z) < tr.r + (e.rad || .8) - .4);
      if (vic.length) { this.traps.splice(i, 1); this.emit({ k: 'trg', x: r1(tr.x), z: r1(tr.z), r: tr.r, c: tr.ab.col }, tr.x, tr.z); this.emit({ k: 'trg', x: r1(tr.x), z: r1(tr.z), r: tr.r, c: tr.ab.col }, null, null, tr.team); for (const e of vic) this.hitEffects(tr.o, e, tr.ab, tr.dmg, { ox: tr.x, oz: tr.z }); }
    }
    for (let i = this.bhs.length - 1; i >= 0; i--) {
      const b = this.bhs[i]; if (t > b.until) { this.bhs.splice(i, 1); continue; } if (t > b.t0 + b.life) continue;
      b.acc += dt;
      for (const e of this.foes(b.team)) { if (e.kind) continue; const d = hyp(e.x - b.x, e.z - b.z); if (d > b.r + (e.rad || .8) * .5) continue;
        if (e.dash) continue; const pull = 12.5 * (.9 + .6 * (1 - d / b.r)) * dt; if (d > .6) stepMove(e, (b.x - e.x) / d, (b.z - e.z) / d, Math.min(pull, d)); }
      if (b.acc >= .5) { b.acc -= .5; for (const e of this.foes(b.team)) { if (e.kind) continue; const d = hyp(e.x - b.x, e.z - b.z); if (d > b.r) continue; const dps = (d < b.core ? b.cD : b.eD) + (e.cls === 'h' ? (e.maxhp || 0) * (d < b.core ? b.pC : b.pE) : 0); this.dealDmg(b.o, e, dps * .5, 'm'); } }
    }
    for (let i = this.vorts.length - 1; i >= 0; i--) {   // GRAVITY WELL: slow vacuum + continuous damage
      const v = this.vorts[i]; if (t > v.until) { this.vorts.splice(i, 1); continue; }
      // Visual sync: the cast used to be broadcast once through the fog-of-war filter, so a team that could not see the spot at that instant NEVER got the effect
      // (enemies were pulled and burned by an invisible well, and the well never showed up for anyone who walked into it later).
      // Now every team is told as soon as any of its vision overlaps the circle, with the time that is left.
      for (const tm of [0, 1]) if (!v.vis[tm] && (tm === v.team || this.vs[tm].some(s => hyp(s[0] - v.x, s[1] - v.z) < s[2] + v.r * .8))) { v.vis[tm] = 1; this.msg[tm].push({ k: 'sup', f: 'vort', x: r1(v.x), z: r1(v.z), r: v.r, dur: r1(Math.max(.4, v.until - t)), c: v.ab.col }); }
      v.acc += dt; const tick = v.acc >= .2; if (tick) v.acc -= .2;
      const base = this.fdmg(v.o, v.ab);
      for (const e of this.foes(v.team)) { if (e.kind || e.dead || e.hp <= 0) continue; const d = hyp(e.x - v.x, e.z - v.z); if (d > v.r + (e.rad || .8) * .5) continue;
        if (!e.dash && d > .8) stepMove(e, (v.x - e.x) / d, (v.z - e.z) / d, Math.min(d, 4.6 * (.7 + .6 * (1 - d / v.r)) * dt));
        if (tick) this.splitHit(v.o, e, base * (.5 + .5 * (1 - Math.min(1, d / v.r))) * .2, v.ab); }
    }
    for (let i = this.dots.length - 1; i >= 0; i--) {   // STATIC SHOCK: damage over time
      const d = this.dots[i]; if (t > d.until || d.e.dead || d.e.hp <= 0 || d.o.dead) { this.dots.splice(i, 1); continue; } d.acc += dt;
      if (d.acc >= .25) { d.acc -= .25; this.splitHit(d.o, d.e, d.dps * .25, d.ab); d.sp = (d.sp || 0) + 1; if (d.sp % 2 === 0) this.sfx('spark', d.e.x, d.e.z, d.o.team, { c: d.ab.col }); }
    }
    for (const u of this.allUnits()) if (u.bn) {
      if (u.bn[1] <= t || u.hp <= 0) { u.bn = null; continue; } u.bn[3] += dt;
      if (u.bn[3] >= 1) { u.bn[3] -= 1; const src = u.bn[2]; this.dealDmg(src, u, u.bn[0], 'm', { noref: 1 }); }
    }
  }
  tickMinion(m, dt) {
    if (m.clone) { this.tickClone(m, dt); return; }
    if (m.kb) { this.stepKb(m, dt); return; }
    if (m.stun > this.t || m.root > this.t) return; m.atkT = Math.max(0, m.atkT - dt);
    let tg = m.tg ? this.byId(m.tg) : null; if (tg && (tg.dead || tg.alive === false || tg.hp <= 0 || hyp(tg.x - m.x, tg.z - m.z) > 14 || (tg.kind && !this.targetable(tg)))) tg = null;
    if (!tg || this.tk % 10 === m.id % 10) {
      let best = null, bd = 1e9; const rg = m.range + 6;
      for (const e of this.minions) if (e.team !== m.team) { const d = hyp(e.x - m.x, e.z - m.z); if (d < rg && d < bd) { best = e; bd = d; } }
      if (!best) { for (const e of this.heroes) if (e.team !== m.team && !e.dead && this.seen(m.team, e.x, e.z, e)) { const d = hyp(e.x - m.x, e.z - m.z); if (d < m.range + 3 && d < bd) { best = e; bd = d; } } }
      if (!best) { for (const e of this.blds) if (e.team !== m.team && e.alive && this.targetable(e)) { const d = hyp(e.x - m.x, e.z - m.z) - e.r; if (d < m.range + 2 && d < bd) { best = e; bd = d; } } }
      if (best) tg = best;
    }
    m.tg = tg ? tg.id : 0;
    if (tg) {
      const d = hyp(tg.x - m.x, tg.z - m.z) - (tg.kind ? tg.r : (tg.rad || .9)); m.f = Math.atan2(tg.z - m.z, tg.x - m.x);
      if (d <= m.range) { if (m.atkT <= 0) { m.atkT = 1.1; const dm = m.dmg + (m.dv > this.t ? DV.buffDmg : 0), tgt = tg; this.emit({ k: 'at', a: m.id, b: tg.id, ps: m.kd === 1 || m.kd === 2 ? 22 : 0, c: -1 - m.kd, x: r1(m.x), z: r1(m.z), m: 1 }, m.x, m.z, m.team); this.q.push({ t: this.t + (m.kd === 1 || m.kd === 2 ? d / 22 : .2), fn: () => { if (tgt.hp > 0 && !tgt.dead && tgt.alive !== false) this.dealDmg(m, tgt, dm, 'p', { aa: 1 }); } }); } return; }
      stepMove(m, (tg.x - m.x) / (d + 1), (tg.z - m.z) / (d + 1), m.spd * dt); return;
    }
    const wp = m.path[m.wp];
    if (!wp) { const nx = NEX[1 - m.team]; const d = hyp(nx[0] - m.x, nx[1] - m.z); if (d > 6) stepMove(m, (nx[0] - m.x) / d, (nx[1] - m.z) / d, m.spd * dt); return; }
    const d = hyp(wp[0] - m.x, wp[1] - m.z); if (d < 2.5) { m.wp++; return; }
    m.f = Math.atan2(wp[1] - m.z, wp[0] - m.x); stepMove(m, (wp[0] - m.x) / d, (wp[1] - m.z) / d, m.spd * dt);
  }
  // where a jungle monster may stand: near home, never behind its camp stones; Dragon / Drovalt stay inside their nest and its opening
  monArea(m, x, z) {
    if (blockedAt(x, z)) return false; if (hyp(x - m.hx, z - m.hz) < 2) return true;
    const c = m.camp; if (c.kind === 'dragon' || c.kind === 'drovalt') return inBay(x, z) && hyp(x - m.hx, z - m.hz) < 16;
    if (c.screen === undefined) c.screen = (CAMPS.find(q => q[1] === c.x && q[2] === c.z) || {}).screen || null;
    const s = c.screen; return hyp(x - m.hx, z - m.hz) < 14 && (!s || (x - c.x) * s.x + (z - c.z) * s.z < s.lim);
  }
  monWalk(m, gx, gz, sp, fenced) {   // path around stones and ledges instead of pushing straight into them
    if (!m.path || !m.path.length || this.t - m.pathT > .5) { m.path = findPath(m.x, m.z, gx, gz); m.pathT = this.t; }
    while (m.path.length && hyp(m.path[0][0] - m.x, m.path[0][1] - m.z) < .2) m.path.shift();
    if (!m.path.length) return false;
    const [px, pz] = m.path[0], d = hyp(px - m.x, pz - m.z), x = m.x, z = m.z; if (!stepMove(m, (px - x) / d, (pz - z) / d, Math.min(sp, d))) { m.path = []; return false; }
    if (fenced && !this.monArea(m, m.x, m.z) && this.monArea(m, x, z)) { const nx = m.x, nz = m.z; m.x = x; m.z = z; if (this.monArea(m, nx, z)) m.x = nx; else if (this.monArea(m, x, nz)) m.z = nz; else return false; }
    return true;
  }
  tickMon(m, dt) {
    if (m.kb) { this.stepKb(m, dt); return; }
    if (m.stun > this.t || m.root > this.t) return; m.atkT = Math.max(0, m.atkT - dt);
    let tg = m.tg ? this.byId(m.tg) : null;
    if (tg && (tg.dead || tg.hp <= 0 || hyp(tg.x - m.hx, tg.z - m.hz) > 24)) { tg = null; m.tg = 0; m.back = true; m.path = []; m.backT = 0; }
    if (!tg && !m.back) {
      for (const h of this.heroes) if (!h.dead && hyp(h.x - m.x, h.z - m.z) < (m.hit ? 14 : 5.5)) { tg = h; m.tg = h.id; for (const o of m.camp.mons) if (!o.tg) o.tg = h.id; break; }
    }
    if (m.hit && this.t - m.hit > 6) m.hit = 0;
    if (m.back) { const d = hyp(m.hx - m.x, m.hz - m.z); m.hp = Math.min(m.maxhp, m.hp + m.maxhp * .2 * dt); m.backT = (m.backT || 0) + dt;
      if (d < .5 || m.backT > 7) { m.x = m.hx; m.z = m.hz; m.back = false; m.path = []; m.backT = 0; } else this.monWalk(m, m.hx, m.hz, m.spd * 1.6 * dt); return; }
    if (!tg) return;
    const d = hyp(tg.x - m.x, tg.z - m.z); m.f = Math.atan2(tg.z - m.z, tg.x - m.x);
    if (d <= m.range + m.rad * .5) { m.noReach = 0; if (m.atkT <= 0) { m.atkT = m.rate; const tgt = tg; this.emit({ k: 'at', a: m.id, b: tg.id, ps: 0, c: -9, x: r1(m.x), z: r1(m.z), m: 1 }, m.x, m.z); this.q.push({ t: this.t + .25, fn: () => { if (tgt.hp > 0 && !tgt.dead) this.dealDmg(m, tgt, m.dmg * (1 + this.t / 1500), 'p', { aa: 1 }); } }); } return; }
    const moved = this.monWalk(m, tg.x, tg.z, m.spd * dt, true); m.noReach = moved ? 0 : (m.noReach || 0) + dt;
    if (m.noReach > 1) {   // target is outside the habitat: switch to someone reachable, else go home
      const o = this.heroes.find(h => !h.dead && h !== tg && hyp(h.x - m.x, h.z - m.z) <= m.range + m.rad * .5);
      if (o) { m.tg = o.id; m.noReach = 0; } else if (m.noReach > 5) { m.tg = 0; m.back = true; m.path = []; m.backT = 0; m.noReach = 0; }
    }
  }
  tickTurret(b, dt) {
    b.atkT = Math.max(0, b.atkT - dt); let tg = b.tg ? this.byId(b.tg) : null;
    if (tg && (tg.dead || tg.hp <= 0 || hyp(tg.x - b.x, tg.z - b.z) > b.range + 1 || (tg.cls === 'h' && !this.seen(b.team, tg.x, tg.z, tg)))) { tg = null; b.stk = 0; }
    if (!tg || this.tk % 8 === 0) {
      let best = null, bd = 1e9; for (const e of this.minions) if (e.team !== b.team) { const d = hyp(e.x - b.x, e.z - b.z); if (d < b.range && d < bd) { best = e; bd = d; } }

          if (!best) for (const e of this.heroes) if (e.team !== b.team && !e.dead && this.seen(b.team, e.x, e.z, e)) { const d = hyp(e.x - b.x, e.z - b.z); if (d < b.range && d < bd) { best = e; bd = d; } }
      if (best && best !== tg) { tg = best; b.stk = 0; }
    }
    b.tg = tg ? tg.id : 0;
    if (tg && b.atkT <= 0) {
      b.atkT = 1.15; b.stk = Math.min(3, b.stk + 1); const dm = b.dmg * (tg.cls === 'h' ? 1 + .3 * (b.stk - 1) : tg.cls === 'm' ? (b.lane === 'nex' ? 190 / b.dmg : tg.kd === 2 ? .6 : 1.5) : 1) * (1 + this.t / 2400), tgt = tg;
      this.emit({ k: 'tat', a: b.id, b: tg.id, s: b.stk, tm: b.team, x: r1(b.x), z: r1(b.z), tx: r1(tg.x), tz: r1(tg.z) }, b.x, b.z, b.team);
      this.q.push({ t: this.t + hyp(tg.x - b.x, tg.z - b.z) / 40, fn: () => { if (tgt.hp > 0 && !tgt.dead && b.alive) this.dealDmg(b, tgt, dm, 'p', { aa: 1 }); } });
    }
  }
  // ---------- bots ----------
  // try a spell: true when it really went off (cooldown started). Spells validate level / mana / cooldown themselves.
  botGo(h, i, x, z, id) {
    const ab = SPELLS[i], t = this.t; if (!ab || h.dead || h.chan || h.cd[i] > t || h.mp < ab.mp || h.lvl < (ab.lv || 1) || h.noAtk > t) return false;
    const c0 = h.cd[i]; this.cast(h, i, x, z, id | 0); const went = h.cd[i] !== c0; if (went) (h.bUse || (h.bUse = {}))[i] = t; return went;
  }
  // role-specific spell use against the nearest visible enemy champion e (distance d)
  botCast(h, e, d) {
    const t = this.t, role = h.role || 'mage', hpf = h.hp / h.maxhp, go = (i, x, z, id) => this.botGo(h, i, x === undefined ? e.x : x, z === undefined ? e.z : z, id === undefined ? e.id : id), inR = i => d <= (SPELLS[i].rng || 0) - 1, mana = h.mp > h.maxmp * .35;
    if (role === 'late') {          // MARKSMAN: buff the basic attacks, snipe, roll away when caught
      const ar = this.atkRng(h);
      if (hpf < .45 && d < 9 && go(24, h.x + (h.x - e.x), h.z + (h.z - e.z))) return;            // Quickdraw away from the enemy
      if (d <= ar + 2) { if (hpf < .55 && go(32)) return; if (go(26) || go(29)) return; if (mana) for (const i of [25, 27, 30, 34]) if (go(i)) return; }   // Crimson Pact / ultimates / buffs
      if (mana) for (const i of [35, 28, 33, 31]) if (inR(i) && go(i)) return;                   // Hail of Arrows, Headshot, Piercing Arrow, Siphon Shot
    } else if (role === 'jungle') { // PHOENIX JUNGLER
      this.botCastJg(h, e, d, false);
    } else if (role === 'front') {  // FIGHTER: full spell-book brain (see botFront)
      this.botFront(h, e, d);
    } else if (role === 'support') { // supports do their casting in botSupport(); this only runs when no buddy exists
      for (const i of [21, 19]) if (inR(i) && go(i)) return;
    } else {                        // MAGE (unchanged behaviour)
      if (hpf < .5 && d < 16 && h.cd[7] <= t && h.mp >= 55) { this.cast(h, 7, e.x, e.z, e.id); return; }
      for (const i of [9, 4, 0, 1, 2, 5, 10, 8, 3, 11]) { if (inR(i) && go(i)) return; }
    }
  }
  // ---------- FRONT (fighter) brain ----------
  botReady(h, i) { const ab = SPELLS[i]; return !!ab && !h.dead && !h.chan && h.stun <= this.t && h.cd[i] <= this.t && h.mp >= ab.mp && h.lvl >= (ab.lv || 1) && !(h.noAtk > this.t); }
  frontFoes(h, R) { const o = []; for (const e of this.heroes) if (e.team !== h.team && !e.dead) { const d = hyp(e.x - h.x, e.z - h.z); if (d < R && this.seen(h.team, e.x, e.z, e)) o.push({ e, d }); } return o; }
  // Scores every ready spell for the situation and casts the best one, so the whole book gets used:
  // Leap / Chain Hook to engage, Static Shock to lock, Slam on locked or clustered targets, Shockwave through lines,
  // Gravity Well on groups, Hurricane toggled on in melee, Roar / Cylinder / Iron Will / Colossus to survive.
  botFront(h, e0, d0) {
    const t = this.t, S = FS, hpf = h.hp / h.maxhp, mana = h.mp / h.maxmp, rdy = i => this.botReady(h, i), use = h.bUse || {};
    const foes = this.frontFoes(h, 34); if (!foes.length) return;
    const allies = this.heroes.filter(a => a !== h && a.team === h.team && !a.dead && hyp(a.x - h.x, a.z - h.z) < 26);
    const outnum = foes.filter(f => f.d < 22).length > allies.length + 1;
    // focus target: wounded + squishy + close
    let tg = null, bs = -1e9;
    for (const f of foes) { if (f.d > 31) continue; const x = f.e, sc = (1 - x.hp / x.maxhp) * 45 - f.d * .9 + (x.role !== 'front' ? 10 : 0) + (x.stun > t || x.air > t ? 6 : 0); if (sc > bs) { bs = sc; tg = f; } }
    if (!tg) return;
    const e = tg.e, d = tg.d, eh = e.hp / e.maxhp, squishy = e.role !== 'front', locked = e.stun > t || e.air > t || e.root > t;
    const c11 = foes.filter(f => f.d < 11).length, c16 = foes.filter(f => f.d < 16).length, cEn = foes.filter(f => hyp(f.e.x - e.x, f.e.z - e.z) < 11).length;
    const ccd = h.slow[1] > t || h.root > t || (h.curse && h.curse.until > t), hooked = t - (use[S.hook] || 0) < 1.6;
    // Hurricane is a toggle: switch it on once the fight is close (it is switched off again in botFrontSafety)
    if (!h.hur && c16 && mana > .3 && hpf > .25 && rdy(S.hur)) this.botGo(h, S.hur, h.x, h.z, 0);
    const C = [], add = (i, sc, x, z, id) => { if (sc > 0 && rdy(i)) C.push([i, sc + Math.min(8, (t - (use[i] || 0)) * .25), x === undefined ? e.x : x, z === undefined ? e.z : z, id === undefined ? e.id : id]); };   // + variety bonus: the longer a spell sat unused, the more it is favoured
    // engage / lock
    if (d > 9 && d < 22 && hpf > .5 && !(outnum && !allies.length)) add(S.leap, 52 + (eh < .4 ? 18 : 0) + (cEn >= 2 ? 10 : 0));
    if (d < 15) add(S.shock, 46 + (squishy ? 8 : 0) + (eh < .4 ? 12 : 0) - (locked ? 40 : 0));
    if (d > 8 && d < 28) add(S.hook, 44 + (squishy ? 18 : 0) + (eh < .4 ? 16 : 0) - (locked ? 15 : 0));
    if (d < 31) add(S.well, 28 + cEn * 16 + (eh < .35 ? 12 : 0));
    // damage
    if (d < 25) {
      const ux = (e.x - h.x) / (d || 1), uz = (e.z - h.z) / (d || 1); let ln = 0;
      for (const f of foes) { const px = f.e.x - h.x, pz = f.e.z - h.z, a = px * ux + pz * uz, p = Math.abs(px * uz - pz * ux); if (a > 0 && a < 26 && p < 4) ln++; }
      add(S.wave, 34 + (ln - 1) * 16);   // Shockwave: better the more enemies stand in the line
      if (cEn >= 2 || locked || hooked || eh < .35) add(S.slam, 40 + cEn * 20 + (locked ? 30 : 0) + (hooked ? 25 : 0) + (eh < .35 ? 15 : 0));   // Seismic Slam only when it will land
    }
    // survive
    if (c16) add(S.cyl, hpf < .85 ? 30 + (1 - hpf) * 70 + (outnum ? 14 : 0) : 0, h.x, h.z, 0);
    if (c11) add(S.roar, 26 + (c11 - 1) * 16 + (hpf < .6 ? 14 : 0), h.x, h.z, 0);
    if (c16 && (hpf < .5 || ccd)) add(S.iron, 48 + (.5 - hpf) * 90 + (ccd ? 25 : 0), h.x, h.z, 0);
    if (c16 && d < 15 && (c16 >= 2 || hpf < .65)) add(S.colo, 52 + c16 * 8 + (1 - hpf) * 20, h.x, h.z, 0);
    C.sort((a, b) => b[1] - a[1]);
    for (let k = 0; k < C.length && k < 3; k++) { const c = C[k]; if (c[1] < 25) break; if (mana < .3 && c[1] < 45) continue; if (this.botGo(h, c[0], c[2], c[3], c[4])) return; }
  }
  // FRONT safety, runs every AI tick before anything else: glide home in Orb Form, dodge enemy explosions
  // (Leap out / Orb / walk out), switch Hurricane off, and Orb out of fights it is losing. Returns true when it took over this tick.
  botFrontSafety(h, t, f) {
    const S = FS, hpf = h.hp / h.maxhp;
    if (h.orb) { h.chase = 0; h.path = [[f[0], f[1]]]; return true; }   // Orb Form: straight line to the fountain, ignores walls, nothing can hit us
    if (h.dead) return false;
    if (h.hur) { const any = this.frontFoes(h, 18).length; if (!any || h.mp < h.maxmp * .12) this.cast(h, S.hur, h.x, h.z, 0); }   // storm off: no one near / mana low
    if (h.stun > t || h.chan) return false;
    const ms = (h.ms0 || 6.5) * (h.haste[1] > t ? 1 + h.haste[0] / 100 : 1) * (h.slow[1] > t ? 1 - h.slow[0] / 100 : 1), hd = hyp(f[0] - h.x, f[1] - h.z) || 1, hx = (f[0] - h.x) / hd, hz = (f[1] - h.z) / hd;
    // 1) enemy ground explosions (Meteor, Seismic Slam, Blizzard, Thunder, Hail of Arrows volleys...) about to land on us
    let hit = null;
    for (const z of this.zn) { if (z.team === h.team) continue; const dd = hyp(z.x - h.x, z.z - h.z); if (dd > z.r + 1 || z.t > 1.8) continue; if (!hit || z.t < hit.z.t) hit = { z, dd }; }
    if (hit) {
      const { z, dd } = hit, ex = dd > .4 ? (h.x - z.x) / dd : hx, ez = dd > .4 ? (h.z - z.z) / dd : hz;
      let ax = ex + hx * .5, az = ez + hz * .5; const al = hyp(ax, az) || 1; ax /= al; az /= al;   // away from the blast, leaning toward home
      const need = (z.r + 2 - dd) / ms, heavy = z.dmg >= h.hp * .35, run = () => { h.dir = [ax, az]; h.dirT = this.clk; h.path = []; h.chase = 0; return true; };
      if (need < z.t - .2) return run();                                                   // enough time: just walk out
      if (this.botGo(h, S.leap, h.x + ax * 16, h.z + az * 16, 0)) return true;             // too big to walk out of: Titan Leap out of the circle
      if ((heavy || hpf < .6) && this.botGo(h, S.orb, h.x, h.z, 0)) return true;           // or become an untargetable orb
      if (heavy) { this.botGo(h, S.iron, h.x, h.z, 0); this.botGo(h, S.cyl, h.x, h.z, 0); }   // soften the hit
      return run();
    }
    // 2) fights we are losing: Orb Form out of it (then the normal low-HP retreat takes over)
    const foes = this.frontFoes(h, 24); if (!foes.length) return false;
    const allies = this.heroes.filter(a => a !== h && a.team === h.team && !a.dead && hyp(a.x - h.x, a.z - h.z) < 24).length;
    const hurt = t - (h.lastDmg || -9) < 1.6, close = foes.filter(q => q.d < 14).length;
    if (hurt && (hpf < .38 || (hpf < .55 && foes.length >= allies + 2 && close >= 2))) {
      if (this.botGo(h, S.orb, h.x, h.z, 0)) return true;
      if (hpf < .3 && close && this.botGo(h, S.leap, h.x + hx * 16, h.z + hz * 16, 0)) return true;   // no orb: Leap toward home
      this.botGo(h, S.iron, h.x, h.z, 0); this.botGo(h, S.cyl, h.x, h.z, 0);                          // no escape: shield + clear CC
    }
    return false;
  }
  // SUPPORT: stays with the marksman, shields / heals the team (hurt allies first), rescues, then pokes with its basic attack and crowd control.
  botSupport(h, t, f) {
    const HR = 34;
    const allies = this.heroes.filter(a => a.team === h.team && !a.dead);
    const adc = allies.find(a => a !== h && a.role === 'late') || null;
    const buddy = adc || allies.filter(a => a !== h).sort((a, b) => hyp(a.x - h.x, a.z - h.z) - hyp(b.x - h.x, b.z - h.z))[0];
    if (!buddy) return false;
    const foes = this.heroes.filter(e => e.team !== h.team && !e.dead && this.seen(h.team, e.x, e.z, e));
    const fr = a => (a.hp + (a.sh[1] > t && a.sh[0] > 0 ? a.sh[0] : 0)) / a.maxhp, dist = (a, b) => hyp(a.x - b.x, a.z - b.z);
    const press = (a, r) => foes.find(e => dist(e, a) < r), go = (i, a) => this.botGo(h, i, a.x, a.z, a.id);
    let hurt = null, hf = 9; for (const a of allies) if (dist(a, h) <= HR && fr(a) < hf) { hf = fr(a); hurt = a; }
    let acted = false;
    if (hurt && hf < .25 && press(hurt, 26)) acted = (hurt !== h && go(23, hurt)) || (hurt !== h && dist(hurt, h) > 10 && go(22, hurt)) || go(15, hurt) || go(12, hurt);   // emergency: invulnerable / pull out / shield / heal
    if (!acted && hurt && hf < .72) acted = go(12, hurt) || (hf < .45 && go(15, hurt));                                                                                    // heal the most hurt ally
    if (!acted) { const cand = adc ? [adc, ...allies.filter(a => a !== adc)] : allies; for (const a of cand) if (dist(a, h) <= HR && a.sh[1] <= t && fr(a) < .95 && press(a, 24)) { acted = go(15, a); if (acted) break; } }   // shield whoever is being pressured (marksman first)
    if (!acted) { const hurtN = allies.filter(a => dist(a, h) < 16 && fr(a) < .75); if (hurtN.length >= 2) { const cx = hurtN.reduce((q, a) => q + a.x, 0) / hurtN.length, cz = hurtN.reduce((q, a) => q + a.z, 0) / hurtN.length; acted = this.botGo(h, 13, cx, cz, 0); }
      const low2 = allies.filter(a => dist(a, h) < 20 && fr(a) < .5); if (!acted && low2.length >= 2 && foes.length) acted = this.botGo(h, 14, low2[0].x, low2[0].z, 0) || this.botGo(h, 17, low2[0].x, low2[0].z, 0); }   // Radiant Aura / Life Spring / Refuge Dome
    if (!acted && adc && dist(adc, h) <= HR && foes.some(e => dist(e, adc) < 24)) acted = this.botGo(h, 16, adc.x, adc.z, 0);   // Bulwark over the marksman while it fights
    if (!acted && h.mp > h.maxmp * .3) { let e = null, bd = 1e9; for (const x of foes) { const d = dist(x, h); if (d < bd && (d < 34) && (dist(x, buddy) < 26 || d < 18)) { bd = d; e = x; } }
      if (e) acted = this.botGo(h, 21, e.x, e.z, e.id) || this.botGo(h, 19, e.x, e.z, e.id) || (foes.filter(x => dist(x, e) < 12).length >= 2 && this.botGo(h, 20, e.x, e.z, e.id)); }   // Binding Light, Weakening Curse, Time Warp
    // --- movement: shadow the marksman; run to a badly hurt ally that is out of reach; basic-attack enemies close to the buddy
    let mv = buddy; let mf = .65; for (const a of allies) if (a !== h && fr(a) < mf && press(a, 20) && dist(a, h) < 60) { mv = a; mf = fr(a); }
    const dMv = dist(mv, h), atk = this.atkRng(h); let tgt = null, bd = 1e9;
    for (const e of foes) { const dm = dist(e, h); if (dist(e, buddy) < 22 && dm < atk + 3 && dm < bd) { bd = dm; tgt = e; } }
    if (tgt && dMv < 14) h.chase = tgt.id;
    else { h.chase = 0; if (dMv > 5 && (!h.path.length || t - (h.pathT || 0) > 1)) { const k = (press(mv, 20) ? 8 : 3) / Math.max(1, hyp(f[0] - mv.x, f[1] - mv.z)); h.path = findPath(h.x, h.z, mv.x + (f[0] - mv.x) * k + rnd(-1, 1), mv.z + (f[1] - mv.z) * k + rnd(-1, 1)); h.pathT = t; } }
    return true;
  }
  // ---------- BASE DEFENSE: once an own inhibitor is down, come home whenever enemies push in ----------
  baseThreat(team) {
    const C = this.thr || (this.thr = []); if (C[team] && this.t < C[team].until) return C[team].v;
    let v = null; const down = this.blds.filter(b => b.team === team && b.kind === 'i' && !b.alive);
    if (down.length) {
      const n = NEX[team], R = Math.max(...this.blds.filter(b => b.team === team && b.kind === 'i').map(b => hyp(b.x - n[0], b.z - n[1]))) + 25, inR = u => hyp(u.x - n[0], u.z - n[1]) < R;
      const mins = this.minions.filter(m => m.team !== team && m.hp > 0 && inR(m)), foes = this.heroes.filter(e => e.team !== team && !e.dead && inR(e) && this.seen(team, e.x, e.z, e));
      if (foes.length || mins.length >= 9 || mins.some(m => hyp(m.x - n[0], m.z - n[1]) < 30)) v = { n, R, mins, foes };   // a few stray minions do not call everyone home
    }
    C[team] = { until: this.t + .5, v }; return v;
  }
  botClear(h, tg, d) {   // normal damage spells on monsters / minions; third spells are saved for champions
    if (h.mp < h.maxmp * .3) return;
    const base = this.base(h);
    for (let i = base; i < base + 12; i++) { const a = SPELLS[i]; if (i % 3 !== 2 && ['line', 'circle', 'zap', 'burst', 'lbuf'].includes(a.k) && d <= (a.rng || this.atkRng(h)) && this.botGo(h, i, tg.x, tg.z, tg.id)) return; }
  }
  // way home that avoids standing enemy turrets, visible enemies and enemy waves: jungle when a lane is dangerous, the lane when it is clear
  escapePath(h) {
    const f = FOUNT[h.team], bad = [];
    for (const b of this.blds) if (b.team !== h.team && b.alive && b.kind === 't') bad.push([b.x, b.z, b.range + 3, 25]);
    for (const e of this.heroes) if (e.team !== h.team && !e.dead && this.seen(h.team, e.x, e.z, e)) bad.push([e.x, e.z, 18, 8]);
    for (const m of this.minions) if (m.team !== h.team && hyp(m.x - h.x, m.z - h.z) < 70) bad.push([m.x, m.z, 9, 3]);
    return findPath(h.x, h.z, f[0], f[1], (x, z) => { let c = 0; for (const [bx, bz, r, w] of bad) if ((x - bx) * (x - bx) + (z - bz) * (z - bz) < r * r && w > c) c = w; return c; });
  }
  // chase freely, but pass at most 2 standing enemy turrets, never into the core, and break off when nearly dead
  botNoOverchase(h) {
    const t = this.t, e = h.chase && this.heroes.find(q => q.id === h.chase && q.team !== h.team);
    const zone = this.blds.filter(b => b.team !== h.team && b.alive && b.kind === 't' && hyp(h.x - b.x, h.z - b.z) < b.range + 2);
    if (!e) { if (!zone.length && t - (h.huntSeen || 0) > 4) { h.huntId = 0; h.passed = null; } return; }
    const d = hyp(e.x - h.x, e.z - h.z), inRange = d <= this.atkRng(h) + .5, n = NEX[1 - h.team];
    if (h.huntId !== e.id) { h.huntId = e.id; h.huntT = t; h.huntD = d; if (!h.passed || t - (h.huntSeen || 0) > 4) h.passed = new Set(); }
    h.huntSeen = t; for (const b of zone) h.passed.add(b.id);
    if (inRange || d < h.huntD - 3) { h.huntT = t; h.huntD = d; }   // still catching up: keep going
    const backed = this.minions.some(m => m.team === h.team && hyp(m.x - e.x, m.z - e.z) < 16);
    const tooDeep = h.passed.size > 2 || (hyp(e.x - n[0], e.z - n[1]) < 40 && !backed);
    const hurt = h.hp < h.maxhp * .3 && !(inRange && e.hp < h.hp);
    const lost = !inRange && t - h.huntT > 8;
    if (tooDeep || hurt || lost) h.noHunt = { id: e.id, until: t + 5 };
    if (h.noHunt && h.noHunt.id === e.id && h.noHunt.until > t) { h.chase = 0; if (tooDeep || hurt) { h.path = this.escapePath(h); h.pathT = t; } }
  }
  // the front leaves its lane to back up teammates who are fighting, and goes in first
  // CLASH: a 2v2 or bigger fight anywhere. The team shares one focus target, melee goes in together, ranged stays at max range
  clashFocus(team) {
    const C = this.clf || (this.clf = []); if (C[team] && this.t < C[team].until) return C[team].list;
    const gap = (a, b) => hyp(a.x - b.x, a.z - b.z), live = this.heroes.filter(h => !h.dead), list = [];
    for (const e of live) {
      if (e.team === team || e.inv > this.t || !this.seen(team, e.x, e.z, e)) continue;
      const ours = live.filter(a => a.team === team && !a.split && gap(a, e) < 24).length, theirs = live.filter(q => q.team === e.team && gap(q, e) < 18).length;
      if (ours < 2 || theirs < 2 || theirs > ours + 1) continue;
      const turret = this.blds.some(b => b.team !== team && b.alive && b.kind === 't' && gap(b, e) < b.range + 1);
      list.push({ e, score: (1 - e.hp / e.maxhp) * 60 + (e.role === 'late' || e.role === 'mage' ? 18 : e.role === 'support' ? 12 : 0) + ours * 6 - (turret ? 40 : 0), turret });
    }
    list.sort((a, b) => b.score - a.score); C[team] = { until: this.t + .5, list }; return list;
  }
  botClash(h, t, f) {
    const gap = (a, b) => hyp(a.x - b.x, a.z - b.z), p = this.obPlan && this.obPlan[h.team];
    if (p && p.foes.length && gap(h, p.camp) < 45) return false;   // objective fights keep their own formation
    const c = this.clashFocus(h.team).find(c => !c.e.dead && gap(h, c.e) < 34 && (!c.turret || c.e.hp < c.e.maxhp * .25 && h.hp > h.maxhp * .6));
    if (!c) return false;
    if (h.role === 'support') return this.botSupport(h, t, f);
    const e = c.e, d = gap(h, e), ranged = h.role === 'mage' || h.role === 'late', R = this.atkRng(h);
    this.botCast(h, e, d); if (h.chan || h.orb) return true;
    if (!ranged) { h.chase = e.id; return true; }
    if (d <= R + 1) { h.chase = e.id; return true; }
    const other = this.heroes.find(q => q.team !== h.team && !q.dead && gap(q, h) <= R && this.seen(h.team, q.x, q.z, q));
    if (other) { h.chase = other.id; return true; }   // hit what is in reach rather than walking into the front line
    this.botMove(h, e.x + (h.x - e.x) / d * (R - 1), e.z + (h.z - e.z) / d * (R - 1), f[0], f[1]); return true;
  }
  botAssist(h, t, f) {
    if (h.role !== 'front' || h.hp < h.maxhp * .4 || this.laneThreat(h)) return false;
    const gap = (a, b) => hyp(a.x - b.x, a.z - b.z), n = NEX[1 - h.team], p = this.obPlan && this.obPlan[h.team];
    if (p && p.foes.length) return false;   // a fight at the objective comes first
    const live = this.heroes.filter(q => !q.dead), foes = live.filter(e => e.team !== h.team && this.seen(h.team, e.x, e.z, e) && hyp(e.x - n[0], e.z - n[1]) > 50 && !(h.noHunt && h.noHunt.id === e.id && h.noHunt.until > t));
    let best = null, bd = p ? 50 : 70;   // while the team is taking an objective, only answer fights close by
    for (const a of live) {
      if (a === h || a.team !== h.team || gap(a, h) >= bd) continue;
      const near = foes.filter(e => gap(e, a) < 20); if (!near.length) continue;
      if (near.length > live.filter(q => q.team === h.team && q !== h && gap(q, a) < 30).length + 1) continue;   // hopeless fight: do not feed
      bd = gap(a, h); best = near.sort((x, y) => x.hp - y.hp)[0];
    }
    if (!best) return false;
    const d = gap(h, best);
    if (d < 30) { this.botCast(h, best, d); if (!h.chan && !h.orb) h.chase = best.id; } else this.botMove(h, best.x, best.z, f[0], f[1]);
    return true;
  }
  // makes sure every spell in the kit gets used: escapes, saves and heals first, then everything offensive in a fight
  botKit(h) {
    if (h.dead || h.chan || h.orb || h.rc > 0) return;
    const t = this.t, role = h.role || 'mage', hpf = h.hp / h.maxhp, f = FOUNT[h.team], dist = a => hyp(a.x - h.x, a.z - h.z);
    const foes = this.heroes.filter(e => e.team !== h.team && !e.dead && dist(e) < 44 && this.seen(h.team, e.x, e.z, e)).sort((a, b) => dist(a) - dist(b)), e = foes[0], d = e ? dist(e) : 1e9;
    const allies = this.heroes.filter(a => a.team === h.team && !a.dead && dist(a) < 46), fr = a => a.hp / a.maxhp, weak = allies.slice().sort((a, b) => fr(a) - fr(b))[0] || h;
    const go = (i, x = h.x, z = h.z, id = 0) => this.botGo(h, i, x, z, id), at = (i, u) => go(i, u.x, u.z, u.id);
    const home = () => { const L = hyp(f[0] - h.x, f[1] - h.z) || 1; return [h.x + (f[0] - h.x) / L * 14, h.z + (f[1] - h.z) / L * 14]; };
    const pressed = a => foes.some(q => hyp(q.x - a.x, q.z - a.z) < 18);
    if (role === 'mage') {
      if (hpf < .4 && d < 16 && go(6, ...home())) return;                                          // Wind Blink out
      if (e && hpf > .6 && fr(e) < .35 && d > 16 && d < 30 && !this.blds.some(b => b.team !== h.team && b.alive && b.kind === 't' && hyp(e.x - b.x, e.z - b.z) < b.range) && at(6, e)) return;   // or in to finish
      if (e && d < 30 && go(3, e.x + (h.x - e.x) * .25, e.z + (h.z - e.z) * .25)) return;          // Arcane Trap in their path
      if (d < 26 && hpf < .85 && go(7)) return;
    } else if (role === 'support') {
      if (fr(weak) < .35 && pressed(weak) && (at(23, weak) || weak !== h && dist(weak) > 12 && at(22, weak))) return;
      if (fr(weak) < .6 && (at(14, weak) || pressed(weak) && (at(17, weak) || at(13, weak)))) return;
      if (fr(weak) < .75 && h.mp > h.maxmp * .6 && go(18, weak.x, weak.z)) return;                                        // Life Drainer on a nearby tree
      if (e && allies.filter(a => pressed(a)).length >= 2 && at(20, weak)) return;
    } else if (role === 'late') {
      if (d < 14 && hpf < .7 && go(24, ...home())) return;
    } else if (role === 'jungle') {
      if (hpf < .3 && (d < 32 || t - (h.lastDmg || -9) < 2) && go(JGI.shell)) return;               // Shell when besieged and low
      if (hpf < .6 && d < 26 && (go(JGI.shd) || go(JGI.flock))) return;
    }
    if (!e) return;
    const base = ROLE_BASE[role], reach = this.atkRng(h);
    for (let i = base + 11; i >= base; i--) {   // big spells first
      const a = SPELLS[i], k = a.k;
      if (['line', 'circle', 'bh', 'vortex', 'hail', 'curse', 'jfd', 'jspl', 'jsong', 'jrect', 'jlaser', 'jcall', 'jclone', 'jmagma', 'jswarm'].includes(k)) { if (d <= (a.rng || 16) - 1 && at(i, e)) return; }
      else if (k === 'lbuf') { if (d <= reach + 4 && at(i, e)) return; }
      else if (['zap', 'burst', 'hurr', 'cyl', 'fbuf', 'jflock'].includes(k)) { if (d <= 12 && at(i, e)) return; }
      else if (a.leapy && role === 'front') { if (hpf > .5 && d > 7 && d <= (a.dist || 14) + 3 && at(i, e)) return; }   // Titan Leap in
    }
  }
  // big spells get first call on mana, before the cheaper ones spend it
  botUlt(h) {
    if (h.dead || h.chan || h.orb || h.rc > 0) return;
    const gap = (a, b) => hyp(a.x - b.x, a.z - b.z), foes = this.heroes.filter(e => e.team !== h.team && !e.dead && gap(e, h) < 44 && this.seen(h.team, e.x, e.z, e));
    if (!foes.length) return;
    if (h.role === 'late') {
      const e = foes.find(q => gap(q, h) <= this.atkRng(h) + 3); if (!e) return;
      if (h.hp < h.maxhp * .75 && this.botGo(h, 32, h.x, h.z, 0)) return;   // Crimson Pact
      this.botGo(h, 29, h.x, h.z, 0);                                       // Deadeye
    } else if (h.role === 'support') {
      const a = this.heroes.find(a => a.team === h.team && !a.dead && a.hp < a.maxhp * .55 && gap(a, h) < 36 && foes.some(e => gap(e, a) < 18));
      if (a && this.botGo(h, 23, a.x, a.z, a.id)) return;                   // Divine Intervention
      const b = this.heroes.find(a => a !== h && a.team === h.team && !a.dead && a.hp < a.maxhp * .65 && gap(a, h) > 9 && gap(a, h) < 50 && foes.some(e => gap(e, a) < 16));
      if (b) this.botGo(h, 22, b.x, b.z, b.id);                             // Rescue Pull
    }
  }
  // ---------- PUSH: group on one lane and take turrets, inhibitor, core ----------
  sieging(team) {
    const C = this.sg || (this.sg = []); if (C[team] && this.t < C[team].until) return C[team].v;
    const foe = 1 - team, dead = this.heroes.filter(h => h.team === foe && h.dead).length, fallen = this.blds.filter(b => b.team === foe && !b.alive);
    let v = null;
    const inhibDown = fallen.some(b => b.kind === 'i');
    const wavePhase = (this.t >= 1200 || inhibDown) && this.t % 150 < 90;   // 90 s grouped, 60 s back in own lanes
    const trade = this.t > 420 && !(this.obPlan && this.obPlan[team]) && this.camps.some(c => (c.kind === 'dragon' || c.kind === 'drovalt') && c.mons.length && this.heroes.filter(e => e.team === foe && !e.dead && hyp(e.x - c.x, e.z - c.z) < 36 && this.seen(team, e.x, e.z, e)).length >= 3);
    if (trade || (this.t > 420 && dead >= 3) || (this.t > 420 && dead >= 2) || wavePhase) {
      const open = this.blds.filter(b => b.team === foe && b.alive && this.targetable(b)), prev = C[team] && C[team].v;
      // core first, then base turrets, then the lane that is furthest broken (stick with the current target's lane)
      const worth = b => b.kind === 'n' ? 100 : b.lane === 'nex' ? 90 : fallen.filter(q => q.lane === b.lane).length * 10 + (b.kind === 'i' ? 5 : 0) + (prev && prev.lane === b.lane ? 3 : 0) + (b.lane === 'mid' ? 1 : 0) + b.maxhp / Math.max(1, b.hp);
      const tgt = open.sort((a, b) => worth(b) - worth(a))[0];
      if (tgt) v = { tgt, lane: tgt.lane, allIn: dead >= 3 };
    }
    C[team] = { until: this.t + 1, v }; return v;
  }
  // SUPPORT HEALING: checked every AI tick, whatever else the bot is doing. Allies under attack come first.
  botHeal(h) {
    if (h.dead || h.chan || h.stun > this.t) return;
    const t = this.t, gap = (a, b) => hyp(a.x - b.x, a.z - b.z), fr = a => a.hp / a.maxhp, mana = h.mp / h.maxmp;
    const foes = this.heroes.filter(e => e.team !== h.team && !e.dead && this.seen(h.team, e.x, e.z, e));
    const fighting = a => t - (a.lastDmg || -9) < 3 || foes.some(e => gap(e, a) < 18);
    const hurt = this.heroes.filter(a => a.team === h.team && !a.dead && gap(a, h) <= 44 && fr(a) < .92).sort((a, b) => (fr(a) - (fighting(a) ? .25 : 0)) - (fr(b) - (fighting(b) ? .25 : 0)));
    const a = hurt[0]; if (!a || (h.rc > 0 && fr(a) > .5)) return;
    const go = (i, u) => { const ok = this.botGo(h, i, u.x, u.z, u.id); if (ok) h.rc = 0; return ok; };
    const group = hurt.filter(q => fighting(q) && gap(q, a) < 12);
    if (group.length >= 2 && group.filter(q => fr(q) < .55).length >= 2 && go(14, a)) return;   // Life Spring
    if (group.length >= 2 && go(13, a)) return;                                                 // Radiant Aura
    if (fr(a) < (mana > .35 ? .92 : .65) && go(12, a)) return;                                  // Mending Light
    if (fighting(a) && fr(a) < .7) go(15, a);                                                   // shield while the heal recharges
  }
  // LANE HELP: with its own lane safe, a bot joins an allied wave that is already at an enemy turret / inhibitor / core
  helpTarget(h) {
    const t = this.t, gap = (a, b) => hyp(a.x - b.x, a.z - b.z);
    if (h.hp < h.maxhp * .55 || this.laneThreat(h)) { h.help = null; return null; }
    const open = this.blds.filter(b => b.team !== h.team && b.alive && this.targetable(b));
    const wave = b => this.minions.filter(m => m.team === h.team && gap(m, b) < 22).length;
    const cur = h.help && open.find(b => b.id === h.help.id);
    if (cur && (t < h.help.until || wave(cur))) return { tgt: cur, lane: cur.lane };
    h.help = null;
    if (open.some(b => b.lane === h.lane && wave(b))) return null;   // own lane can be pushed right now
    const ownBroken = this.blds.some(b => b.team !== h.team && b.lane === h.lane && !b.alive);
    if ((h.role === 'late' || h.role === 'support') && !ownBroken && t < 900) return null;   // the bot lane keeps farming early
    let best = null, bs = 0;
    for (const b of open) {
      const w = wave(b), d = gap(h, b); if (!w || d > (t < 600 ? 110 : 180)) continue;
      if (this.heroes.filter(a => a !== h && a.team === h.team && a.help && a.help.id === b.id).length >= 2) continue;
      const foes = this.heroes.filter(e => e.team !== h.team && !e.dead && gap(e, b) < 25 && this.seen(h.team, e.x, e.z, e)).length;
      const mates = this.heroes.filter(a => a !== h && a.team === h.team && !a.dead && gap(a, b) < 35).length;
      if (foes > mates + 1) continue;
      const sc = 100 + w * 8 + mates * 12 - foes * 25 - d * .4 + (1 - b.hp / b.maxhp) * 40 + (b.kind !== 't' ? 25 : 0);
      if (sc > bs) { bs = sc; best = b; }
    }
    if (!best) return null;
    h.help = { id: best.id, until: t + 8 }; return { tgt: best, lane: best.lane };
  }
  botSiege(h, t, f, s = this.sieging(h.team)) {
    if (!s || h.hp < h.maxhp * .35) return false;
    const b = s.tgt, p = this.obPlan && this.obPlan[h.team]; if (!b.alive || !this.targetable(b)) return false;
    // only Drovalt is worth leaving the push for, and only while their base is still shut and the game is young
    if (p && p.camp.kind === 'drovalt' && this.t < 1200 && !s.allIn && !this.blds.some(q => q.team !== h.team && q.kind === 'i' && !q.alive)) return false;
    if (h.role !== 'support' && h.role !== 'jungle' && !s.allIn && h.lane !== s.lane && this.laneThreat(h)) return false;
    const gap = (a, c) => hyp(a.x - c.x, a.z - c.z), d = gap(h, b), reach = this.atkRng(h) + (b.r || 2);
    const e = this.heroes.filter(q => q.team !== h.team && !q.dead && gap(q, h) < 24 && this.seen(h.team, q.x, q.z, q)).sort((x, y) => x.hp - y.hp)[0];
    const group = this.heroes.filter(a => a.team === h.team && !a.dead && gap(a, b) < 40).length;
    const wave = this.minions.some(m => m.team === h.team && gap(m, b) < (b.range || 10) + 3);
    const safe = b.kind !== 't' || wave || s.allIn || (group >= (this.t > 1200 ? 2 : 3) && h.hp > h.maxhp * (this.t > 1200 ? .4 : .55));
    if (b.kind === 'n' && d < reach + 14 && (s.allIn || !e || gap(h, e) > 9)) { h.chase = b.id; return true; }   // the core comes before fighting
    if (e) { this.botCast(h, e, gap(h, e)); if (h.chan || h.orb) return true; if (gap(h, e) <= this.atkRng(h) + 3 && (safe || gap(e, b) > (b.range || 0) + 2)) { h.chase = e.id; return true; } }
    if (safe && d < reach + 14) { h.chase = b.id; return true; }
    const L = hyp(f[0] - b.x, f[1] - b.z) || 1, back = safe ? 0 : (b.range || 10) + 5;   // no wave yet: wait just outside turret range
    this.botMove(h, b.x + (f[0] - b.x) / L * back, b.z + (f[1] - b.z) / L * back, f[0], f[1]); return true;
  }
  // enemy minions at one of our standing turrets / inhibitor in this bot's own lane
  laneThreat(h) {
    const mine = this.blds.filter(b => b.team === h.team && b.alive && b.lane === h.lane);
    return this.minions.some(m => m.team !== h.team && m.hp > 0 && mine.some(b => hyp(m.x - b.x, m.z - b.z) < 24));
  }
  // each bot has its own temper, so they do not all act alike
  style(h) { return h.sty || (h.sty = { bold: .8 + Math.random() * .4, roam: 20 + Math.random() * 25, side: Math.random() < .5 ? 1 : -1 }); }
  // ROTATION: with its own lane safe, the mage / front / jungle goes hunting a weak or lonely enemy, coming in from the side
  botRoam(h, t, f) {
    if (!['mage', 'front', 'jungle'].includes(h.role)) return false;
    const st = this.style(h), gap = (a, b) => hyp(a.x - b.x, a.z - b.z), n = NEX[1 - h.team];
    const drop = () => { h.roam = null; h.roamCd = t + st.roam; return false; };
    let e = h.roam && this.heroes.find(q => q.id === h.roam.id);
    if (h.roam && (!e || e.dead || t > h.roam.until || h.hp < h.maxhp * .45 || !this.seen(h.team, e.x, e.z, e) || (h.noHunt && h.noHunt.id === e.id && h.noHunt.until > t))) return drop();
    if (!h.roam) {
      if (t < 150 || t < (h.roamCd || 0) || h.hp < h.maxhp * .65 / st.bold || h.mp < h.maxmp * .35 || this.laneThreat(h)) return false;
      let bs = 0;
      for (const q of this.heroes) {
        if (q.team === h.team || q.dead || gap(q, h) > 85 || !this.seen(h.team, q.x, q.z, q) || hyp(q.x - n[0], q.z - n[1]) < 70) continue;
        if (this.blds.some(b => b.team !== h.team && b.alive && b.kind === 't' && gap(q, b) < b.range + 3)) continue;
        const friends = this.heroes.filter(a => a !== h && a.team === h.team && !a.dead && gap(a, q) < 28).length, guards = this.heroes.filter(a => a !== q && a.team === q.team && !a.dead && gap(a, q) < 22).length;
        if (guards > friends) continue;   // only take fights the numbers favour
        const sc = (1 - q.hp / q.maxhp) * 60 + friends * 20 - guards * 25 + (h.lvl - q.lvl) * 6 + 30 * st.bold - gap(q, h) * .45;
        if (sc > bs) { bs = sc; e = q; }
      }
      if (!e || bs < 22) return false;
      h.roam = { id: e.id, until: t + 10 };
    }
    const d = gap(h, e);
    if (d < 26) { this.botCast(h, e, d); if (!h.chan && !h.orb) h.chase = e.id; return true; }
    const ux = (e.x - h.x) / d, uz = (e.z - h.z) / d;   // swing wide, then close in
    this.botMove(h, e.x - uz * 10 * st.side, e.z + ux * 10 * st.side, e.x, e.z); return true;
  }
  // KITE: ranged bots step back from a melee enemy between attacks
  botKite(h) {
    if (h.dead || h.chan || h.orb || h.rc > 0 || !['mage', 'late', 'support'].includes(h.role) || !(h.atkT > .3)) return;
    const e = this.heroes.find(q => q.team !== h.team && !q.dead && this.atkRng(q) < 6 && hyp(q.x - h.x, q.z - h.z) < 8 && this.seen(h.team, q.x, q.z, q));
    if (!e) return;
    const L = hyp(h.x - e.x, h.z - e.z) || 1, s = this.style(h).side * .5, ux = (h.x - e.x) / L, uz = (h.z - e.z) / L, x = h.x + (ux - uz * s) * 6, z = h.z + (uz + ux * s) * 6;
    if (blockedAt(x, z) || this.blds.some(b => b.team !== h.team && b.alive && b.kind === 't' && hyp(x - b.x, z - b.z) < b.range + 1)) return;
    h.chase = 0; h.path = [[x, z]]; h.pathT = this.t;
  }
  botDefend(h, t, f) {
    const d = this.baseThreat(h.team); if (!d) return false;
    const dist = u => hyp(u.x - h.x, u.z - h.z), toNex = u => hyp(u.x - d.n[0], u.z - d.n[1]);
    if (hyp(h.x - d.n[0], h.z - d.n[1]) > d.R + 15) {   // far away: recall if it is safe, otherwise run home
      const near = this.heroes.some(e => e.team !== h.team && !e.dead && dist(e) < 38 && this.seen(h.team, e.x, e.z, e));
      if (!near && hyp(h.x - f[0], h.z - f[1]) > 100) { h.rc = 10; h.path = []; h.chase = 0; this.emit({ k: 'rcs', id: h.id, x: r1(h.x), z: r1(h.z) }, h.x, h.z, h.team); }
      else this.botMove(h, d.n[0], d.n[1], f[0], f[1]);
      return true;
    }
    let foe = null; for (const e of d.foes) if (!e.dead && dist(e) < 24 && (!foe || e.hp < foe.hp)) foe = e;
    let min = null, ms = 1e9; for (const m of d.mins) if (m.hp > 0) { const sc = dist(m) * .6 + toNex(m); if (sc < ms) { ms = sc; min = m; } }   // the wave closest to the nexus first
    const tank = h.role === 'front' || h.role === 'jungle';
    const tg = foe && (tank || !min || dist(foe) <= this.atkRng(h) + 2) ? foe : min || d.foes.find(e => !e.dead);
    if (!tg) return false;
    if (tg.cls === 'h') { if (dist(tg) < 34) this.botCast(h, tg, dist(tg)); }
    else this.botClear(h, tg, dist(tg));
    if (h.chan || h.orb) return true;
    h.chase = tg.id; return true;
  }

  // ---------- TEAM OBJECTIVE brain (Dragon / Drovalt): start, zone, teamfight, finish ----------
  obPlan_(team) {
    const t = this.t, P = this.obPlan || (this.obPlan = [null, null]), N = this.obNext || (this.obNext = [0, 0]), C = this.obCool || (this.obCool = [{}, {}]);
    if (t < N[team]) return P[team]; N[team] = t + .5;
    if (this.baseThreat(team)) return (P[team] = null);   // defending the base comes first
    const near = (h, c, r) => !h.dead && hyp(h.x - c.x, h.z - c.z) < r;
    const bots = this.heroes.filter(h => h.team === team && h.bot && !h.rsv && !h.split);
    for (const h of bots) { const r = h.hp / h.maxhp; if (h.dead || r < .35) h.obOut = true; else if (r > .65) h.obOut = false; }   // back out / rejoin (hysteresis)
    const ready = bots.filter(h => !h.dead && !h.obOut), lvl = ready.reduce((a, h) => a + h.lvl, 0) / (ready.length || 1);
    const foesAt = c => this.heroes.filter(e => e.team !== team && near(e, c, 36) && this.seen(team, e.x, e.z, e));
    let best = null, bs = 0;
    for (const c of this.camps) {
      if (c.kind !== 'dragon' && c.kind !== 'drovalt') continue;
      const up = c.mons.length > 0, cur = P[team] && P[team].camp === c;
      if ((!up && !(c.respT < 25 && t > 100)) || (C[team][c.kind] || 0) > t) continue;
      const foes = foesAt(c), mates = this.heroes.filter(a => a.team === team && !(a.bot && a.obOut) && near(a, c, 36));
      const humans = mates.filter(a => !a.bot).length, power = ready.length + humans;
      const started = c.mons.some(m => m.hit && t - m.hit < 6), oursOn = started && mates.length > 0;
      if (!ready.some(h => h.role !== 'support')) continue;   // support never goes alone
      if (foes.length > power + 1) { if (cur) C[team][c.kind] = t + 20; continue; }   // badly outnumbered: give it up for now
      const need = c.kind === 'dragon' ? 6 : 10;
      // once committed, whoever is left keeps going while the zone is empty
      const go = (cur && (!foes.length || power >= foes.length - 1)) || oursOn || (foes.length && up && power >= 2) || (ready.length >= Math.min(3, bots.length) && lvl >= need) || (up && ready.length >= 2 && this.heroes.filter(e => e.team !== team && e.dead).length >= 2);
      if (!go) continue;
      const sc = (cur ? 4 : 0) + (oursOn ? 5 : 0) + (foes.length ? 3 : 0) + (c.kind === 'drovalt' ? 2 : 1) + (up ? 2 : 0);
      if (sc > bs) { bs = sc; best = { camp: c, foes }; }
    }
    if (best) {
      const c = best.camp, rank = { front: 0, jungle: 1, mage: 2, late: 3, support: 4 };
      best.lead = ready.slice().sort((a, b) => rank[a.role] - rank[b.role])[0];   // front leads; if it backs out, the next toughest
      let fs = -1e9; for (const e of best.foes) { const sc = (1 - e.hp / e.maxhp) * 50 + (e.role !== 'front' ? 12 : 0) - hyp(e.x - best.lead.x, e.z - best.lead.z) * .8; if (sc > fs) { fs = sc; best.focus = e; } }
      // hand monster aggro from a retreating champion to the leader, so the camp does not reset
      for (const m of c.mons) { const cur = m.tg && this.byId(m.tg); if (cur && cur.team === team && cur.obOut && near(best.lead, c, 16)) m.tg = best.lead.id; }
    }
    return (P[team] = best);
  }
  botMove(h, x, z, cx, cz) {   // walk to a formation spot; spots inside walls slide toward (cx, cz)
    for (let i = 0; i < 6 && blockedAt(x, z); i++) { x += (cx - x) * .3; z += (cz - z) * .3; }
    h.chase = 0;
    if (hyp(x - h.x, z - h.z) < 2) { h.path = []; return; }
    if (!h.path.length || this.t - (h.pathT || 0) > .8) { h.path = findPath(h.x, h.z, x, z); h.pathT = this.t; }
  }
  // SPLIT PUSH: while the team takes Dragon / Drovalt, one fighter (or mage) pressures the far side lane
  splitPlan(team) {
    const P = this.spl || (this.spl = []), cur = P[team]; if (cur && this.t < cur.until) return cur;
    const gap = (a, b) => hyp(a.x - b.x, a.z - b.z), p = this.obPlan && this.obPlan[team];
    let id = 0, lane = null;
    if (p && this.t > 300 && !this.sieging(team)) {
      const c = p.camp, mates = this.heroes.filter(a => a.team === team && !a.dead);
      if (mates.length >= 4 && p.foes.length < mates.length - 1) {
        const ok = h => h.bot && !h.rsv && h.hp > h.maxhp * (cur && cur.id === h.id ? .4 : .65);
        const h = mates.find(a => a.role === 'front' && ok(a)) || mates.find(a => a.role === 'mage' && ok(a));
        const far = ln => Math.min(...LANES[ln].map(q => hyp(q[0] - c.x, q[1] - c.z)));
        const l = ['top', 'bot'].sort((a, b) => far(b) - far(a)).find(ln => this.minions.some(m => m.team === team && m.ln === ln) && this.blds.some(b => b.team !== team && b.alive && b.lane === ln && this.targetable(b)));
        if (h && l) { id = h.id; lane = l; }
      }
    }
    for (const h of this.heroes) if (h.team === team) h.split = h.id === id;
    return (P[team] = { id, lane, until: this.t + 1 });
  }
  botSplit(h, t, f) {
    const s = this.splitPlan(h.team); if (s.id !== h.id) return false;
    const gap = (a, b) => hyp(a.x - b.x, a.z - b.z), p = this.obPlan[h.team]; if (!p) return false;
    if (p.foes.length && gap(h, p.camp) < 70) { h.split = false; return false; }   // a fight it can reach: rejoin
    const foes = this.heroes.filter(e => e.team !== h.team && !e.dead), near = foes.filter(e => this.seen(h.team, e.x, e.z, e) && gap(e, h) < 30);
    const b = this.blds.filter(b => b.team !== h.team && b.alive && b.lane === s.lane && this.targetable(b))[0]; if (!b) return false;
    const wave = this.minions.filter(m => m.team === h.team && m.ln === s.lane).sort((x, y) => y.wp - x.wp)[0];
    const missing = foes.filter(e => !this.seen(h.team, e.x, e.z, e)).length, deep = gap(h, NEX[1 - h.team] && { x: NEX[1 - h.team][0], z: NEX[1 - h.team][1] }) < gap(h, { x: f[0], z: f[1] });
    if (near.length >= 2 || (deep && missing >= 3)) { h.chase = 0; if (!h.path.length || t - (h.pathT || 0) > 1) { h.path = this.escapePath(h); h.pathT = t; } return true; }   // danger: get out
    if (near.length) { this.botCast(h, near[0], gap(h, near[0])); if (!h.chan && !h.orb) h.chase = near[0].id; return true; }
    const covered = this.minions.some(m => m.team === h.team && gap(m, b) < (b.range || 10) + 3);
    if (covered && gap(h, b) < 30) { h.chase = b.id; return true; }
    const m = this.minions.find(m => m.team !== h.team && m.hp > 0 && gap(m, h) < 14 && gap(m, b) > (b.range || 0) + 2);
    if (m) { this.botClear(h, m, gap(h, m)); h.chase = m.id; return true; }
    if (wave && (b.kind !== 't' || gap(wave, b) > b.range + 2)) this.botMove(h, wave.x, wave.z, f[0], f[1]);
    else { const l = hyp(f[0] - b.x, f[1] - b.z) || 1, r = (b.range || 10) + 5; this.botMove(h, b.x + (f[0] - b.x) / l * r, b.z + (f[1] - b.z) / l * r, f[0], f[1]); }
    return true;
  }
  // REGROUP: before the fight starts, finish the wave, heal up, then gather in front of the pit and go in together
  botRegroup(h, p, f) {
    const c = p.camp, t = this.t, gap = a => hyp(a.x - c.x, a.z - c.z);
    if (p.foes.length || c.mons.some(m => m.hit && t - m.hit < 6) || gap(h) < 18) return false;
    const foe = this.heroes.some(e => e.team !== h.team && !e.dead && hyp(e.x - h.x, e.z - h.z) < 38 && this.seen(h.team, e.x, e.z, e));
    if (!foe && gap(h) > 40) {
      if ((h.hp < h.maxhp * .55 || h.mp < h.maxmp * .25) && hyp(h.x - f[0], h.z - f[1]) > 80) { h.rc = 10; h.path = []; h.chase = 0; this.emit({ k: 'rcs', id: h.id, x: r1(h.x), z: r1(h.z) }, h.x, h.z, h.team); return true; }
      const m = !c.mons.length && c.respT > 12 && this.minions.find(m => m.team !== h.team && m.hp > 0 && hyp(m.x - h.x, m.z - h.z) < 14);
      if (m) { this.botClear(h, m, hyp(m.x - h.x, m.z - h.z)); h.chase = m.id; return true; }
    }
    if (this.heroes.filter(a => a.team === h.team && !a.dead && !a.split && gap(a) < 30).length >= 3) return false;
    const l = hyp(f[0] - c.x, f[1] - c.z) || 1;
    this.botMove(h, c.x + (f[0] - c.x) / l * 22, c.z + (f[1] - c.z) / l * 22, c.x, c.z); return true;
  }
  // outnumbered by two or more: fall back instead of feeding
  // CLASH: 2v2 or bigger. Everyone judges the same odds and focuses the same target; objectives, defending and pushing all use it.
  botClash(h, t, f) {
    const gap = (a, b) => hyp(a.x - b.x, a.z - b.z);
    const vis = this.heroes.filter(e => e.team !== h.team && !e.dead && this.seen(h.team, e.x, e.z, e));
    let c = null, cd = 45; for (const e of vis) { const d = gap(e, h); if (d < cd) { cd = d; c = e; } }
    if (!c) return false;
    const foes = vis.filter(e => gap(e, c) < 20), allies = this.heroes.filter(a => a.team === h.team && !a.dead && gap(a, c) < 32);
    if (!allies.includes(h)) allies.push(h);
    if (foes.length < 2 || allies.length < 2) return false;   // small skirmishes keep the normal logic
    const core = this.blds.find(b => b.team !== h.team && b.kind === 'n' && b.alive && this.targetable(b));
    if (core && gap(h, core) < this.atkRng(h) + 18) return false;   // finishing the game comes first
    const pit = this.camps.find(q => (q.kind === 'dragon' || q.kind === 'drovalt') && q.mons.length && gap(q, c) < 40);
    if (pit && h.role === 'jungle' && gap(h, pit) < 22 && pit.mons.some(m => m.hp > 0 && m.hp < m.maxhp * .3)) return false;   // secure the monster
    const power = l => l.reduce((n, u) => n + (.35 + .65 * u.hp / u.maxhp) * (1 + u.lvl * .08 + u.items.length * .1), 0);
    const home = this.blds.some(b => b.team === h.team && b.alive && gap(b, c) < 24), odds = power(allies) / power(foes);
    const fight = odds >= (home ? .7 : pit ? .8 : .9);
    const score = e => e.hp / e.maxhp * 100 + (e.role === 'front' ? 30 : 0) + gap(e, c) * .5;   // same answer for every teammate
    let tg = foes.slice().sort((a, b) => score(a) - score(b))[0];
    const role = h.role || 'mage', R = this.atkRng(h), ranged = role === 'mage' || role === 'late';
    if (role === 'support') { this.botSupport(h, t, f); return true; }
    if (ranged && gap(h, tg) > R) tg = foes.find(e => gap(h, e) <= R) || tg;   // hit what is in reach, do not walk past the enemy front
    const d = gap(h, tg), away = (from, r) => { const l = hyp(f[0] - from.x, f[1] - from.z) || 1; this.botMove(h, from.x + (f[0] - from.x) / l * r, from.z + (f[1] - from.z) / l * r, f[0], f[1]); };
    if (d < 34) this.botCast(h, tg, d);
    if (h.chan || h.orb) return true;
    if (!fight) {   // losing fight: give ground while poking
      if (ranged && d <= R && d > 9) h.chase = tg.id; else away(h, 14);
      return true;
    }
    const dive = odds < 1.6 && this.blds.some(b => b.team !== h.team && b.alive && b.kind === 't' && gap(b, tg) < b.range && !this.minions.some(m => m.team === h.team && gap(m, b) < b.range));
    if (dive) { if (ranged && d <= R) h.chase = tg.id; else { const b = this.blds.find(b => b.team !== h.team && b.alive && b.kind === 't' && gap(b, tg) < b.range); away(b, b.range + 4); } return true; }
    const tank = allies.find(a => a !== h && a.role === 'front' && a.hp > a.maxhp * .35);
    if (role === 'jungle' && tank && gap(tank, tg) > 14 && d > 10) { this.botMove(h, tank.x, tank.z, c.x, c.z); return true; }   // follow the fighter in
    if (ranged && d > R) { const l = d || 1; this.botMove(h, tg.x + (h.x - tg.x) / l * (R - 1), tg.z + (h.z - tg.z) / l * (R - 1), f[0], f[1]); return true; }
    h.chase = tg.id; return true;
  }
  botRetreat(h, t) {
    if (h.hp > h.maxhp * .75) return false;
    const near = (a, r) => !a.dead && hyp(a.x - h.x, a.z - h.z) < r;
    const foes = this.heroes.filter(e => e.team !== h.team && near(e, 22) && this.seen(h.team, e.x, e.z, e)).length;
    if (foes < 2 || foes < this.heroes.filter(a => a.team === h.team && near(a, 26)).length + 2) return false;
    h.chase = 0; if (!h.path.length || t - (h.pathT || 0) > 1) { h.path = this.escapePath(h); h.pathT = t; } return true;
  }
  botObjective(h, t, f) {
    const p = this.obPlan_(h.team); if (!p) return false;
    const c = p.camp, role = h.role || 'mage';
    if (h.obOut) { if (hyp(h.x - c.x, h.z - c.z) > 40) return false; this.botMove(h, f[0], f[1], f[0], f[1]); return true; }
    if (this.botRegroup(h, p, f)) return true;
    const lead = p.lead, isLead = h === lead, dl = (a, b) => hyp(a.x - b.x, a.z - b.z);
    const e = p.focus && !p.focus.dead ? p.focus : p.foes.find(q => !q.dead);
    // direction the threat comes from
    const tp = e || { x: FOUNT[1 - h.team][0], z: FOUNT[1 - h.team][1] };
    const ox = e ? lead.x : c.x, oz = e ? lead.z : c.z, L = hyp(tp.x - ox, tp.z - oz) || 1, ux = (tp.x - ox) / L, uz = (tp.z - oz) / L;
    // [distance toward the threat, sideways] : front first, carries and support behind
    const [fw, sd] = e ? { front: [3, 0], jungle: [-3, 7], mage: [-9, -5], late: [-10, 4], support: [-12, 0] }[role] : { front: [10, 0], jungle: [6, 7], mage: [1, -6], late: [0, 6], support: [-3, 0] }[role];
    const sx = ox + ux * (isLead && e ? 3 : fw) - uz * sd, sz = oz + uz * (isLead && e ? 3 : fw) + ux * sd;
    if (role === 'support') {   // stay with the nearest teammate on the way in
      const mate = this.heroes.filter(a => a !== h && a.team === h.team && !a.dead && !(a.bot && a.obOut) && a.role !== 'support').sort((a, b) => dl(a, c) - dl(b, c))[0];
      if (mate && dl(mate, c) > 30 && dl(h, mate) > 8 && !(e && dl(h, e) < 25)) { this.botMove(h, mate.x, mate.z, c.x, c.z); return true; }
    }
    if (!e) {   // no enemy in the zone yet: poke anyone visible nearby, support keeps the team healed
      const q = this.heroes.find(q => q.team !== h.team && !q.dead && dl(h, q) < 30 && this.seen(h.team, q.x, q.z, q));
      if (role === 'support') { const path = h.path, pt = h.pathT; this.botSupport(h, t, f); h.path = path; h.pathT = pt; }
      else if (q) this.botCast(h, q, dl(h, q));
      if (h.chan || h.orb) return true;
    }
    if (dl(h, c) > 45 && !(e && dl(h, e) < 25)) { this.botMove(h, c.x + ux * fw - uz * sd, c.z + uz * fw + ux * sd, c.x, c.z); return true; }   // travel to the objective
    if (e) {   // TEAMFIGHT
      const d = dl(h, e), low = c.mons.find(m => m.hp > 0 && m.hp < m.maxhp * .3);
      if (low && role !== 'support' && dl(h, low) < 22 && (role === 'jungle' || d > 16)) { h.chase = low.id; if (role === 'jungle') this.botCastJg(h, low, dl(h, low), true); else this.botClear(h, low, dl(h, low)); return true; }   // secure the last hit
      if (role === 'support') { const path = h.path, pt = h.pathT; this.botSupport(h, t, f); h.path = path; h.pathT = pt; }
      else if (d < 34) this.botCast(h, e, d);
      if (h.chan || h.orb) return true;
      const onSite = dl(e, c) < 42;
      const behind = d + 1 >= dl(lead, e), engaged = dl(lead, e) < 14;
      if (isLead) { if (onSite) { h.chase = e.id; return true; } }
      else if (d <= this.atkRng(h) + 1 && (behind || engaged)) { h.chase = e.id; return true; }
      else if (role === 'jungle' && engaged && onSite) { h.chase = e.id; return true; }
      const R = this.atkRng(h) - 1, l = d || 1;
      if ((role === 'late' || role === 'mage') && engaged && d > R + 1) this.botMove(h, e.x + (h.x - e.x) / l * R, e.z + (h.z - e.z) / l * R, c.x, c.z);   // step up only to max range
      else this.botMove(h, sx, sz, c.x, c.z);
      return true;
    }
    const mons = c.mons.filter(m => m.hp > 0);
    // SCREEN: while the team hits the monster, front and mage stand between the pit and approaching enemies
    if (mons.length && !isLead && (role === 'front' || role === 'mage') && mons[0].hp < mons[0].maxhp) {
      const q = this.heroes.find(q => q.team !== h.team && !q.dead && dl(q, c) >= 30 && dl(q, c) < 60 && this.seen(h.team, q.x, q.z, q));
      if (q) { const l = dl(q, c) || 1, r = role === 'front' ? 18 : 12; this.botMove(h, c.x + (q.x - c.x) / l * r, c.z + (q.z - c.z) / l * r, c.x, c.z); return true; }
    }
    if (mons.length) {   // zone is clear: take it. The leader pulls first, the rest follow once it has aggro
      const m = mons[0], pulled = m.tg || (m.hit && t - m.hit < 6);
      if (isLead || pulled || dl(lead, c) > 45) {
        if (dl(h, m) < 22) { h.chase = m.id; if (role === 'jungle') { if (h.hp > h.maxhp * .45) this.botCastJg(h, m, dl(h, m), true); } else this.botClear(h, m, dl(h, m)); }
        else this.botMove(h, m.x, m.z, c.x, c.z);
        return true;
      }
    }
    this.botMove(h, sx, sz, c.x, c.z); return true;   // hold the zone
  }
  botAI(h, dt) {
    const due = (h.aiT || 0) - dt <= 0; if (due) this.botUlt(h); this.botThink(h, dt); if (due && h.role === 'support') this.botHeal(h); if (due) { this.botNoOverchase(h); this.botKit(h); this.botKite(h); }
  }
  botThink(h, dt) {
    if (h.chan && h.chan.k === 'drain') { h.chase = 0; h.path = []; return; }   // stand still while draining a tree
    const t = this.t; h.aiT = (h.aiT || 0) - dt; if (h.aiT > 0) return; h.aiT = .25;
    const f = FOUNT[h.team], inB = hyp(h.x - f[0], h.z - f[1]) < FR + 6, role = h.role || 'mage';
    h.dir = null;
    if (role === 'front' && this.botFrontSafety(h, t, f)) return;
    const BB0 = BOT_BUILDS[role] || BOT_BUILD, nextIt = BB0[h.items.length], foeNear = this.heroes.some(e => e.team !== h.team && !e.dead && hyp(e.x - h.x, e.z - h.z) < 38 && this.seen(h.team, e.x, e.z, e));
    if (h.rc > 0) { if (foeNear || inB) h.rc = 0; else { h.chase = 0; h.path = []; return; } }      // channel the recall standing still; an enemy showing up cancels it
    if (!inB && nextIt != null && h.items.length < MAXI && h.gold >= ITEMS[nextIt][2] + 50 && !foeNear && t - (h.lastRc || 0) > 45 && !(this.obPlan && this.obPlan[h.team] && !h.obOut) && !this.sieging(h.team) && h.hp > h.maxhp * .35) { h.lastRc = t; h.rc = 10; h.path = []; h.chase = 0; this.emit({ k: 'rcs', id: h.id, x: r1(h.x), z: r1(h.z) }, h.x, h.z, h.team); return; }   // enough gold for the next item: recall and shop
    if (inB && h.items.length >= BB0.length && h.lvl >= POT_MIN_LVL && h.gold >= POT_COST && !(h.pt && h.pt.on)) {
      const want = { mage: 0, front: 3, late: 4, support: 2, jungle: 1 }[role], pots = ITEMS.map((x, i) => x[4] === 'potion' ? i : -1).filter(i => i >= 0);
      this.buyPotion(h, h.p || {}, h.pt ? h.pt.id : pots[want]);
    }
    if (inB) { const BB = BB0; let guard = 0; while (guard++ < 3 && h.items.length < MAXI && h.items.filter(i => i != null).length < BB.length) { const id = BB[h.items.length]; if (id == null || h.gold < ITEMS[id][2]) break; h.gold -= ITEMS[id][2]; h.items.push(id); h.dirty = true; } }
    const low = h.hp < h.maxhp * .32, path = LANES[h.lane].slice(); if (h.team) path.reverse();
    if (low || (h.mp < 30 && h.hp < h.maxhp * .6)) { h.chase = 0; if (!inB && (!h.path.length || t - (h.pathT || 0) > 2)) { h.path = this.escapePath(h); h.pathT = t; } if (inB && h.hp >= h.maxhp * .9) { h.botBack = 0; } if (!inB) return; if (h.hp < h.maxhp * .9) return; }
    if (this.botClash(h, t, f)) return;
    if (this.botDefend(h, t, f)) return;
    if (this.botRetreat(h, t)) return;
    if (this.botSplit(h, t, f)) return;
    if (this.botSiege(h, t, f)) return;
    if (this.botClash(h, t, f)) return;
    if (this.botAssist(h, t, f)) return;
    if (this.botObjective(h, t, f)) return;
    const help = this.helpTarget(h); if (help && this.botSiege(h, t, f, help)) return;
    if (this.botRoam(h, t, f)) return;
    if (role === 'late' && t >= JG_FARM_AT && !foeNear && !this.minions.some(m => m.team !== h.team && hyp(m.x - h.x, m.z - h.z) < 30)) {
      let m = null, md = 35; for (const c of this.camps) if (c.kind !== 'dragon' && c.kind !== 'drovalt') for (const q of c.mons) { const d = hyp(q.x - h.x, q.z - h.z); if (q.hp > 0 && d < md && h.hp > h.maxhp * .6) { md = d; m = q; } }
      if (m) { this.botClear(h, m, md); h.chase = m.id; return; }
    }
    if (role === 'support' && this.botSupport(h, t, f)) return;
    if (role === 'jungle' && this.botJungle(h, t, f)) return;
    // pick a fight
    let target = null, td = 1e9; const rng = role === 'late' ? this.atkRng(h) : CH[h.ch].rng;
    const skipId = h.skip && h.skip.until > t ? h.skip.id : 0;   // a target we could not reach is ignored for a while (stops bots freezing in front of a wall / camp)
    for (const e of this.foes(h.team)) { if (e.kind && e.kind !== 't') continue; if (e.id === skipId) continue; const d = hyp(e.x - h.x, e.z - h.z); if (e.cls === 'j' && (d > rng - 1 || (role === 'late' && t < JG_FARM_AT && !(e.type === 'dragon' || e.type === 'drovalt')))) continue; const w = d - (e.cls === 'h' ? 4 : 0); if (d < rng + 4 && w < td && (e.kind !== 't' || this.minions.some(m => m.team === h.team && hyp(m.x - e.x, m.z - e.z) < 14))) { target = e; td = w; } }
    let near = null, nd = 28;   // nearest visible enemy champion
    for (const e of this.heroes) if (e.team !== h.team && !e.dead) { const d = hyp(e.x - h.x, e.z - h.z); if (d < nd && this.seen(h.team, e.x, e.z, e)) { nd = d; near = e; } }
    if (near) { this.botCast(h, near, nd); target = near; }
    if (target && !(target.kind && !this.targetable(target))) {
      const dd = hyp(target.x - h.x, target.z - h.z);   // stuck check: still out of range and not getting closer after 5s -> give this target up for 20s
      if (h.tgId !== target.id) { h.tgId = target.id; h.tgT = t; h.tgD = dd; } else if (t - h.tgT > 5) { if (dd > this.atkRng(h) + 1.5 && dd > h.tgD - 1.5) { h.skip = { id: target.id, until: t + 20 }; h.chase = 0; h.tgId = 0; return; } h.tgT = t; h.tgD = dd; }
      h.chase = target.id; return;
    }
    h.chase = 0;
    // advance behind the allied wave
    let tx = null, tz = null, best = -1;
    for (const m of this.minions) if (m.team === h.team && m.ln === h.lane) { const idx = m.wp; if (idx > best) { best = idx; tx = m.x; tz = m.z; } }
    if (tx === null) { const tur = this.blds.filter(b => b.team === h.team && b.kind === 't' && b.alive && b.lane === h.lane).sort((a, b) => hyp(a.x - f[0], a.z - f[1]) - hyp(b.x - f[0], b.z - f[1])).pop(); if (tur) { tx = tur.x - (h.team ? -3 : 3); tz = tur.z - (h.team ? -3 : 3); } else { tx = path[2][0]; tz = path[2][1]; } }
    if (hyp(tx - h.x, tz - h.z) > 4 && (!h.path.length || t - (h.pathT || 0) > 1.2)) { h.path = findPath(h.x, h.z, tx + rnd(-3, 3), tz + rnd(-3, 3)); h.pathT = t; }
  }

  // ---------- PHOENIX JUNGLER brain (bots) ----------
  // Priorities each AI tick: 1) enemy champion close: fight it (or fall back when outnumbered)  2) help an ally who is fighting  3) gank a weak / exposed enemy
  // 4) Dragon / Drovalt when strong enough and uncontested  5) clear jungle camps (own side first)  6) otherwise push the lane with the most advanced allied wave.
  // Returns true when it set the movement / target this tick; false hands control to the normal fight-and-push code (which also casts through botCastJg).
  botCastJg(h, e, d, farm) {
    const t = this.t, hpf = h.hp / h.maxhp, mana = h.mp > h.maxmp * (farm ? .45 : .25), J = JGI, go = (i, x, z, id) => this.botGo(h, i, x === undefined ? e.x : x, z === undefined ? e.z : z, id === undefined ? e.id : id);
    if (!farm) {
      if (hpf < .28 && d < 32 && go(J.shell, h.x, h.z, 0)) return;
      if (hpf < .65 && d < 28 && go(J.shd, h.x, h.z, 0)) return;
      if (e.cls === 'h') {
        const eh = e.hp / e.maxhp;
        if (d <= 38 && (eh < .6 || this.heroes.filter(q => q.team !== h.team && !q.dead && hyp(q.x - e.x, q.z - e.z) < 9).length >= 2) && go(J.call)) return;   // Phoenix Call
        if (eh < .45 && go(J.swarm)) return;                                                                                                       // Phoenix Souls
        if (d <= 26 && go(J.song)) return;                                                                                                          // Song first: it marks the target for +20% from the next skill
      }
    }
    if (h.fd) { if (d <= 35 && t - h.fd.t0 > .4 && go(J.fd)) return; }
    else if (d <= 34 && mana && go(J.fd)) return;
    if (!mana) return;
    if (d <= 40 && go(J.laser)) return;
    if (d <= 28 && go(J.rect)) return;
    if (d <= 24 && go(J.spl)) return;
    if (farm) { if (d < 12 && go(J.magma, h.x, h.z, 0)) return; return; }
    if (d <= 28 && go(J.clone)) return;
    if (d < 13 && go(J.magma, h.x, h.z, 0)) return;
    if (hpf < .75 && go(J.flock, h.x, h.z, 0)) return;
  }
  botJungle(h, t, f) {
    const hpf = h.hp / h.maxhp, me = h, J = JGI;
    const foesNear = []; for (const e of this.heroes) if (e.team !== h.team && !e.dead) { const d = hyp(e.x - h.x, e.z - h.z); if (d < 30 && this.seen(h.team, e.x, e.z, e)) foesNear.push(e); }
    const allyNear = this.heroes.filter(a => a !== h && a.team === h.team && !a.dead && hyp(a.x - h.x, a.z - h.z) < 26).length;
    // 1) enemy champion in our face
    if (foesNear.length) {
      const outnum = foesNear.length >= allyNear + 2 || (foesNear.length > allyNear + 1 && hpf < .5) || hpf < .4;
      if (outnum) { h.chase = 0; h.jm = null; if (!h.path.length || t - (h.pathT || 0) > 1) { h.path = findPath(h.x, h.z, f[0], f[1]); h.pathT = t; } return true; }   // fall back toward the fountain / allied towers
      return false;                                                                                                                                                  // fight (normal code: botCast -> botCastJg)
    }
    // keep the current mission for a short while so the bot does not dither
    const stillOk = h.jm && h.jm.until > t && this.jmValid(h, h.jm);
    if (!stillOk) h.jm = this.jmPick(h, t, f);
    const m = h.jm;
    if (!m) { h.lane = this.jgPushLane(h); return false; }
    if (m.k === 'push') { h.lane = m.lane; return false; }
    if (m.k === 'help' || m.k === 'gank') {
      const tg = this.byId(m.id); if (!tg) { h.jm = null; return false; }
      if (!h.path.length || t - (h.pathT || 0) > .8) { h.path = findPath(h.x, h.z, tg.x, tg.z); h.pathT = t; }
      return true;
    }
    // camp / dragon / drovalt: walk there, then kill every monster
    const c = m.camp, mons = c.mons.filter(q => q.hp > 0), cd = hyp(c.x - h.x, c.z - h.z);
    if (!mons.length) {      // camp not up yet (about to respawn): wait next to it; cleared: pick the next job
      if (c.respT > 0 && c.respT < 9 && cd < 22) { h.path = []; h.chase = 0; return true; }
      h.jm = null; return false;
    }
    if (cd > 20) { h.chase = 0; if (!h.path.length || t - (h.pathT || 0) > 1.5) { h.path = findPath(h.x, h.z, c.x, c.z); h.pathT = t; } return true; }
    // inside the camp: attack the nearest monster, firing the cheap damage spells at it
    let tg = null, td = 1e9; for (const q of mons) { const d = hyp(q.x - h.x, q.z - h.z); if (d < td) { td = d; tg = q; } }
    if ((m.k === 'dragon' || m.k === 'drovalt') && hpf < .42) { h.jm = null; h.noObj = t + 30; h.chase = 0; return false; }   // too hurt for the big monster: back off, do something else
    h.chase = tg.id;
    if (hpf > .45) this.botCastJg(h, tg, td, true);
    return true;
  }
  jmValid(h, m) {
    if (m.k === 'help' || m.k === 'gank') { const tg = this.byId(m.id); return !!tg && !tg.dead && (m.k === 'help' || this.seen(h.team, tg.x, tg.z, tg)); }
    if (m.k === 'camp' || m.k === 'dragon' || m.k === 'drovalt') return h.hp > h.maxhp * .3;
    return true;
  }
  jmPick(h, t, f) {
    const hpf = h.hp / h.maxhp, jt = until => ({ until: t + until });
    const dist = (a, b) => hyp(a.x - b.x, a.z - b.z);
    const enemyTurrets = this.blds.filter(b => b.team !== h.team && b.alive && b.kind === 't');
    const exposed = e => !enemyTurrets.some(b => hyp(b.x - e.x, b.z - e.z) < b.range + 4);     // not under an enemy tower
    // 2) help an ally who is in a fight
    if (hpf > .5) for (const a of this.heroes) {
      if (a === h || a.team !== h.team || a.dead || dist(a, h) > 85) continue;
      const foe = this.heroes.find(e => e.team !== h.team && !e.dead && hyp(e.x - a.x, e.z - a.z) < 22 && this.seen(h.team, e.x, e.z, e));
      if (foe && exposed(foe)) return Object.assign(jt(5), { k: 'help', id: a.id });
    }
    // 3) gank a weak / exposed enemy champion (needs level 3 and a healthy jungler)
    if (hpf > .6 && h.lvl >= 3 && (h.gankT || 0) < t) {
      let best = null, bs = 0;
      for (const e of this.heroes) {
        if (e.team === h.team || e.dead || !this.seen(h.team, e.x, e.z, e)) continue;
        const d = dist(e, h); if (d > 85 || !exposed(e)) continue;
        const eh = e.hp / e.maxhp, alone = !this.heroes.some(q => q !== e && q.team === e.team && !q.dead && hyp(q.x - e.x, q.z - e.z) < 20);
        const sc = (1 - eh) * 60 + (alone ? 25 : 0) - d * .35 + (e.role !== 'front' ? 8 : 0) + this.heroes.filter(a => a.team === h.team && !a.dead && a !== h && hyp(a.x - e.x, a.z - e.z) < 24).length * 18;
        if (sc > bs && sc > 22) { bs = sc; best = e; }
      }
      if (best) { h.gankT = t + 14; return Object.assign(jt(7), { k: 'gank', id: best.id }); }
    }
    // 4) Dragon / Drovalt when strong enough and uncontested
    if ((h.noObj || 0) < t && hpf > .7) {
      for (const c of this.camps) {
        if (c.kind !== 'dragon' && c.kind !== 'drovalt') continue;
        const need = c.kind === 'dragon' ? 7 : 11; if (h.lvl < need || !c.mons.length) continue;
        const d = hyp(c.x - h.x, c.z - h.z); if (d > 170) continue;
        const contested = this.heroes.some(e => e.team !== h.team && !e.dead && hyp(e.x - c.x, e.z - c.z) < 32 && this.seen(h.team, e.x, e.z, e)) && !this.heroes.some(a => a !== h && a.team === h.team && !a.dead && hyp(a.x - c.x, a.z - c.z) < 30);
        if (!contested) return Object.assign(jt(14), { k: c.kind, camp: c });
      }
    }
    // 5) jungle camps: nearest ready camp, own half first (the other half only once strong and while no enemy is around)
    const ownHalf = c => hyp(c.x - f[0], c.z - f[1]) < hyp(c.x + f[0], c.z + f[1]);
    let best = null, bd = 1e9;
    for (const c of this.camps) {
      if (c.kind === 'dragon' || c.kind === 'drovalt') continue;
      const ready = c.mons.length || c.respT < 8; if (!ready) continue;
      const own = ownHalf(c); if (!own && (h.lvl < 9 || hpf < .7)) continue;
      const d = hyp(c.x - h.x, c.z - h.z) + (own ? 0 : 45) + (c.mons.length ? 0 : 18);
      if (this.heroes.some(e => e.team !== h.team && !e.dead && hyp(e.x - c.x, e.z - c.z) < 20 && this.seen(h.team, e.x, e.z, e))) continue;
      if (d < bd) { bd = d; best = c; }
    }
    if (best) return Object.assign(jt(10), { k: 'camp', camp: best });
    // 6) nothing to clear: help the push
    return Object.assign(jt(6), { k: 'push', lane: this.jgPushLane(h) });
  }
  // lane with the allied wave that is furthest advanced (or an allied player's lane): the jungler joins it and pushes
  jgPushLane(h) {
    let best = null, bw = -1;
    for (const ln of LNAMES) { let w = -1; for (const m of this.minions) if (m.team === h.team && m.ln === ln && m.wp > w) w = m.wp; const hum = this.heroes.some(a => a.team === h.team && a.p && !a.dead && a.lane === ln); if (hum) w += 3; if (w > bw) { bw = w; best = ln; } }
    return best || 'mid';
  }
  // ---------- inbound ----------
  onMsg(p, m) {
    const h = p.hero; if (!h || this.phase === 'end') return; const now = this.t;
    if (h.chan && (m.t === 'mv' || m.t === 'dir' || m.t === 'atk' || m.t === 'rc')) return;   // channeling: no moving, attacking or recalling
    switch (m.t) {
      case 'mv': if (this.clk - (h.mvT || 0) < .04) break; h.mvT = this.clk; if (!h.dead && h.stun <= now && !h.dash) { h.chase = 0; h.dir = null; h.rc = 0; h.path = findPath(h.x, h.z, clamp(+m.x || 0, -145, 145), clamp(+m.z || 0, -145, 145)); } break;
      case 'dir': { const dx = clamp(Number.isFinite(+m.x) ? +m.x : 0, -1, 1), dz = clamp(Number.isFinite(+m.z) ? +m.z : 0, -1, 1); h.dirT = this.clk; if (hyp(dx, dz) < .06) h.dir = null; else { h.dir = [dx, dz]; h.path = []; h.chase = 0; h.rc = 0; } break; }
      case 'atk': if (!h.dead) { let tg = m.id ? this.byId(m.id | 0) : null; if (!tg) { let bd = 1e9; const rng = this.atkRng(h) + 2.5; for (const e of this.foes(h.team)) { if (e.kind && !this.targetable(e)) continue; if (e.cls === 'h' && !this.seen(h.team, e.x, e.z, e)) continue; const d = hyp(e.x - h.x, e.z - h.z) - (e.kind ? e.r : 0); const w = d - (e.cls === 'h' ? 3 : 0); if (d < rng && w < bd) { tg = e; bd = w; } } } if (tg && tg.team !== h.team) { h.chase = tg.id; h.dir = null; h.path = []; } } break;
      case 'sk': h.skin = (m.sk | 0) % 3; this.cast(h, m.i | 0, +m.x || h.x, +m.z || h.z, m.id | 0); break;
      case 'rc': if (!h.dead && !h.rc && h.stun <= now) { h.rc = 10; h.path = []; h.chase = 0; h.dir = null; this.emit({ k: 'rcs', id: h.id, x: r1(h.x), z: r1(h.z) }, h.x, h.z, h.team); } break;
      case 'buy': { const it = m.it | 0, d = ITEMS[it]; if (!d || h.dead && false) break; const f = FOUNT[h.team]; if (!(h.dead || hyp(h.x - f[0], h.z - f[1]) < FR + 10)) { this.to(p, { t: 'ev', k: 'msg', s: 'You can only shop at your base (or while dead).' }); break; }
        if (d[4] === 'potion') { this.buyPotion(h, p, it); break; }
        const um = UPG[it], us = um != null ? h.items.indexOf(um) : -1, cost = us >= 0 ? d[2] - ITEMS[um][2] : d[2]; if (h.gold < cost) { this.to(p, { t: 'ev', k: 'msg', s: 'Not enough gold.' }); break; } if (it === 0) { h.gold -= d[2]; h.pot = (h.pot > now ? h.pot : now) + 6; h.hp = Math.min(h.maxhp, h.hp + 0); break; }
        const slot = us >= 0 ? us : h.items.findIndex(x => x == null); if (us < 0 && h.items.length >= MAXI && slot < 0) { this.to(p, { t: 'ev', k: 'msg', s: 'Inventory full.' }); break; }
        if (d[4] === 'boots' && h.items.some(x => x != null && ITEMS[x][4] === 'boots')) { this.to(p, { t: 'ev', k: 'msg', s: 'You already own boots.' }); break; }
        h.gold -= cost; if (slot >= 0) h.items[slot] = it; else h.items.push(it); h.dirty = true; break; }
      case 'sell': { const s = m.s | 0, it = h.items[s]; const f = FOUNT[h.team];
        if (m.p) {   // sell the potion: 70% of the price, scaled by the time left (a spent potion is worth nothing)
          const pt = h.pt; if (!pt || !(h.dead || hyp(h.x - f[0], h.z - f[1]) < FR + 10)) break;
          const left = pt.pend ? POT_DUR : pt.on ? Math.max(0, pt.until - this.t) : 0, gain = Math.floor(ITEMS[pt.id][2] * .7 * left / POT_DUR);
          this.potEnd(h); h.pt = null; h.gold += gain; h.dirty = true; this.to(p, { t: 'ev', k: 'msg', s: 'Potion sold for ' + gain + 'g.' }); break;
        }
        if (it == null || !(h.dead || hyp(h.x - f[0], h.z - f[1]) < FR + 10)) break; h.gold += Math.floor(ITEMS[it][2] * .7); h.items[s] = null; h.dirty = true; break; }
    }
  }
  // ---------- outbound ----------
  hv(h) { return [h.id, h.team, h.ch, r1(h.x), r1(h.z), Math.round(h.hp), h.maxhp, h.lvl, (h.dead ? 1 : 0) | (h.rc > 0 ? 2 : 0) | (h.stun > this.t ? 4 : 0) | (h.slow[1] > this.t ? 8 : 0) | (h.hz ? 16 : 0) | (h.sh[1] > this.t && h.sh[0] > 0 ? 32 : 0) | (h.haste[1] > this.t ? 64 : 0) | (h.dash ? 128 : 0) | (h.air > this.t ? 256 : 0) | (h.root > this.t ? 512 : 0) | (h.inv > this.t ? 1024 : 0) | (h.chan ? 2048 : 0) | (h.curse && h.curse.until > this.t ? 4096 : 0) | (h.hur ? 8192 : 0) | (h.orb ? 16384 : 0) | (h.fb && h.fb.until > this.t ? 32768 : 0) | (h.fd ? 65536 : 0) | (h.egg && h.egg.until > this.t ? 131072 : 0) | (h.flock > this.t ? 262144 : 0) | (h.pmark && h.pmark.until > this.t && !h.dead ? 524288 : 0), r1(h.f), h.mp ? Math.round(h.mp) : 0, h.maxmp, h.sh[1] > this.t && h.sh[0] > 0 ? Math.ceil(h.sh[0]) : 0]; }   // last value = current shield amount
  snapshot() {
    if (this.phase !== 'play') this.prepVision(); const out = [];
    for (const team of [0, 1]) {
      const H = [], M = [], J = [], P = [];
      for (const h of this.heroes) if (h.team === team || (!h.dead && this.seen(team, h.x, h.z, h))) H.push(this.hv(h));
      for (const m of this.minions) if (m.team === team || this.seen(team, m.x, m.z, m)) M.push([m.id, m.kd, m.team, r1(m.x), r1(m.z), Math.round(m.clone ? m.maxhp : m.hp), Math.round(m.maxhp), r1(m.f)]);
      for (const m of this.mons) if (this.seen(team, m.x, m.z, m, true)) J.push([m.id, m.type, r1(m.x), r1(m.z), Math.round(m.hp), Math.round(m.maxhp), r1(m.f), m.tg ? 1 : 0]);
      for (const p of this.pj) if (!(p.wait > 0) && !p.beam && (p.team === team || this.seen(team, p.x, p.z))) P.push([p.id, p.c, p.i, r1(p.x), r1(p.z), r1(p.dx), r1(p.dz), p.team]);
      const TR = this.traps.filter(x => x.team === team).map(x => [x.id, r1(x.x), r1(x.z), x.r, this.t >= x.arm ? 1 : 0]);
      const BH = this.bhs.filter(x => x.team === team || this.seen(team, x.x, x.z)).map(x => [x.id, r1(x.x), r1(x.z), x.r, x.core, r1(Math.max(0, x.t0 + x.life - this.t)), x.team, r1(this.t - x.t0)]);
      const DW = this.dws.filter(w => !(w.delay > 0)).map(w => [w.kind, w.team, r1(w.x), r1(w.z), r1(w.r)]);
      const DG = this.dvs.filter(d => d.team === team || this.seen(team, d.x, d.z)).map(d => [d.id, d.team, r1(d.x), r1(d.z), d.n, r1(this.t - d.t0)]);
      const DM = this.domes.filter(d => d.team === team || this.seen(team, d.x, d.z)).map(d => [d.id, r1(d.x), r1(d.z), r1(d.r), r1(Math.max(0, d.until - this.t)), d.team]);
      const PX = [], SW = [];
      for (const f of this.jfx) {
        const own = f.team === team;
        if (f.k === 'fb') { if (own || this.seen(team, f.x, f.z)) PX.push([f.id, 1, r1(f.x), r1(f.z), f.q, f.wait > 0 ? 1 : 0, f.team, f.o.id]); }
        else if (f.k === 'wv') { if (own || this.seen(team, f.x, f.z)) PX.push([f.id, 2, r1(f.x), r1(f.z), f.ab.r, 0, f.team]); }
        else if (f.k === 'lv') { if (own || this.seen(team, f.x, f.z)) PX.push([f.id, 3, r1(f.x), r1(f.z), f.r, r1(Math.max(0, f.until - this.t)), f.team, r1(this.t - f.t0)]); }
        else if (f.k === 'mg') { if (own || this.seen(team, f.x + f.dx * f.len / 2, f.z + f.dz * f.len / 2)) PX.push([f.id, 4, r1(f.x), r1(f.z), r1(f.dx * 1000) / 1000, r1(f.dz * 1000) / 1000, f.len, f.wid, r1(this.t - f.t0), r1(Math.max(0, f.until - this.t)), f.team]); }
        else if (f.k === 'sw') for (const c of f.cl) { if (own || this.seen(team, c.x, c.z)) SW.push([c.id, r1(c.x), r1(c.z), r1(c.f), c.st, c.tg ? r1(c.tg.x) : 0, c.tg ? r1(c.tg.z) : 0, Math.round((c.op === undefined ? 1 : c.op) * 100) / 100, f.team]); }
      }
      out.push({ H, M, J, P, TR, BH, DW, DG, DM, PX, SW });
    }
    return out;
  }
  // ---------- SPECTATOR: watches an all-bot match from the blue (allied) side, with NO fog of war, no hero and no spells ----------
  addSpec(p) { this.specs.set(p.id, p); this.idle = 0; return p; }
  specSnap(snaps) {          // full-vision snapshot = the blue view and the red view merged (every hero, minion, monster and effect on the map)
    const a = snaps[0], b = snaps[1], out = {};
    for (const k of ['H', 'M', 'P', 'TR', 'BH', 'DG', 'DM', 'PX', 'SW']) { const ids = new Set(a[k].map(r => r[0])), r = a[k].slice(); for (const e of b[k]) if (!ids.has(e[0])) r.push(e); out[k] = r; }
    out.DW = a.DW;
    out.J = this.mons.map(m => [m.id, m.type, r1(m.x), r1(m.z), Math.round(m.hp), Math.round(m.maxhp), r1(m.f), m.tg ? 1 : 0]);   // fog-free: every jungle monster
    return out;
  }
  specEvents() {             // events of both teams, each one once
    const out = [], seenE = new Set(), seenV = new Set();
    for (const e of this.msg[0].concat(this.msg[1])) { if (seenE.has(e)) continue; seenE.add(e); if (e.k === 'sup' && e.f === 'vort') { const key = JSON.stringify(e); if (seenV.has(key)) continue; seenV.add(key); } out.push(e); }
    return out;
  }
  specMe() { return { hp: 1, sh: 0, mhp: 1, mp: 0, mmp: 1, g: 0, xp: 0, xn: 1, l: 1, cd: SPEC_CD, it: [], x: 0, z: 0, rt: 0, rc: 0, ap: 0, ad: 0, ar: 0, mr: 0, ms: 6.7, cdr: 0, k: 0, d: 0, a: 0, cs: 0, pot: 0, bf: [], dr: this.drag[0], dd: this.drag[1], hd: 0, hu: 0, fd: 0, gr: 0, cn: 0, as: 0, cr: 0, ls: 0, hw: 0, sw: 0 }; }
  broadcast() {
    if (!this.players.size && !this.specs.size) return;
    const snaps = this.snapshot(), bl = this.t % 1 < .1 ? this.blds.map(b => [b.id, Math.round(b.hp), b.alive ? 1 : 0]) : null;
    const zn = this.zn.length ? this.zn.map(z => [z.id, r1(z.x), r1(z.z), z.r, r1(z.t), z.team, SPELLS.indexOf(z.ab)]) : null;
    for (const p of this.players.values()) {
      const h = p.hero; if (!h) continue; const s = snaps[h.team];
      const me = { hp: Math.round(h.hp), sh: h.sh[1] > this.t && h.sh[0] > 0 ? Math.ceil(h.sh[0]) : 0, mhp: h.maxhp, mp: Math.round(h.mp), mmp: h.maxmp, g: Math.round(h.gold), xp: Math.round(h.xp), xn: need(h.lvl), l: h.lvl, cd: h.cd.map(c => Math.max(0, r1(c - this.t))), it: h.items.slice(), x: r1(h.x), z: r1(h.z), rt: h.dead ? r1(h.respT) : 0, rc: r1(h.rc), ap: h.ap, ad: Math.round(h.ad), ar: Math.round(h.ar), mr: Math.round(h.mr), ms: r1(h.ms0), cdr: Math.round(h.cdr * 100), k: h.k, d: h.d, a: h.a, cs: h.cs, pot: h.pot > this.t ? 1 : 0, pt: h.pt ? [h.pt.id, h.pt.on ? r1(Math.max(0, h.pt.until - this.t)) : 0, h.pt.on ? 1 : h.pt.pend ? 2 : 0] : 0, bf: Object.entries(h.buffs).filter(e => e[1] > this.t).map(e => [e[0], Math.round(e[1] - this.t)]), dr: this.drag[h.team], dd: this.drag[1 - h.team], hd: this.hideState(h), hu: h.hur ? 1 : 0, fd: h.fd ? r1(Math.max(0, h.fd.until - this.t)) : 0, gr: h.grit && h.grit.until > this.t ? h.grit.n : 0, cn: h.chan ? [h.chan.i, r1(Math.max(0, h.chan.until - this.t)), r1(h.chan.until - h.chan.t0)] : 0, as: Math.round((this.asMul(h) - 1) * 100), cr: Math.round(this.critCh(h) * 100), ls: Math.round(this.lsRate(h) * 100), hw: Math.round((((h.fx && h.fx.hpw) || 0)) * 100), sw: Math.round((((h.fx && h.fx.shpw) || 0)) * 100) };
      const o = { t: 's', T: r1(this.t), ph: this.phase, pre: r1(this.pre), h: s.H, m: s.M, j: s.J, p: s.P, me, ev: this.msg[h.team].length ? this.msg[h.team] : undefined, bd: bl || undefined, zn: zn || undefined, tr: s.TR.length ? s.TR : undefined, bh: s.BH.length ? s.BH : undefined, dw: s.DW.length ? s.DW : undefined, dg: s.DG.length ? s.DG : undefined, dm: s.DM.length ? s.DM : undefined, px: s.PX.length ? s.PX : undefined, sw: s.SW.length ? s.SW : undefined, kl: this.kills };
      this.to(p, o);
    }
    if (this.specs.size) {
      const s = this.specSnap(snaps), ev = this.specEvents();
      const o = { t: 's', T: r1(this.t), ph: this.phase, pre: r1(this.pre), h: s.H, m: s.M, j: s.J, p: s.P, me: this.specMe(), ev: ev.length ? ev : undefined, bd: bl || undefined, zn: zn || undefined, tr: s.TR.length ? s.TR : undefined, bh: s.BH.length ? s.BH : undefined, dw: s.DW.length ? s.DW : undefined, dg: s.DG.length ? s.DG : undefined, dm: s.DM.length ? s.DM : undefined, px: s.PX.length ? s.PX : undefined, sw: s.SW.length ? s.SW : undefined, kl: this.kills };
      for (const sp of this.specs.values()) this.to(sp, o);
    }
    this.msg[0] = []; this.msg[1] = [];
    this.bc = (this.bc || 0) + 1; if (this.bc % 20 === 0) this.sendScore(false);
  }
  sendScore(final) {
    const rows = this.heroes.map(h => [h.id, h.name, h.team, h.ch, h.lvl, h.k, h.d, h.a, h.cs, h.items.slice(), Math.round(h.gold), Math.round(h.dmgH || 0), Math.round(h.healed || 0), h.tk || 0, h.pt ? h.pt.id : -1]);
    const ro = { t: 'ro', rows, final: final === false ? 0 : this.phase === 'end' ? 1 : 0, w: this.winner, T: r1(this.t) };
    for (const p of this.players.values()) this.to(p, ro);
    for (const p of this.specs.values()) this.to(p, ro);
  }
}

// ============================================================ JUNGLE (Phoenix) runtime
const jLL = (e, cx, cz, dx, dz) => { const rx = e.x - cx, rz = e.z - cz; return [rx * dx + rz * dz, -rx * dz + rz * dx]; };   // [along, across] of a unit relative to an origin + direction
Object.assign(Game.prototype, {
  jUnits(team, withB) { const a = this.heroes.filter(h => h.team !== team && !h.dead).concat(this.minions.filter(m => m.team !== team), this.mons); if (withB) for (const b of this.blds) if (b.team !== team && b.alive && this.targetable(b)) a.push(b); return a; },
  jRad(e) { return e.kind ? (e.r || 2) : (e.rad || .8); },
  jDmg(h, ab, k) { const d = k || ab.dmg; return d[0] + d[1] * (h.lvl - 1) + (ab.ad || 0) * h.ad + (ab.ap || 0) * h.ap; },
  jHit(h, e, ab, d, o) { if (!e || e.hp <= 0 || e.dead || e.alive === false) return; this.hitEffects(h, e, { split: 1, vamp: ab.vamp || 0 }, this.jAmp(h, e, ab, d), o || {}); },
  // PHOENIX SONG MARK. Song hits bind a (small) song ring to an enemy champion for 5s. The first damage of the NEXT Phoenix skill breaks the ring and
  // gets +20%; the rest of that same cast (extra hits, burns, shockwaves) keeps the +20% for its combo window. Returns the (maybe amplified) damage.
  jAmp(h, e, ab, d) {
    if (!ab || e.cls !== 'h' || !(d > 0) || e.dead) return d;
    const t = this.t;
    if (ab.jg === 'song') {
      const m = e.pmark, fresh = !m || m.o !== h || m.until <= t, ev = fresh ? t : m.ev;
      e.pmark = { o: h, until: t + PM_DUR, ev };
      if (fresh || t - ev >= .9) { e.pmark.ev = t; this.sfx('ph_mark', e.x, e.z, h.team, { id: e.id, dur: PM_DUR, c: ab.col, nw: fresh ? 1 : 0 }); }
      return d;
    }
    const pc = e.pcomb; if (pc && pc.o === h && pc.ab === ab && pc.until > t) { pc.until = Math.max(pc.until, t + Math.max(1, ab.burn ? ab.burn[4] : 0)); return d * (1 + PM_AMP); }   // every further hit of the same cast keeps the combo open (burns included)
    const m = e.pmark;
    if (m && m.o === h && m.until > t && ab.jg) {
      e.pmark = null; e.pcomb = { o: h, ab, until: t + Math.max(PM_COMBO, ab.burn ? ab.burn[4] : 0) };
      this.sfx('ph_mark_pop', e.x, e.z, h.team, { id: e.id, c: ab.col });
      return d * (1 + PM_AMP);
    }
    return d;
  },
  jAmpDot(o, e, ab) { const pc = e.pcomb; return pc && pc.o === o && pc.ab === ab && pc.until > this.t ? 1 + PM_AMP : 1; },
  jStun(h, e, ab) {                                   // heroes get the shorter stun, everything else the full one
    if (e.kind || e.hp <= 0 || e.dead) return; const t = this.t;
    if (e.cls === 'h') { if (e.ccImm > t || e.inv > t) return; e.stun = Math.max(e.stun || 0, t + ab.stunH); e.path = []; e.dash = null; e.kb = null; if (e.chan) this.breakChan(e); }
    else e.stun = Math.max(e.stun || 0, t + ab.stunO);
  },
  jTarget(h, ax, az, R, pick) {                        // the enemy champion / minion / monster / objective nearest to the aim point
    let best = null, bs = 1e9;
    for (const e of this.jUnits(h.team, true)) {
      if (e.cls === 'h' && !this.seen(h.team, e.x, e.z, e)) continue;
      if (e.cls === 'm' && !this.seen(h.team, e.x, e.z, e)) continue;
      if (e.cls === 'j' && h.bot && h.role === 'late' && this.t < JG_FARM_AT && !(e.type === 'dragon' || e.type === 'drovalt')) continue;
      if (e.cls === 'j' && !this.seen(h.team, e.x, e.z, e, true)) continue;
      if (hyp(e.x - h.x, e.z - h.z) > R + 4) continue;
      const d = hyp(e.x - ax, e.z - az) - this.jRad(e); if (d > pick) continue;
      const sc = d - (e.cls === 'h' ? 2.5 : 0); if (sc < bs) { bs = sc; best = e; }
    }
    return best;
  },
  jBurn(h, e, ab) {                                    // damage over time (3s), refreshed when re-applied
    if (!ab.burn || e.hp <= 0 || e.dead) return; const b = ab.burn, t = this.t;
    let d = this.jdots.find(q => q.e === e && q.o === h && q.ab === ab);
    const dps = b[0] + b[1] * (h.lvl - 1) + b[2] * h.ad + b[3] * h.ap;
    if (d) { d.until = t + b[4]; d.dps = dps; } else this.jdots.push({ o: h, e, ab, until: t + b[4], dps, acc: 0 });
  },
  // ---------- casting ----------
  jgCast(h, i, ab, ax, az) {
    const t = this.t, g = ab.jg;
    if (h.lvl < (ab.lv || 1)) { this.tell(h, ab.n + ' unlocks at level ' + ab.lv); return; }
    if (h.egg && h.egg.until > t) return;
    if (g === 'fd' && h.fd) { this.fdLaunch(h, i, ab, ax, az); return; }       // second press = launch (no extra mana)
    if (h.cd[i] > t || h.mp < ab.mp) return;
    if (h.noAtk > t) { this.tell(h, 'You cannot cast while invincible.'); return; }
    let dx = ax - h.x, dz = az - h.z, dl = hyp(dx, dz); if (dl < .01) { dx = Math.cos(h.f); dz = Math.sin(h.f); dl = 1; } dx /= dl; dz /= dl;
    const L = h.lvl - 1, fxs = h.fx || {}, cdMul = (1 - h.cdr);
    const spend = (cdOn = true) => { h.mp -= ab.mp; if (fxs.mref) h.mp = Math.min(h.maxmp, h.mp + ab.mp * fxs.mref); if (cdOn) h.cd[i] = t + ab.cd * cdMul; h.rc = 0; h.f = Math.atan2(dz, dx); };
    const cast = () => this.emit({ k: 'cast', sk: 0, id: h.id, i, c: h.ch, x: r1(h.x), z: r1(h.z), dx: Math.round(dx * 1000) / 1000, dz: Math.round(dz * 1000) / 1000 }, h.x, h.z, h.team);
    switch (g) {
      case 'fd': { spend(false); h.fd = { i, ab, t0: t, until: t + ab.orb }; this.sfx('ph_fd_on', h.x, h.z, h.team, { id: h.id, c: ab.col, dur: ab.orb }); cast(); break; }
      case 'spl': {
        spend(); const cx = h.x, cz = h.z, dmg = this.jDmg(h, ab), R = ab.rng, a0 = Math.atan2(dz, dx);
        this.sfx('ph_spl', cx, cz, h.team, { id: h.id, dx: r1(dx * 1000) / 1000, dz: r1(dz * 1000) / 1000, R, a: ab.ang, c: ab.col });
        this.q.push({ t: t + .3, fn: () => {
          for (const e of this.jUnits(h.team, true)) {
            const rx = e.x - cx, rz = e.z - cz, d = hyp(rx, rz), rad = this.jRad(e); if (d > R + rad || d < .01) continue;
            let da = Math.abs(Math.atan2(rz, rx) - a0); if (da > Math.PI) da = 2 * Math.PI - da; if (da > ab.ang + Math.atan2(rad, d)) continue;
            this.jHit(h, e, ab, dmg, { ox: cx, oz: cz }); this.jStun(h, e, ab);
            if (!e.kind) this.sfx('ph_stun', e.x, e.z, h.team, { id: e.id, d: e.cls === 'h' ? ab.stunH : ab.stunO });
          }
        } });
        cast(); break;
      }
      case 'song': { spend(); this.jfx.push({ k: 'sg', o: h, ab, team: h.team, dx, dz, x: h.x, z: h.z, n: 0, nt: t, last: new Map(), id: this.nid++ }); this.sfx('ph_song', h.x, h.z, h.team, { id: h.id, c: ab.col, dx: r1(dx * 1000) / 1000, dz: r1(dz * 1000) / 1000 }); cast(); break; }
      case 'flock': { spend(); h.haste = [Math.max(h.haste[1] > t ? h.haste[0] : 0, ab.ms), t + ab.dur]; h.flock = t + ab.dur; this.sfx('ph_flock', h.x, h.z, h.team, { id: h.id, c: ab.col, dur: ab.dur }); cast(); break; }
      case 'shd': {
        spend(); const v = (ab.sh[0] + ab.sh[1] * L + ab.ad * h.ad + ab.ap * h.ap) * this.shMul(h);
        this.giveShield(h, v, ab.dur); h.dr = { v: ab.dr, until: t + ab.dur }; const res = ab.res[0] + ab.res[1] * L;
        h.mrBuf = { v: res, until: t + ab.dur }; h.arBuf = { v: res, until: t + ab.dur };
        this.sfx('ph_shd', h.x, h.z, h.team, { id: h.id, c: ab.col, dur: ab.dur }); cast(); break;
      }
      case 'shell': {
        spend(); const u = t + ab.dur; h.egg = { until: u, x: h.x, z: h.z }; h.inv = Math.max(h.inv, u); h.noAtk = Math.max(h.noAtk, u); h.ccImm = Math.max(h.ccImm, u + .05);
        h.stun = 0; h.root = 0; h.air = 0; h.kb = null; h.slow = [0, 0]; h.bn = null; h.curse = null; h.melt = null; h.path = []; h.chase = 0; h.dir = null; h.dash = null; h.chan = null; h.hur = null;
        h.hot = { until: u, rate: ab.heal * h.maxhp / ab.dur, tk: 0 };
        this.jfx.push({ k: 'lv', id: this.nid++, o: h, ab, team: h.team, x: h.x, z: h.z, r: ab.lr, t0: t, until: u + .6, tk: 0 });
        this.sfx('ph_shell', h.x, h.z, h.team, { id: h.id, c: ab.col, dur: ab.dur, r: ab.lr }); cast(); break;
      }
      case 'rect': {
        spend(); const R = Math.min(dl, ab.rng), cx = h.x + dx * R, cz = h.z + dz * R, dmg = this.jDmg(h, ab), len = ab.rl, wid = ab.rw;
        this.sfx('ph_rect', cx, cz, h.team, { dx: r1(dx * 1000) / 1000, dz: r1(dz * 1000) / 1000, len, wid, T: ab.delay, c: ab.col });
        this.q.push({ t: t + ab.delay, fn: () => {
          for (const e of this.jUnits(h.team, false)) {
            const [lo, la] = jLL(e, cx, cz, dx, dz), rad = this.jRad(e); if (Math.abs(lo) > len / 2 + rad * .5 || Math.abs(la) > wid / 2 + rad * .5) continue;
            if (e.cls === 'h' && (e.inv > this.t || e.ccImm > this.t)) continue;
            if (Math.abs(la) > .15) { const sg = la > 0 ? 1 : -1; e.kb = { dx: sg * dz, dz: -sg * dx, left: Math.abs(la) }; if (e.cls === 'h') { e.path = []; e.dash = null; } }
            this.jHit(h, e, ab, dmg, { ox: cx, oz: cz }); if (e.cls === 'h') { e.root = Math.max(e.root || 0, this.t + ab.root); } else if (!e.kind) e.root = Math.max(e.root || 0, this.t + ab.root);
          }
          this.sfx('ph_rect_go', cx, cz, h.team, { dx: r1(dx * 1000) / 1000, dz: r1(dz * 1000) / 1000, len, wid, c: ab.col });
        } });
        cast(); break;
      }
      case 'laser': { spend(); this.jfx.push({ k: 'ls', id: this.nid++, o: h, ab, team: h.team, x: h.x, z: h.z, dx, dz, front: 0, prev: -2, dmg: this.jDmg(h, ab), hit: new Set() }); this.sfx('ph_laser', h.x, h.z, h.team, { id: h.id, dx: r1(dx * 1000) / 1000, dz: r1(dz * 1000) / 1000, len: ab.rng, w: ab.w, spd: ab.spd, c: ab.col }); cast(); break; }
      case 'call': {
        spend(); const R = Math.min(dl, ab.rng), cx = h.x + dx * R, cz = h.z + dz * R;
        this.jfx.push({ k: 'pc', id: this.nid++, o: h, ab, team: h.team, x: cx, z: cz, T: ab.T, dmg: this.jDmg(h, ab) });
        this.emit({ k: 'sup', f: 'ph_call', x: r1(cx), z: r1(cz), r: ab.r, r2: ab.r2, T: ab.T, c: ab.col, fx: r1(h.x), fz: r1(h.z), ws: ab.wspd, wm: ab.wmax, all: 1 }); cast(); break;
      }
      case 'clone': {
        spend(); const R = Math.min(dl, ab.rng), cx = h.x + dx * R, cz = h.z + dz * R;
        for (const c of this.minions.slice()) if (c.clone && c.o === h) { const ix = this.minions.indexOf(c); if (ix >= 0) this.minions.splice(ix, 1); this.sfx('ph_clone_end', c.x, c.z, c.team, { id: c.id }); }
        let px = cx, pz = cz; if (blockedAt(px, pz)) { const c = nearestFree(cellOf(px), cellOf(pz)); if (c) { px = c[0] * CS - GO + 1; pz = c[1] * CS - GO + 1; } }
        const hp = Math.max(60, h.maxhp * ab.hp);
        this.minions.push({ id: this.nid++, cls: 'm', kd: 4, clone: 1, o: h, team: h.team, ln: 'mid', path: [], wp: 0, x: px, z: pz, hp, maxhp: hp, dmg: 0, range: 9, ar: h.ar * .6, mr: h.mr * .6, spd: 0, atkT: .4, tg: 0, f: h.f, rad: 1.1, stun: 0, until: t + ab.dur, ab, ap0: h.ap, ad0: h.ad });
        this.sfx('ph_clone', px, pz, h.team, { c: ab.col, x2: r1(h.x), z2: r1(h.z) }); cast(); break;
      }
      case 'magma': { spend(); this.jfx.push({ k: 'mg', id: this.nid++, o: h, ab, team: h.team, x: h.x, z: h.z, dx, dz, len: ab.rl, wid: ab.rw, t0: t, until: t + ab.sweep + ab.dur, tk: 0, dmg: this.jDmg(h, ab) }); cast(); break; }
      case 'swarm': {
        spend(); const rows = [1, 2, 3, 4, 5, 5], cl = []; let q = 0;
        rows.forEach((n, r) => { for (let k = 0; k < n; k++) cl.push({ id: this.nid++, row: r, lo: -r * 3, la: (k - (n - 1) / 2) * 2.6 + (r % 2 ? .0 : 1.2), x: h.x, z: h.z, f: Math.atan2(dz, dx), st: 0, tg: null, ang: 0, atkT: Math.random() * .9, slot: 0, until: 0, ph: Math.random() * 6.28, wx: 0, wz: 0 }); });
        this.jfx.push({ k: 'sw', id: this.nid++, o: h, ab, team: h.team, x0: h.x, z0: h.z, dx, dz, t0: t, until: t + ab.life, cl, trT: 0, tgCount: new Map() });
        this.sfx('ph_swarm', h.x, h.z, h.team, { id: h.id, dx: r1(dx * 1000) / 1000, dz: r1(dz * 1000) / 1000, c: ab.col }); cast(); break;
      }
    }
  },
  fdLaunch(h, i, ab, ax, az) {
    const t = this.t; if (t - h.fd.t0 < .3) return;
    const tg = this.jTarget(h, ax, az, ab.rng, 6); let px, pz;
    if (tg) { px = tg.x; pz = tg.z; } else { const dx = ax - h.x, dz = az - h.z, l = hyp(dx, dz) || 1, m = Math.min(l, ab.rng); px = h.x + dx / l * m; pz = h.z + dz / l * m; }
    h.cd[i] = t + ab.cd * (1 - h.cdr); h.fd = null; h.f = Math.atan2(pz - h.z, px - h.x); const dmg = this.jDmg(h, ab);
    for (let q = 0; q < 5; q++) this.jfx.push({ k: 'fb', id: this.nid++, o: h, ab, team: h.team, q, wait: q * .13 + .05, x: h.x, z: h.z, tg, px, pz, dmg, spd: 40, life: 3 });
    this.sfx('ph_fd_go', h.x, h.z, h.team, { id: h.id, c: ab.col });
    this.emit({ k: 'cast', sk: 0, id: h.id, i, c: h.ch, x: r1(h.x), z: r1(h.z), dx: Math.cos(h.f), dz: Math.sin(h.f) }, h.x, h.z, h.team);
  },
  // ---------- per-tick simulation ----------
  tickJg(dt) {
    const t = this.t;
    for (const h of this.heroes) {
      if (h.fd && (h.dead || h.fd.until <= t)) { if (!h.dead) h.cd[h.fd.i] = Math.max(h.cd[h.fd.i], t + h.fd.ab.cd * (1 - h.cdr) * .55); h.fd = null; }
      if (h.egg && (h.dead || h.egg.until <= t)) { h.egg = null; this.sfx('ph_shell_end', h.x, h.z, h.team, { id: h.id }); }
      if (h.pmark && (h.dead || h.pmark.until <= t)) h.pmark = null;       // Song mark ran out (or the champion died)
      if (h.pcomb && (h.dead || h.pcomb.until <= t)) h.pcomb = null;
    }
    for (let i = this.jdots.length - 1; i >= 0; i--) {
      const d = this.jdots[i]; if (t > d.until || d.e.dead || d.e.hp <= 0 || d.e.alive === false || d.o.dead) { this.jdots.splice(i, 1); continue; }
      d.acc += dt; if (d.acc >= .5) { d.acc -= .5; const k = this.jAmpDot(d.o, d.e, d.ab); this.dealDmg(d.o, d.e, d.dps * .5 / 2 * k, 'p', { noref: 1 }); if (d.e.hp > 0) this.dealDmg(d.o, d.e, d.dps * .5 / 2 * k, 'm', { noref: 1 }); }
    }
    for (let i = this.jfx.length - 1; i >= 0; i--) { const f = this.jfx[i], fn = this['jt_' + f.k]; if (fn && fn.call(this, f, dt, t)) this.jfx.splice(i, 1); }
    for (let i = this.jtrail.length - 1; i >= 0; i--) if (this.jtrail[i][3] <= t) this.jtrail.splice(i, 1);
  },
  jt_fb(f, dt, t) {                                     // Fire Dance fireballs
    const h = f.o; if (h.dead && f.wait > 0) return true;
    if (f.wait > 0) { f.wait -= dt; f.x = h.x; f.z = h.z; if (f.wait > 0) return false; const a = f.q / 5 * 6.2832 + t * 3; f.x = h.x + Math.cos(a) * 1.8; f.z = h.z + Math.sin(a) * 1.8; }
    f.life -= dt; if (f.life <= 0) return true;
    let tx = f.px, tz = f.pz; const tg = f.tg; if (tg && tg.hp > 0 && !tg.dead && tg.alive !== false) { tx = tg.x; tz = tg.z; f.px = tx; f.pz = tz; }
    const dx = tx - f.x, dz = tz - f.z, d = hyp(dx, dz), st = f.spd * dt, reach = (tg && tg.hp > 0 ? this.jRad(tg) : 0) + .8;
    if (d <= reach + st) {
      const ab = f.ab; this.sfx('ph_fb_hit', tx, tz, f.team, { c: ab.col });
      if (tg && tg.hp > 0 && !tg.dead && tg.alive !== false) { this.jHit(h, tg, ab, f.dmg); this.jBurn(h, tg, ab); }
      else for (const e of this.jUnits(f.team, true)) if (hyp(e.x - tx, e.z - tz) < ab.r + this.jRad(e)) { this.jHit(h, e, ab, f.dmg, { ox: tx, oz: tz }); this.jBurn(h, e, ab); }
      return true;
    }
    f.x += dx / d * st; f.z += dz / d * st; return false;
  },
  jt_sg(f, dt, t) {                                     // Phoenix Song spawner
    const ab = f.ab; if (f.o.dead) return true;
    if (t >= f.nt) { f.nt += ab.gap; const n = f.n++; this.jfx.push({ k: 'wv', id: this.nid++, o: f.o, ab, team: f.team, x: f.o.x + f.dx * 3, z: f.o.z + f.dz * 3, dx: f.dx, dz: f.dz, left: ab.rng, tk: 0, last: f.last, dmg: this.jDmg(f.o, ab), heal: (ab.heal[0] + ab.heal[1] * (f.o.lvl - 1) + ab.hap * f.o.ap) * this.sMul(f.o) }); }
    return f.n >= ab.waves;
  },
  jt_wv(f, dt, t) {                                     // one circular fire wave
    const ab = f.ab, h = f.o, st = Math.min(f.left, ab.spd * dt); f.x += f.dx * st; f.z += f.dz * st; f.left -= st; f.tk += dt;
    if (f.tk >= .25) {
      f.tk = 0;
      for (const e of this.jUnits(f.team, false)) {
        if (hyp(e.x - f.x, e.z - f.z) > ab.r + this.jRad(e)) continue; if (t - (f.last.get(e.id) || 0) < .48) continue; f.last.set(e.id, t); this.jHit(h, e, ab, f.dmg);
      }
      for (const a of this.heroes) { if (a.team !== f.team || a.dead || hyp(a.x - f.x, a.z - f.z) > ab.r + .8) continue; const k = 'a' + a.id; if (t - (f.last.get(k) || 0) < .48) continue; f.last.set(k, t); this.heal(a, f.heal, h); }
    }
    return f.left <= .01 || h.dead;
  },
  jt_lv(f, dt, t) {                                     // Shell lava pool
    f.tk += dt; if (f.tk >= .5) {
      f.tk = 0; const ab = f.ab, dmg = this.jDmg(f.o, { dmg: ab.ldmg, ad: ab.lad, ap: ab.lap });
      for (const e of this.jUnits(f.team, false)) if (hyp(e.x - f.x, e.z - f.z) < f.r + this.jRad(e)) this.jHit(f.o, e, ab, dmg);
    }
    return t >= f.until;
  },
  jt_ls(f, dt, t) {                                     // laser sweep
    const ab = f.ab, h = f.o, a = f.front; f.front = Math.min(ab.rng, a + ab.spd * dt);
    for (const e of this.jUnits(f.team, true)) {
      if (f.hit.has(e.id)) continue; const [lo, la] = jLL(e, f.x, f.z, f.dx, f.dz), rad = this.jRad(e);
      if (lo < 1 - rad || lo > f.front + rad || Math.abs(la) > ab.w + rad) continue;
      f.hit.add(e.id); this.jHit(h, e, ab, f.dmg, { ox: f.x, oz: f.z }); this.sfx('ph_fb_hit', e.x, e.z, f.team, { c: ab.col });
    }
    return f.front >= ab.rng;
  },
  jt_pc(f, dt, t) {                                     // Phoenix Call: dive, impact, map-wide shockwave
    f.T -= dt; if (f.T > 0) return false; const ab = f.ab, h = f.o, D = f.dmg;
    for (const e of this.jUnits(f.team, true)) {
      const d = hyp(e.x - f.x, e.z - f.z) - this.jRad(e); if (d > ab.r2) continue;
      if (e.hp > 0 && !e.dead) this.dealDmgHybrid(h, e, this.jAmp(h, e, ab, d <= ab.r ? D : D * .6));
    }
    this.jfx.push({ k: 'sx', id: this.nid++, o: h, ab, team: f.team, x: f.x, z: f.z, rad: 0, hit: new Set(), D: D * .05 });
    return true;
  },
  jt_sx(f, dt, t) {                                     // the shockwave crossing the whole map (5% of epicenter damage)
    const ab = f.ab, a = f.rad; f.rad += ab.wspd * dt;
    for (const e of this.jUnits(f.team, false)) { if (f.hit.has(e.id)) continue; const d = hyp(e.x - f.x, e.z - f.z); if (d > f.rad + this.jRad(e)) continue; f.hit.add(e.id); if (e.hp > 0 && !e.dead) this.dealDmgHybrid(f.o, e, this.jAmp(f.o, e, ab, f.D)); }
    return f.rad >= ab.wmax;
  },
  dealDmgHybrid(h, e, amt) { const a = this.dealDmg(h, e, amt / 2, 'p'); if (e.hp > 0 && !e.dead) this.dealDmg(h, e, amt / 2, 'm'); return a; },
  jt_mg(f, dt, t) {                                     // magma strip
    const ab = f.ab; f.tk += dt; if (f.tk >= .5) {
      f.tk = 0; const reach = Math.min(f.len, (t - f.t0) * f.len / ab.sweep);
      for (const e of this.jUnits(f.team, false)) { const [lo, la] = jLL(e, f.x, f.z, f.dx, f.dz), rad = this.jRad(e); if (lo < -rad || lo > reach + rad || Math.abs(la) > f.wid / 2 + rad) continue; this.jHit(f.o, e, ab, f.dmg); }
    }
    return t >= f.until;
  },
  tickClone(m, dt) {
    const t = this.t, h = m.o; if (t >= m.until || h.dead) { const ix = this.minions.indexOf(m); if (ix >= 0) this.minions.splice(ix, 1); this.sfx('ph_clone_end', m.x, m.z, m.team, { id: m.id }); return; }
    if (m.stun > t) return; m.atkT = Math.max(0, m.atkT - dt);
    let tg = m.tg ? this.byId(m.tg) : null; if (tg && (tg.dead || tg.hp <= 0 || tg.alive === false || hyp(tg.x - m.x, tg.z - m.z) > m.range + 3 || (tg.kind && !this.targetable(tg)))) tg = null;
    if (!tg || this.tk % 6 === m.id % 6) {
      let best = null, bd = 1e9;
      for (const e of this.heroes) if (e.team !== m.team && !e.dead && this.seen(m.team, e.x, e.z, e)) { const d = hyp(e.x - m.x, e.z - m.z); if (d < m.range + 1 && d < bd) { best = e; bd = d; } }
      if (!best) for (const e of this.minions) if (e.team !== m.team) { const d = hyp(e.x - m.x, e.z - m.z); if (d < m.range && d < bd) { best = e; bd = d; } }
      if (!best) for (const e of this.mons) { const d = hyp(e.x - m.x, e.z - m.z); if (d < m.range && d < bd) { best = e; bd = d; } }
      if (!best) for (const e of this.blds) if (e.team !== m.team && e.alive && this.targetable(e)) { const d = hyp(e.x - m.x, e.z - m.z) - e.r; if (d < m.range && d < bd) { best = e; bd = d; } }
      if (best) tg = best;
    }
    m.tg = tg ? tg.id : 0;
    if (tg && m.atkT <= 0) {
      m.f = Math.atan2(tg.z - m.z, tg.x - m.x); m.atkT = 1.0 / Math.max(.6, this.asMul(h) * .9);
      const ad = m.ad0 * .6, ap = m.ap0 * .25, d = hyp(tg.x - m.x, tg.z - m.z), tgt = tg;
      this.sfx('ph_clone_atk', m.x, m.z, m.team, { x2: r1(tg.x), z2: r1(tg.z), c: m.ab.col });
      this.q.push({ t: t + d / 34 + .05, fn: () => { if (tgt.hp > 0 && !tgt.dead && tgt.alive !== false && !h.dead) { this.dealDmg(h, tgt, ad, 'p', { noref: 1, aa: 1 }); if (tgt.hp > 0) this.dealDmg(h, tgt, ap + 6 + 1.2 * (h.lvl - 1), 'm', { noref: 1, aa: 1 }); } } });
    }
  },
  jt_sw(f, dt, t) {                                     // Phoenix Souls: 20 ghost clones
    const ab = f.ab, h = f.o, age = t - f.t0, team = f.team, travel = ab.rng / ab.spd, u = { x: f.dx, z: f.dz }, v = { x: -f.dz, z: f.dx };
    if (age >= f.until - f.t0 || h.dead) { this.sfx('ph_swarm_end', f.x0 + f.dx * Math.min(ab.rng, age * ab.spd), f.z0 + f.dz * Math.min(ab.rng, age * ab.spd), team, {}); return true; }
    const along = Math.min(ab.rng, age * ab.spd), cx = f.x0 + u.x * along, cz = f.z0 + u.z * along;
    // vision trail along the route
    f.trT -= dt; if (f.trT <= 0 && age < travel) { f.trT = .25; this.jtrail.push([cx, cz, team, t + 3.2]); }
    // enemy census (seen by the team: the clones are vision sources themselves)
    const foes = []; for (const e of this.jUnits(team, false)) { if (e.cls === 'j') continue; if (e.cls === 'h' && (e.inv > t)) continue; if (this.seen(team, e.x, e.z, e)) foes.push(e); }
    const cnt = f.tgCount; cnt.clear();
    for (const c of f.cl) if (c.st === 1 && c.tg) { if (c.tg.hp <= 0 || c.tg.dead || c.tg.alive === false || t > c.until || (c.tg.cls === 'h' && !this.seen(team, c.tg.x, c.tg.z, c.tg))) { c.st = 0; c.tg = null; } else cnt.set(c.tg.id, (cnt.get(c.tg.id) || 0) + 1); }
    if (this.tk % 4 === f.id % 4) for (const c of f.cl) {
      if (c.st !== 0) continue; let best = null, bd = 42;
      for (const e of foes) { if ((cnt.get(e.id) || 0) >= ab.per) continue; const d = hyp(e.x - c.x, e.z - c.z); if (d < bd) { bd = d; best = e; } }
      if (best) { const used = f.cl.filter(q => q.st === 1 && q.tg === best).map(q => q.slot); let sl = 0; while (used.includes(sl)) sl++; c.st = 1; c.tg = best; c.until = t + ab.atk; c.slot = sl; cnt.set(best.id, (cnt.get(best.id) || 0) + 1); c.ang = sl / ab.per * 6.2832; }
    }
    const fade = Math.max(0, Math.min(1, (f.until - t) / 1.6));
    for (const c of f.cl) {
      let gx, gz, sp;
      if (c.st === 1 && c.tg) {                          // swarm an enemy: ring slots 72 degrees apart, never overlapping
        c.ang += dt * .9; const e = c.tg, R = this.jRad(e) + 3.2; gx = e.x + Math.cos(c.ang) * R; gz = e.z + Math.sin(c.ang) * R; sp = 30;
        c.f = Math.atan2(e.z - c.z, e.x - c.x);
        c.atkT -= dt; if (c.atkT <= 0 && hyp(c.x - gx, c.z - gz) < 3) { c.atkT = .9; const d = this.jDmg(h, ab) * 1; this.jHit(h, e, ab, d, { ox: c.x, oz: c.z }); }
      } else if (age < travel) {                         // formation march: rows of 1-2-3-4-5-5 in a wedge, wobbling a little
        const wob = Math.sin(age * 3 + c.ph) * .8; gx = cx + u.x * c.lo + v.x * (c.la + wob); gz = cz + u.z * c.lo + v.z * (c.la + wob); sp = 60;
        c.f = Math.atan2(u.z, u.x);
      } else {                                            // reached the far end: roam around it looking for enemies
        c.wx -= dt; if (c.wx <= 0) { c.wx = 1.2 + Math.random() * 1.6; const a = Math.random() * 6.2832, r = 6 + Math.random() * 18; c.gx = cx + Math.cos(a) * r; c.gz = cz + Math.sin(a) * r; }
        gx = c.gx; gz = c.gz; sp = 12; c.f = Math.atan2(gz - c.z, gx - c.x);
      }
      const dx = gx - c.x, dz = gz - c.z, d = hyp(dx, dz), s = Math.min(d, sp * dt + (c.st === 1 ? d * dt * 3 : 0)); if (d > .01) { c.x += dx / d * s; c.z += dz / d * s; }
      c.x = clamp(c.x, -147, 147); c.z = clamp(c.z, -147, 147); c.op = fade;
    }
    return false;
  }
});

// ============================================================ server
const games = new Map(); let gid = 1, pid = 1;
const assign = () => { for (const g of games.values()) if (g.phase !== 'end' && !g.specOnly && g.heroes.filter(h => h.p).length < MAXH) return g; const g = new Game(gid++); games.set(g.id, g); console.log('Created rift game', g.id); return g; };
// SPECTATOR matches are all-bot games of their own (never mixed with real players); every spectator watches the same running match until it ends
const assignSpec = () => { for (const g of games.values()) if (g.specOnly && g.phase !== 'end' && g.specs.size < MAXSPEC) return g; const g = new Game(gid++); g.specOnly = true; g.pre = SPEC_PRE; games.set(g.id, g); console.log('Created spectator game', g.id); return g; };
const findResv = sid => { if (!sid) return null; for (const g of games.values()) { const r = g.resv && g.resv.get(sid); if (r && r.h.bot && r.h.rsv === sid && g.phase !== 'end') return { g, r }; } return null; };
const findSid = sid => { if (!sid) return null; for (const g of games.values()) { for (const p of g.players.values()) if (p.sid === sid) return { g, p }; for (const p of g.specs.values()) if (p.sid === sid) return { g, p }; } return null; };
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/plain' }); let pl = 0; let sp = 0; for (const g of games.values()) { pl += g.players.size; sp += g.specs.size; } r.end('Rift Arena server running. Games: ' + games.size + ' players: ' + pl + ' spectators: ' + sp); });
// Snapshots are repetitive JSON and compress ~4-6x. threshold skips tiny messages, level 1 keeps CPU low on free tiers.
const wss = new WebSocketServer({ server, maxPayload: 1024, perMessageDeflate: { threshold: 256, concurrencyLimit: 2, zlibDeflateOptions: { level: 1 }, zlibInflateOptions: { chunkSize: 1024 } } });
const AFK_MS = (+process.env.AFK_S || 180) * 1000; // kick humans who send no real input for this long (stops 24/7 streaming from forgotten tabs)
wss.on('connection', (ws, req) => {
  let q; try { q = new URL(req.url, 'http://x').searchParams; } catch { q = new URLSearchParams(); }
  const sid = /^[\w-]{8,40}$/.test(q.get('sid') || '') ? q.get('sid') : null;
  ws.isAlive = true; ws.tok = 120; ws.lt = Date.now(); ws.on('pong', () => { ws.isAlive = true; });
  let game, p;
  const ex = findSid(sid);
  const hello = (resumed) => ws.send(JSON.stringify({ t: 'hi', id: p.spec ? 0 : p.hero.id, team: p.spec ? 0 : p.hero.team, ch: p.spec ? 0 : p.hero.ch, rl: p.spec ? 'spec' : (p.hero.role || 'mage'), spec: p.spec ? 1 : undefined, room: game.id, resumed, map: MAP_MSG, td: [...game.tdead].map(([i, at]) => [i, r1(Math.max(0, at - game.t))]), blds: game.blds.map(b => [b.id, b.kind, b.team, b.lane, b.tier, b.x, b.z, b.maxhp, b.r]), T: r1(game.t), ph: game.phase }));
  ws.send(DEFS_MSG.replace('{', '{"t":"defs",'));
  if (ex) { game = ex.g; p = ex.p; clearTimeout(p.leaveT); const old = p.ws; p.ws = ws; if (old && old !== ws) { old.replaced = true; try { old.terminate(); } catch {} } hello(true); if (game.phase === 'end') game.sendScore(); }
  ws.on('message', d => {
    const now = Date.now(); ws.tok = Math.min(120, ws.tok + (now - ws.lt) / 1000 * 80); ws.lt = now; if (ws.tok < 1) return; ws.tok--; ws.isAlive = true;
    let m; try { m = JSON.parse(d); } catch { return; } if (!m || typeof m !== 'object') return;
    if (m.t === 'pg') { try { ws.send(JSON.stringify({ t: 'pg', c: m.c })); } catch (e) {} return; }
    if (p && !(m.t === 'dir' && !m.x && !m.z)) p.lastIn = now; // pings and neutral joystick repeats do not count as activity
    if (p && p.ws !== ws) return;
    if (m.t === 'leave' && p) { clearTimeout(p.leaveT); try { if (p.spec) game.specs.delete(p.id); else game.dropHuman(p); } catch (e) {} p = null; try { ws.close(); } catch (e) {} return; }   // player went back Home
    if (m.t === 'j' && !p && String(m.r) === 'spec') {   // SPECTATOR: no hero, no spells, blue (allied) side, every player of the match is a bot
      game = assignSpec(); p = { id: pid++, sid, ws, hero: null, spec: true }; game.addSpec(p); hello(false); game.sendScore(false); return;
    }
    if (m.t === 'j' && !p) {
      game = (findResv(sid) || {}).g || assign(); p = { id: pid++, sid, ws, hero: null }; const name = String(m.n || 'Player').replace(/[<>&]/g, '').slice(0, 16) || 'Player';
      const h = game.addHuman(p, name, clamp(m.c | 0, 0, CH.length - 1), String(m.r || 'mage')); if (!h) { ws.send(JSON.stringify({ t: 'full' })); p = null; return; }
      p.lastIn = Date.now(); game.players.set(p.id, p); hello(false); game.sendScore(false); return;
    }
    if (p && p.hero) try { game.onMsg(p, m); } catch (e) { console.error('msg', e); }
  });
  ws.on('close', () => { if (!p || p.ws !== ws) return; p.ws = null; p.leaveT = setTimeout(() => { if (p.spec) { if (game.specs.get(p.id) === p) game.specs.delete(p.id); } else if (game.players.get(p.id) === p) game.dropHuman(p, true); }, GRACE); });
  ws.on('error', () => {});
});
setInterval(() => {
  const now = Date.now();
  for (const g of games.values()) for (const p of [...g.players.values()]) {
    if (now - (p.lastIn || now) > AFK_MS) {
      const w = p.ws; clearTimeout(p.leaveT); try { g.dropHuman(p, true); } catch (e) { console.error('afk drop', e); }
      if (w) { try { w.send('{"t":"afk"}'); } catch {} p.ws = null; setTimeout(() => { try { w.terminate(); } catch {} }, 500); }
      console.log('Kicked AFK player', p.id);
    }
  }
}, 10000);
setInterval(() => { for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; try { ws.ping(); } catch {} } }, 8000);
let tk = 0, lastLoop = Date.now(), acc = 0;
// FIX: setInterval(50) fires late when the host CPU is shared (free tiers), and every late tick made the whole game run slower than
// real time (rubber-banding). Run a fixed 20 Hz step but catch up on missed steps (max 4 per wake-up).
setInterval(() => {
  const now = Date.now(); acc = Math.min(acc + (now - lastLoop), 400); lastLoop = now;
  let steps = 0;
  while (acc >= DT * 1000 - 1 && steps++ < 4) {
    acc -= DT * 1000; tk++;
    for (const g of games.values()) {
      try { g.tick(DT * SPEED); if ((tk & 1) === 0 && (acc < DT * 1000 - 1 || steps >= 4)) g.broadcast(); } catch (e) { console.error('tick error', e); }
      if (!g.players.size && !g.specs.size) { g.idle += DT; if (g.idle > 30) { games.delete(g.id); console.log('Closed rift game', g.id); } } else g.idle = 0;
    }
  }
}, 25);
server.listen(process.env.PORT || 3100, () => console.log('Rift Arena server on port', process.env.PORT || 3100));
                                                                                                                                                                                
