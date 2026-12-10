// Same fake DOM as season.test.mjs:41-52, prints what season.js writes into #next-club-day.
import { readFileSync } from 'node:fs';
const dir = process.argv[2];
const mk = (tag) => ({ tag, children: [], hidden: false, className: '', textContent: '', href: '',
  appendChild(c) { this.children.push(c); }, listeners: {}, addEventListener(e, f) { this.listeners[e] = f; } });
const els = { 'club-days': mk('ul'), month: mk('select'), 'next-club-day': mk('p') };
els.month.value = 'all';
const doc = { getElementById: (id) => els[id], createElement: mk };
const lw = {};
new Function('window', readFileSync(dir + '/kite/events.js', 'utf8'))(lw);
lw.KITE_CLUB_LEADERS = {};
new Function('window', readFileSync(dir + '/kite/leaders.js', 'utf8'))(lw);
new Function('window', 'document', readFileSync(dir + '/kite/season.js', 'utf8'))(lw, doc);
console.log(JSON.stringify(els['next-club-day'].textContent), 'length', els['next-club-day'].textContent.length);
