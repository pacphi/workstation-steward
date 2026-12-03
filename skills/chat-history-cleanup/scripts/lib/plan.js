// plan.js: the proposed action for each new row, by the four buckets. Nothing here acts: the catalog records
// "Proposed: …" until the user approves a bucket and the action is verified.
//   empty chat                                 → Delete (empty)
//   no artifacts                               → Archive (the link keeps working from the catalog)
//   every artifact found in a repo (match.js)  → Delete (in repo/Doc)
//   anything else                              → Review (one by one with the user)
const PROPOSED = { empty: 'Proposed: Delete (empty)', archive: 'Proposed: Archive', inRepo: 'Proposed: Delete (in repo/Doc)', review: 'Proposed: Review' };
// DONE — what a verified action records, by the proposal it carried out
const DONE = { delete: { [PROPOSED.empty]: 'Deleted (empty)', [PROPOSED.inRepo]: 'Deleted (in repo/Doc)', default: 'Deleted (reviewed)' }, archive: 'Archived' };

function bucket(r) {
  if (!r.msgs) return 'empty';
  if (!(r.artifacts || []).length) return 'archive';
  if (r.match && r.match.matched) return 'inRepo';
  return 'review';
}

// propose(rows) — rows with Action set to the proposal, and counts by bucket
function propose(rows) {
  const counts = { empty: 0, archive: 0, inRepo: 0, review: 0 };
  const out = rows.map(r => { const b = bucket(r); counts[b]++; return { ...r, bucket: b, Action: PROPOSED[b] }; });
  return { rows: out, counts };
}

// done(action, proposal) — the Action a verified archive or delete records
const done = (action, proposal) => (action === 'archive' ? DONE.archive : DONE.delete[proposal] || DONE.delete.default);

module.exports = { PROPOSED, bucket, propose, done };
