/* Judging an address — what gets through the front door, and what is
 * handed back with a question.
 *
 * Ruth, 21 December: "some emails are not even real emails, something needs
 * to make sure that these are real emails because somone can put
 * riirirj@gnail.com and still get accepted".
 *
 * Nothing here claims to know an address is real. The code that arrives is
 * the only thing that can say that. These checks are about the two kinds of
 * address a code can never reach.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeEmail, domainMeant, tidyEmail } from '../src/email.js';

/* --------------------------------------------- addresses that are addresses */

test('an ordinary address is let through', () => {
  for (const good of [
    'rose.smith@gmail.com',
    'luke.mbanya@kharis.org',
    'tech@kharis.org',
    'a@b.co',
    "o'neill@outlook.com",
    'rose+rota@gmail.com',
    'rose_smith@btinternet.com',
    'somebody@a-church.org.uk',
    'rose@mail.department.kharis.org',
  ]) {
    assert.equal(judgeEmail(good).ok, true, good + ' was turned away');
  }
});

test('it is tidied on the way through, so case and spaces never matter', () => {
  const out = judgeEmail('  Rose.Smith@GMAIL.com  ');
  assert.equal(out.ok, true);
  assert.equal(out.email, 'rose.smith@gmail.com');
  assert.equal(tidyEmail('  TECH@Kharis.ORG '), 'tech@kharis.org');
});

/* ------------------------------------------------- and things that are not */

test('nothing at all is asked for plainly', () => {
  assert.equal(judgeEmail('').ok, false);
  assert.equal(judgeEmail('   ').why, 'Type your email address.');
  assert.equal(judgeEmail(null).ok, false);
  assert.equal(judgeEmail(undefined).ok, false);
});

test('a phone number is told the Hub signs in by email', () => {
  /* The box said 'Email or mobile' for months and a mobile never once
     worked. The least it can do is say so. */
  for (const phone of ['07700900123', '+44 7700 900123', '(020) 7946 0958', '020-7946-0958']) {
    const out = judgeEmail(phone);
    assert.equal(out.ok, false, phone + ' was taken for an address');
    assert.match(out.why, /phone number/);
  }
});

test('a name, a word, a sentence: not an address', () => {
  for (const bad of ['rose smith', 'rose', 'who?', 'rose at gmail dot com', 'rose@', '@gmail.com']) {
    assert.equal(judgeEmail(bad).ok, false, bad + ' was taken for an address');
  }
});

test('two @ signs, or none', () => {
  assert.match(judgeEmail('rose@@gmail.com').why, /one @/);
  assert.match(judgeEmail('rose@gmail@com').why, /one @/);
  assert.match(judgeEmail('rose.gmail.com').why, /one @/);
});

test('the part after the @ has to be a domain', () => {
  assert.match(judgeEmail('rose@gmail').why, /needs a dot/);
  assert.equal(judgeEmail('rose@gmail..com').ok, false);
  assert.equal(judgeEmail('rose@-gmail.com').ok, false);
  assert.equal(judgeEmail('rose@gmail-.com').ok, false);
  assert.equal(judgeEmail('rose@gmail.c').ok, false);
  assert.equal(judgeEmail('rose@gmail.1').ok, false);
  assert.equal(judgeEmail('rose@gmail.com.').ok, false);
});

test('the part before the @ has to be something', () => {
  assert.equal(judgeEmail('.rose@gmail.com').ok, false);
  assert.equal(judgeEmail('rose.@gmail.com').ok, false);
  assert.equal(judgeEmail('ro..se@gmail.com').ok, false);
  assert.equal(judgeEmail('ro se@gmail.com').ok, false);
  assert.equal(judgeEmail('r'.repeat(65) + '@gmail.com').ok, false);
});

/* ------------------------------------------- the one Ruth actually hit */

test('a slip in the domain is handed back with the question', () => {
  const out = judgeEmail('riirirj@gnail.com');
  assert.equal(out.ok, false, 'gnail.com went straight through');
  assert.match(out.why, /Did you mean riirirj@gmail\.com\?/);
  assert.equal(out.meant, 'riirirj@gmail.com');
});

test('the usual slips are all caught', () => {
  const pairs = [
    ['rose@gnail.com', 'rose@gmail.com'],
    ['rose@gmial.com', 'rose@gmail.com'],
    ['rose@gmai.com', 'rose@gmail.com'],
    ['rose@gmail.co', 'rose@gmail.com'],
    ['rose@hotmial.com', 'rose@hotmail.com'],
    ['rose@hotmail.couk', 'rose@hotmail.co.uk'],
    ['rose@yaho.com', 'rose@yahoo.com'],
    ['rose@outlok.com', 'rose@outlook.com'],
    ['rose@icloud.co', 'rose@icloud.com'],
    ['rose@kharis.or', 'rose@kharis.org'],
  ];
  for (const [typed, meant] of pairs) {
    const out = judgeEmail(typed);
    assert.equal(out.ok, false, typed + ' went straight through');
    assert.equal(out.meant, meant, typed + ' was not read as ' + meant);
  }
});

test('the suggestion keeps the name in front of the @', () => {
  assert.equal(judgeEmail('luke.mbanya@gnail.com').meant, 'luke.mbanya@gmail.com');
});

test('it is a question, never a correction', () => {
  /* Somebody really might be at a domain nobody else has heard of, so the
     answer never says 'wrong' and never changes the address itself. */
  const out = judgeEmail('rose@gnail.com');
  assert.ok(!/wrong|invalid|not valid/i.test(out.why), 'it called the address wrong');
  assert.match(out.why, /\?$/);
});

test('a domain nowhere near a common one is left alone', () => {
  for (const own of [
    'rose@spurgeons-road-baptist.org.uk',
    'rose@mycompany.io',
    'rose@nhs.net',
    'rose@parliament.uk',
  ]) {
    assert.equal(judgeEmail(own).ok, true, own + ' was second-guessed');
  }
});

test('a common domain spelt right is never questioned', () => {
  for (const d of ['gmail.com', 'kharis.org', 'hotmail.co.uk', 'icloud.com', 'proton.me']) {
    assert.equal(domainMeant(d), null, d + ' was questioned');
    assert.equal(judgeEmail('rose@' + d).ok, true);
  }
});

test('a short domain gets one slip, not two', () => {
  /* Two changes to a five-letter domain is a different company, not a typo. */
  assert.equal(domainMeant('sky.com'), null);
  assert.equal(domainMeant('sly.com'), 'sky.com');
  assert.equal(domainMeant('flybe.com'), null);
});
