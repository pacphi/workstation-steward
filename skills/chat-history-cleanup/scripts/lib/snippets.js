// snippets.js: the JavaScript the agent runs in the user's signed-in claude.ai tab, through the session's browser
// tool. claude.ai has no public API for chat history, so these call the same endpoints the web app uses, from the page,
// with the page's own session: no cookie or token ever leaves the browser, and nothing here can reach another site.
// Each snippet is one expression whose value is a JSON string. They use synchronous requests, so they work in browser
// tools that don't wait for promises; that blocks the tab while they run, so batches are kept small.
const { normalize } = require('./normalize.js');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_READ = 10;     // chats per read snippet: each record is small, but tool results are cut at a few thousand words
const MAX_ACT = 25;      // archive or delete calls per act snippet: about 30 s at the pace below
const PACE_MS = 1200;    // between write calls; claude.ai answers 429 to faster bulk runs
const BACKOFF_MS = 20000;

const uuid = (u, what = 'chat') => {
  if (!UUID.test(String(u))) throw new Error(`not a ${what} id: ${u}`);
  return String(u);
};
const iso = s => {
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw new Error(`not a date: ${s}`);
  return d.toISOString();
};
const wrap = body => `(function(){\n${body}\n})()`;
const base = org => `var B='/api/organizations/${uuid(org, 'organization')}/chat_conversations';\n`
  + 'function get(u){var x=new XMLHttpRequest();x.open("GET",u,false);x.send();return x;}\n';

// orgs() — the organizations this browser is signed in to: [{uuid, name}]
const orgs = () => wrap('var x=new XMLHttpRequest();x.open("GET","/api/organizations",false);x.send();'
  + 'if(x.status!==200)return JSON.stringify({error:"GET /api/organizations "+x.status+" (signed in to claude.ai in this tab?)"});'
  + 'return JSON.stringify(JSON.parse(x.responseText).map(function(o){return {uuid:o.uuid,name:o.name};}));');

// list({org, from, to, exclude}) — every chat created between from and to (ISO instants), archived ones included,
// minus the ids in exclude (already in the catalog): [{uuid, name, created_at, archived, project}]
function list({ org, from, to, exclude = [] }) {
  const skip = exclude.map(u => uuid(u));
  return wrap(base(org)
    + `var F=${JSON.stringify(iso(from))},T=${JSON.stringify(iso(to))},S=new Set(${JSON.stringify(skip)}),all=[];\n`
    + 'for(var off=0;off<20000;off+=100){var x=get(B+"?limit=100&offset="+off);'
    + 'if(x.status!==200)return JSON.stringify({error:"list "+x.status+" at offset "+off});'
    + 'var a=JSON.parse(x.responseText);all=all.concat(a);if(a.length<100)break;}\n'
    + 'var out=all.filter(function(c){return c.created_at>=F&&c.created_at<=T&&!S.has(c.uuid);})'
    + '.map(function(c){return {uuid:c.uuid,name:c.name,created_at:c.created_at,archived:Boolean(c.is_archived),project:c.project_uuid||null};})'
    + '.sort(function(a,b){return a.created_at<b.created_at?1:-1;});\n'
    + 'return JSON.stringify({total:all.length,chats:out});');
}

// read({org, uuids}) — each chat reduced by normalize() in the page: [record] (normalize.js)
function read({ org, uuids }) {
  const ids = uuids.map(u => uuid(u));
  if (!ids.length || ids.length > MAX_READ) throw new Error(`read takes 1 to ${MAX_READ} chats at a time, got ${ids.length}`);
  return wrap(base(org) + `var normalize=${normalize.toString()};\n`
    + `return JSON.stringify(${JSON.stringify(ids)}.map(function(u){var x=get(B+"/"+u+"?tree=True&rendering_mode=messages&render_all_tools=true");`
    + 'if(x.status!==200)return {uuid:u,error:"GET "+x.status};return normalize(JSON.parse(x.responseText));}));');
}

// act({org, items}) — archive or delete each chat, paced, backing off on 429, then read it back to verify:
// [{uuid, action, status, verified, detail}]. A delete is verified by a 404, an archive by is_archived = true
function act({ org, items }) {
  const list = items.map(i => {
    if (!['archive', 'delete'].includes(i.action)) throw new Error(`action must be archive or delete, got ${i.action}`);
    return { uuid: uuid(i.uuid), action: i.action };
  });
  if (!list.length || list.length > MAX_ACT) throw new Error(`act takes 1 to ${MAX_ACT} chats at a time, got ${list.length}`);
  return wrap(base(org)
    + `var L=${JSON.stringify(list)},P=${PACE_MS},W=${BACKOFF_MS};\n`
    + 'function wait(ms){var t=Date.now();while(Date.now()-t<ms){}}\n'
    + 'function send(i){var x=new XMLHttpRequest();if(i.action==="archive"){x.open("PUT",B+"/"+i.uuid+"?rendering_mode=raw",false);'
    + 'x.setRequestHeader("Content-Type","application/json");x.send(JSON.stringify({is_archived:true}));}else{x.open("DELETE",B+"/"+i.uuid,false);x.send();}return x.status;}\n'
    + 'var out=[];for(var k=0;k<L.length;k++){var i=L[k];if(k)wait(P);var s=send(i),n=0;while(s===429&&n<3){wait(W);s=send(i);n++;}\n'
    + 'var g=get(B+"/"+i.uuid),ok=i.action==="delete"?g.status===404:(g.status===200&&JSON.parse(g.responseText).is_archived===true);\n'
    + 'out.push({uuid:i.uuid,action:i.action,status:s,verified:ok,detail:"read back: "+g.status});if(s===429)break;}\n'
    + 'return JSON.stringify(out);');
}

module.exports = { orgs, list, read, act, MAX_READ, MAX_ACT, PACE_MS, UUID };
