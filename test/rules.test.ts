import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawPost, fitHeadline, FORMATS, MOTIFS, TONES } from '../src/art.ts';
import { PostError, Studio } from '../src/posts.ts';

const brief = { business: 'Harbour Coffee', headline: 'Warm cups for cold mornings', caption: 'Open from 7.' };
const NOW = Date.parse('2027-01-10T08:00:00Z');
const make = (o = {}) => new Studio({ stepMs: 2, now: () => NOW, ...o });
const later = '2027-01-15T10:00:00+01:00';
const says = (part: string) => (e: unknown) => e instanceof PostError && e.message.includes(part);

test('a post is made in three steps and is not scheduled by itself', async () => {
  const s = make(); const p = s.create(brief);
  assert.equal(p.view.status, 'making');
  await p.done;
  assert.equal(p.view.status, 'ready'); assert.equal(p.view.step, 3); assert.match(p.image ?? '', /^<svg/); assert.equal(p.view.scheduledFor, undefined);
});
test('suggesting a time does not schedule, only the approval key does', async () => {
  const s = make(); const p = s.create(brief); await p.done; const { id } = p.view;
  s.suggest(id, later);
  assert.equal(p.view.status, 'waiting_for_approval'); assert.equal(p.view.scheduledFor, undefined);
  for (const key of ['', 'x', 'x'.repeat(p.key.length)]) assert.throws(() => s.approve(id, 1, later, key), says('Only the person'));
  s.approve(id, 1, later, p.key);
  assert.equal(p.view.status, 'scheduled'); assert.equal(p.view.scheduledFor, '2027-01-15T09:00:00.000Z');
  assert.throws(() => s.suggest(id, later), says('already approved'));
});
test('an edit cancels the approval, and an old preview cannot approve the new version', async () => {
  const s = make(); const p = s.create(brief); await p.done; const { id } = p.view;
  s.approve(id, 1, later, p.key);
  s.edit(id, { caption: 'Open from 8.' });
  assert.equal(p.view.scheduledFor, undefined); assert.throws(() => s.approve(id, 2, later, p.key), says('not ready'));
  await p.done;
  assert.equal(p.view.status, 'ready'); assert.throws(() => s.approve(id, 1, later, p.key), says('changed'));
});
test('an edit during the work wins over the older version', async () => {
  const s = make({ stepMs: 15 }); const p = s.create(brief); const old = p.done;
  await new Promise((r) => setTimeout(r, 20));
  s.edit(p.view.id, { headline: 'Second headline' });
  await old; assert.equal(p.view.status, 'making');
  await p.done; assert.match(p.image ?? '', /Second/); assert.equal(p.view.step, 3);
});
test('a failed post explains itself and can be tried again', async () => {
  const s = make({ failOnce: true }); const p = s.create(brief); await p.done; const { id } = p.view;
  assert.equal(p.view.status, 'failed'); assert.match(p.view.problem ?? '', /try again/); assert.throws(() => s.suggest(id, later), says('failed'));
  s.retry(id); await p.done; assert.equal(p.view.status, 'ready'); assert.equal(p.view.problem, undefined);
  assert.throws(() => s.retry(id), says('did not fail'));
});
test('past, far and unreadable times are refused', async () => {
  const s = make(); const p = s.create(brief); await p.done;
  assert.throws(() => s.suggest(p.view.id, '2027-01-10T07:00:00Z'), says('passed'));
  assert.throws(() => s.suggest(p.view.id, '2028-01-10T07:00:00Z'), says('90 days'));
  assert.throws(() => s.approve(p.view.id, 1, 'soon', p.key), says('read that time'));
});
test('bad input is refused', () => {
  const s = make();
  assert.throws(() => s.create({ ...brief, headline: ' ' })); assert.throws(() => s.create({ ...brief, headline: 'a'.repeat(61) })); assert.throws(() => s.create({ ...brief, business: 'a\nb' }));
  assert.throws(() => s.edit(s.create(brief).view.id, {}), says('what to change'));
});
test('a word that is too long for the image gives a clear error', async () => {
  const s = make(); const p = s.create({ ...brief, headline: 'a'.repeat(40) }); await p.done;
  assert.equal(p.view.status, 'failed'); assert.match(p.view.problem ?? '', /does not fit/);
});
test('old posts are dropped at the limit', () => {
  const s = make({ limit: 2 }); const first = s.create(brief); s.create(brief); s.create(brief);
  return assert.rejects(s.get(first.view.id), says('cannot find'));
});
test('text is escaped and every look can be drawn', () => {
  for (const tone of TONES) for (const motif of MOTIFS) for (const format of FORMATS) {
    const svg = drawPost({ business: '<b>&"', headline: '<script>x</script>', tone, motif, format });
    assert.ok(!svg.includes('<script') && !svg.includes('<b>') && !svg.includes('undefined') && !svg.includes('NaN'));
  }
  assert.equal(fitHeadline('Fresh bread', 900, 400)?.size, 148);
});
