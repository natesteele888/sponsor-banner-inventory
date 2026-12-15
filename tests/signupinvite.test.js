// The invite: new businesses get one feather-blue button to the sign-up page;
// past sponsors keep the thank-you email with the two links.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '../apps-script/Outreach.gs'), 'utf8');
const pick = n => { const i = src.indexOf('function ' + n + '('); let d = 0, j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && !--d) return src.slice(i, k + 1); } };
const ctx = { SEASON: '2027', outreachWhen_: r => r.when || '', outreachBizName_: r => r.company, outreachGreet_: () => 'there',
              leagueLogoUrl_: () => 'https://example.org/logo.png' };
vm.createContext(ctx);
vm.runInContext(['outreachInvite_', 'outreachMail_', 'outreachText_', 'outreachHtml_', 'outreachInviteText_', 'outreachInviteHtml_'].map(pick).join('\n'), ctx);
const join = 'https://example.org/sponsor.html?join';
const s = { sign: 'Sample Person\nBoard member', join: join, levels: 'https://example.org/levels', signup: 'https://example.org/form' };
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

const t = ctx.outreachInviteText_({ company: 'Sample Co' }, 'Pat', s, join);
ok(t.startsWith('Hi Pat,\n\nThank you for taking a minute'), 'opens with a thank-you');
ok(t.includes('Sample Co would be interested'), 'names the business');
ok(t.includes(join), 'plain text keeps the link');
ok(!t.includes('example.org/form') && !t.includes('example.org/levels'), 'no old links');
const h = ctx.outreachInviteHtml_(t, join);
ok((h.match(/<a /g) || []).length === 1, 'one link only');
ok(h.includes('Become a 2027 sponsor') && h.includes('#2E52E8'), 'feather-blue button');
ok(!/#f5b82e|#e0a800|gold/i.test(h), 'no gold');
ok(h.includes('src="https://example.org/logo.png"'), 'league logo on top');
ok(!/sample co/i.test(join), 'link carries nothing about the business');

const mNew = ctx.outreachMail_({ company: 'Sample Co' }, 'Pat', s);
ok(mNew.invite && mNew.html.includes(join), 'new business gets the invite');
const mPast = ctx.outreachMail_({ company: 'Sample Co', when: 'last' }, 'Pat', s);
ok(!mPast.invite && mPast.text.includes('example.org/form') && mPast.text.includes('last season'), 'past sponsor keeps the thank-you email');
const mNoJoin = ctx.outreachMail_({ company: 'Sample Co' }, 'Pat', Object.assign({}, s, { join: '' }));
ok(!mNoJoin.invite, 'no join link: falls back to the old email');
const withPacket = ctx.outreachInviteText_({ company: 'Sample Co' }, 'Pat', Object.assign({ packetFile: 'x' }, s), join);
ok(withPacket.includes('attached our 2027 sponsorship packet'), 'mentions the packet when attached');
console.log('signupinvite: ' + n + ' checks pass');
