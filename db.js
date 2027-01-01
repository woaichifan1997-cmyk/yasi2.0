(function (global) {
  'use strict';
  const DB_NAME = 'ielts_offline_pwa_db', DB_VERSION = 1, CFG_KEY = 'ielts_pwa_cfg_v1', BATCH_SIZE = 200;
  const EBBINGHAUS_HOURS = [12, 24, 48, 96, 168, 360], DAY_MS = 86400000, HOUR_MS = 3600000;
  const DEFAULT_CONFIG = { theme: 'system', targetWords: 8000, stage: 'L1', dailyNew: 20, dailyReview: 30, pageSize: 40, accent: 'en-GB' };
  const KEY_PROP = { words: 'id', srs: 'wordId', mistakes: 'key', progress: 'key', checkins: 'date', customSpeaking: 'id' };
  const mem = { words: new Map(), srs: new Map(), mistakes: new Map(), progress: new Map(), checkins: new Map(), customSpeaking: new Map() };
  let dbInst = null, memMode = false, memCfg = Object.assign({}, DEFAULT_CONFIG), wIdx = [], topics = [];
  const cp = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
  const tick = () => new Promise((r) => setTimeout(r, 0));

  function getLocalDateKey(ts) {
    const d = ts ? new Date(ts) : new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function loadConfig() {
    try { const p = JSON.parse((global.localStorage && global.localStorage.getItem(CFG_KEY)) || 'null'); if (p && typeof p === 'object') memCfg = Object.assign({}, DEFAULT_CONFIG, p); } catch (e) {}
    return Object.assign({}, memCfg);
  }
  function saveConfig(patch) {
    memCfg = Object.assign({}, memCfg, patch || {});
    try { if (global.localStorage) global.localStorage.setItem(CFG_KEY, JSON.stringify(memCfg)); } catch (e) {}
    return Object.assign({}, memCfg);
  }
  function openDB() {
    if (dbInst) return Promise.resolve(dbInst);
    if (memMode || !global.indexedDB) { memMode = true; return Promise.resolve(null); }
    return new Promise((res) => {
      try {
        const req = global.indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains('words')) { const s = db.createObjectStore('words', { keyPath: 'id' }); s.createIndex('by_level', 'level'); s.createIndex('by_topic', 'topic'); s.createIndex('by_source', 'source'); }
          if (!db.objectStoreNames.contains('srs')) { const s = db.createObjectStore('srs', { keyPath: 'wordId' }); s.createIndex('by_due', 'dueAt'); s.createIndex('by_status', 'status'); }
          if (!db.objectStoreNames.contains('mistakes')) { const s = db.createObjectStore('mistakes', { keyPath: 'key' }); s.createIndex('by_module', 'module'); s.createIndex('by_next', 'nextReviewAt'); }
          if (!db.objectStoreNames.contains('progress')) db.createObjectStore('progress', { keyPath: 'key' });
          if (!db.objectStoreNames.contains('checkins')) db.createObjectStore('checkins', { keyPath: 'date' });
          if (!db.objectStoreNames.contains('customSpeaking')) db.createObjectStore('customSpeaking', { keyPath: 'id' }).createIndex('by_category', 'category');
        };
        req.onsuccess = (e) => { dbInst = e.target.result; dbInst.onversionchange = () => { try { dbInst.close(); } catch (x) {} dbInst = null; }; res(dbInst); };
        req.onerror = req.onblocked = () => { memMode = true; res(null); };
      } catch (e) { memMode = true; res(null); }
    });
  }
  function tx(s, mode, fn, mfn) {
    return openDB().then((db) => {
      if (!db) return mfn(mem[s]);
      return new Promise((res, rej) => {
        try {
          const t = db.transaction(s, mode), st = t.objectStore(s); let out;
          const r = fn(st, (v) => { out = v; });
          if (r && mode === 'readonly') { r.onsuccess = () => res(out !== undefined ? out : (r.result || null)); r.onerror = () => res(null); }
          else { t.oncomplete = () => res(out); t.onerror = t.onabort = () => rej(t.error || new Error('IDB失败')); }
        } catch (e) { rej(e); }
      });
    });
  }
  const g1 = (s, k) => tx(s, 'readonly', (st) => st.get(k), (m) => cp(m.get(k) || null));
  const p1 = (s, v) => tx(s, 'readwrite', (st, d) => { st.put(v); d(v); }, (m) => { m.set(v[KEY_PROP[s]], cp(v)); return v; });
  const d1 = (s, k) => tx(s, 'readwrite', (st, d) => { st.delete(k); d(true); }, (m) => { m.delete(k); return true; });
  const gAll = (s) => tx(s, 'readonly', (st) => st.getAll(), (m) => Array.from(m.values()).map(cp)).then((r) => r || []);
  const pMany = (s, a) => (!a || !a.length) ? Promise.resolve(0) : tx(s, 'readwrite', (st, d) => { a.forEach((x) => st.put(x)); d(a.length); }, (m) => { a.forEach((x) => m.set(x[KEY_PROP[s]], cp(x))); return a.length; });
  function gMany(s, ks) {
    if (!ks || !ks.length) return Promise.resolve([]);
    return openDB().then((db) => {
      if (!db) return ks.map((k) => cp(mem[s].get(k))).filter(Boolean);
      return new Promise((res) => {
        try {
          const st = db.transaction(s, 'readonly').objectStore(s), out = new Array(ks.length); let left = ks.length;
          ks.forEach((k, i) => { const r = st.get(k); r.onsuccess = r.onerror = () => { out[i] = r.result || null; if (--left === 0) res(out.filter(Boolean)); }; });
        } catch (e) { res([]); }
      });
    });
  }
  function normList(v) {
    const a = Array.isArray(v) ? v : (typeof v === 'string' && v.trim() ? v.split(/[;|｜；、]+/) : []), out = [], seen = new Set();
    a.forEach((x) => { const s = String(x || '').trim(), k = s.toLowerCase(); if (s && !seen.has(k)) { seen.add(k); out.push(s); } });
    return out;
  }
  function normLevel(l, fb) {
    const r = String(l || fb || 'L3').trim().toUpperCase();
    return /^L?1/.test(r) || r.indexOf('基础') !== -1 ? 'L1' : (/^L?2/.test(r) || r.indexOf('通用') !== -1 ? 'L2' : (/^L?3/.test(r) || r.indexOf('核心') !== -1 ? 'L3' : (/^L?4/.test(r) || /学术|替换/.test(r) ? 'L4' : (fb || 'L3'))));
  }
  function normalizeWordRecord(raw, dl, src) {
    if (!raw || typeof raw !== 'object') return null;
    const word = String(raw.word || raw.term || raw.en || raw.english || '').trim();
    if (!word) return null;
    return {
      id: word.toLowerCase(), word, ipa: String(raw.ipa || raw.phonetic || '').trim(), pos: String(raw.pos || raw.partOfSpeech || '').trim(),
      meaning: String(raw.meaning || raw.zh || raw.definition || raw.def || '').trim(), level: normLevel(raw.level, dl || 'L3'),
      topic: String(raw.topic || raw.category || raw.tag || '通用').trim() || '通用', root: String(raw.root || raw.etymology || '').trim(),
      collocations: normList(raw.collocations || raw.collocation || raw.phrases), synonyms: normList(raw.synonyms || raw.synonym || raw.paraphrases),
      example: String(raw.example || raw.sentence || '').trim(), exampleZh: String(raw.exampleZh || raw.example_zh || raw.sentenceZh || '').trim(),
      mnemonic: String(raw.mnemonic || raw.memory || raw.note || '').trim(), customMnemonic: String(raw.customMnemonic || '').trim(),
      source: src || raw.source || 'custom', updatedAt: Number(raw.updatedAt) || Date.now()
    };
  }
  function mergeWordRecords(e, n) {
    if (!e) return n;
    return {
      id: e.id, word: e.word || n.word, ipa: e.ipa || n.ipa, pos: e.pos || n.pos, meaning: e.meaning || n.meaning, level: n.level || e.level || 'L3',
      topic: e.topic && e.topic !== '通用' ? e.topic : (n.topic || e.topic || '通用'), root: e.root || n.root,
      collocations: normList([].concat(e.collocations || [], n.collocations || [])), synonyms: normList([].concat(e.synonyms || [], n.synonyms || [])),
      example: e.example || n.example, exampleZh: e.exampleZh || n.exampleZh, mnemonic: e.mnemonic || n.mnemonic,
      customMnemonic: e.customMnemonic || n.customMnemonic || '', source: e.source === 'custom' ? 'custom' : (n.source || e.source), updatedAt: Date.now()
    };
  }
  async function rebuildWordIndex() {
    const all = (await gAll('words')).sort((a, b) => a.word.localeCompare(b.word)), ts = new Set();
    wIdx = all.map((w) => { ts.add(w.topic || '通用'); return { id: w.id, word: w.word, m: w.meaning || '', lv: w.level || 'L3', tp: w.topic || '通用', syn: (w.synonyms || []).join(' ').toLowerCase() }; });
    topics = Array.from(ts).sort();
    return { total: wIdx.length, topics: topics.slice() };
  }
  async function seedWords(list) {
    if (!Array.isArray(list) || !list.length) return 0;
    const seen = new Set((await gAll('words')).map((w) => w.id)), add = [];
    list.forEach((x) => { const r = normalizeWordRecord(x, x.level, 'seed'); if (r && !seen.has(r.id)) { seen.add(r.id); add.push(r); } });
    for (let i = 0; i < add.length; i += BATCH_SIZE) await pMany('words', add.slice(i, i + BATCH_SIZE));
    await rebuildWordIndex(); return add.length;
  }
  function parseDelimitedRows(text, delim) {
    const rows = [], s = String(text || '').replace(/^\uFEFF/, ''); let row = [], f = '', q = false;
    for (let i = 0; i < s.length; i++) {
      const c = s.charAt(i), nx = s.charAt(i + 1);
      if (q) { if (c === '"' && nx === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
      else if (c === '"') q = true;
      else if (c === delim) { row.push(f.trim()); f = ''; }
      else if (c === '\r' || c === '\n') { if (c === '\r' && nx === '\n') i++; row.push(f.trim()); if (row.some(Boolean)) rows.push(row); row = []; f = ''; }
      else f += c;
    }
    row.push(f.trim()); if (row.some(Boolean)) rows.push(row); return rows;
  }
  const ALIAS = { word:'word',term:'word',english:'word',en:'word','单词':'word',ipa:'ipa',phonetic:'ipa','音标':'ipa',pos:'pos',partofspeech:'pos','词性':'pos',meaning:'meaning',definition:'meaning',def:'meaning',zh:'meaning','释义':'meaning','中文':'meaning',level:'level',stage:'level','级别':'level','阶段':'level',topic:'topic',category:'topic',tag:'topic','话题':'topic','分类':'topic',root:'root',etymology:'root','词根':'root','词根词缀':'root',collocations:'collocations',collocation:'collocations',phrases:'collocations','搭配':'collocations',synonyms:'synonyms',synonym:'synonyms',paraphrases:'synonyms','同义词':'synonyms','同义替换':'synonyms',example:'example',sentence:'example','例句':'example',examplezh:'exampleZh',sentencezh:'exampleZh','例句翻译':'exampleZh','例句中文':'exampleZh',mnemonic:'mnemonic',memory:'mnemonic',note:'mnemonic','助记':'mnemonic' };
  const DCOLS = ['word','ipa','pos','meaning','level','topic','root','collocations','synonyms','example','exampleZh','mnemonic'];
  function parseWordImportText(raw, hint, dl) {
    const t = String(raw || '').replace(/^\uFEFF/, '').trim(); if (!t) return [];
    let fmt = (hint || 'auto').toLowerCase();
    if (fmt === 'auto') { const f0 = t.charAt(0), ln0 = t.split(/\r?\n/)[0] || ''; fmt = f0 === '[' || f0 === '{' ? 'json' : (ln0.indexOf('\t') !== -1 ? 'tsv' : (ln0.indexOf(',') !== -1 ? 'csv' : 'txt')); }
    if (fmt === 'json') { const p = JSON.parse(t); return (Array.isArray(p) ? p : (p.words || [])).map((x) => normalizeWordRecord(x, dl, 'custom')).filter(Boolean); }
    if (fmt === 'csv' || fmt === 'tsv') {
      const rows = parseDelimitedRows(t, fmt === 'tsv' ? '\t' : ','); if (!rows.length) return [];
      const mp = rows[0].map((h) => ALIAS[String(h || '').trim().toLowerCase().replace(/[\s_-]+/g, '')] || '');
      const hdr = mp.indexOf('word') !== -1, cols = hdr ? mp : DCOLS, out = [];
      for (let r = hdr ? 1 : 0; r < rows.length; r++) {
        const o = {}; rows[r].forEach((v, c) => { if (cols[c]) o[cols[c]] = v; });
        const rec = normalizeWordRecord(o, dl, 'custom'); if (rec) out.push(rec);
      }
      return out;
    }
    return t.split(/\r?\n/).map((ln) => ln.trim()).filter((ln) => ln && ln.charAt(0) !== '#').map((ln) => {
      let o;
      if (ln.indexOf('\t') !== -1) { const p = ln.split('\t').map((s) => s.trim()); o = { word: p[0], meaning: p[1], ipa: p[2], example: p[3] }; }
      else if (ln.indexOf('|') !== -1) { const p = ln.split('|').map((s) => s.trim()); o = { word: p[0], ipa: p[1], meaning: p[2], level: p[3] || dl, example: p[4], mnemonic: p[5] }; }
      else if (/\s+[-–—]\s+/.test(ln)) { const i = ln.search(/\s+[-–—]\s+/); o = { word: ln.slice(0, i).trim(), meaning: ln.slice(i).replace(/^\s+[-–—]\s+/, '').trim() }; }
      else o = { word: ln, meaning: '' };
      return normalizeWordRecord(o, dl, 'custom');
    }).filter(Boolean);
  }
  async function importWordsBatch(rawItems, dl, onProg) {
    const map = new Map(); let skipped = 0;
    rawItems.forEach((x) => { const r = normalizeWordRecord(x, dl, 'custom'); if (!r) skipped++; else map.set(r.id, map.has(r.id) ? mergeWordRecords(map.get(r.id), r) : r); });
    const ded = Array.from(map.values()), total = ded.length; let added = 0, merged = 0, processed = 0;
    for (let i = 0; i < total; i += BATCH_SIZE) {
      const chunk = ded.slice(i, i + BATCH_SIZE), em = new Map((await gMany('words', chunk.map((w) => w.id))).map((w) => [w.id, w]));
      const put = chunk.map((inc) => { const e = em.get(inc.id); if (e) { merged++; return mergeWordRecords(e, inc); } added++; return inc; });
      await pMany('words', put); processed += chunk.length;
      if (onProg) onProg({ processed, total, added, merged, skipped });
      await tick();
    }
    await rebuildWordIndex(); return { total, added, merged, skipped, librarySize: wIdx.length };
  }
  const getAllSRSMap = () => gAll('srs').then((a) => new Map(a.map((s) => [s.wordId, s])));
  async function queryWordsPage(o) {
    o = o || {}; const q = String(o.query || '').trim().toLowerCase(), lv = o.level || 'ALL', tp = o.topic || 'ALL', sf = o.srsFilter || 'ALL';
    const ps = Math.min(50, Math.max(30, Number(o.pageSize) || 40)), sm = await getAllSRSMap(), now = Date.now(), ids = [];
    for (let i = 0; i < wIdx.length; i++) {
      const it = wIdx[i];
      if ((lv !== 'ALL' && it.lv !== lv) || (tp !== 'ALL' && it.tp !== tp)) continue;
      if (q && it.id.indexOf(q) === -1 && it.m.toLowerCase().indexOf(q) === -1 && it.syn.indexOf(q) === -1) continue;
      if (sf !== 'ALL') { const s = sm.get(it.id); if ((sf === 'new' && s) || (sf === 'due' && (!s || s.dueAt > now)) || (sf === 'learning' && (!s || s.status !== 'learning')) || (sf === 'mastered' && (!s || s.status !== 'mastered'))) continue; }
      ids.push(it.id);
    }
    const total = ids.length, totalPages = Math.max(1, Math.ceil(total / ps)), page = Math.min(totalPages, Math.max(1, Number(o.page) || 1));
    const ws = await gMany('words', ids.slice((page - 1) * ps, page * ps));
    return { rows: ws.map((w) => ({ word: w, srs: sm.get(w.id) || null })), total, page, pageSize: ps, totalPages, topics: topics.slice(), libraryTotal: wIdx.length };
  }
  const getWordById = (id) => g1('words', String(id || '').toLowerCase());
  async function updateCustomMnemonic(id, txt) { const w = await getWordById(id); if (!w) return null; w.customMnemonic = String(txt || '').trim(); w.updatedAt = Date.now(); return p1('words', w); }
  function getWordsByLevel(lv, lim) { const ids = []; for (let i = 0; i < wIdx.length && (!lim || ids.length < lim); i++) if (!lv || lv === 'ALL' || wIdx[i].lv === lv) ids.push(wIdx[i].id); return gMany('words', ids); }
  function previewSRS(ext, r, nowTs) {
    const now = nowTs || Date.now(), c = ext || { wordId: '', reps: 0, intervalDays: 0, ease: 2.5, lapses: 0 };
    let reps = +c.reps || 0, iv = +c.intervalDays || 0, ease = +c.ease || 2.5, lapses = +c.lapses || 0, status = 'learning', dueAt;
    if (r === 1) { lapses++; reps = 0; iv = 0; ease = Math.max(1.3, +(ease - 0.2).toFixed(2)); dueAt = now + 600000; }
    else if (r === 2) { iv = reps === 0 ? 0.5 : Math.max(1, Math.round(iv * 12) / 10); reps = Math.max(1, reps); ease = Math.max(1.3, +(ease - 0.15).toFixed(2)); dueAt = now + Math.round(iv * DAY_MS); status = iv >= 21 ? 'mastered' : 'learning'; }
    else if (r === 3) { iv = reps === 0 ? 1 : (reps === 1 ? 3 : (reps === 2 ? 6 : Math.max(7, Math.round(iv * ease)))); reps++; dueAt = now + Math.round(iv * DAY_MS); status = iv >= 21 ? 'mastered' : 'review'; }
    else { iv = reps === 0 ? 4 : (reps === 1 ? 8 : Math.max(10, Math.round(iv * ease * 1.3))); reps++; ease = Math.min(2.8, +(ease + 0.15).toFixed(2)); dueAt = now + Math.round(iv * DAY_MS); status = iv >= 21 ? 'mastered' : 'review'; }
    return { wordId: c.wordId, reps, intervalDays: iv, ease, lapses, dueAt, status, lastReviewedAt: now, label: r === 1 ? '10分钟' : (iv < 1 ? Math.round(iv * 24) + '小时' : Math.round(iv) + '天') };
  }
  async function rateWordSRS(id, r) {
    const k = String(id || '').toLowerCase(), ext = await g1('srs', k), nx = previewSRS(ext, r, Date.now());
    nx.wordId = k; delete nx.label; await p1('srs', nx);
    if (r === 1) { const w = await g1('words', k); if (w) await recordMistake({ module: 'word', refId: k, prompt: w.word + (w.ipa ? ' ' + w.ipa : ''), answer: (w.pos ? w.pos + ' ' : '') + w.meaning, note: w.mnemonic || w.example }); }
    await incrementCheckin(ext ? 'reviewWords' : 'newWords', 1); return nx;
  }
  async function getStudyQueue(stage, lim) {
    const max = lim || 25, now = Date.now(), sm = await getAllSRSMap(), due = [], nw = [];
    wIdx.forEach((it) => { if (stage && stage !== 'ALL' && it.lv !== stage) return; const s = sm.get(it.id); if (!s) nw.push(it.id); else if (s.dueAt <= now) due.push({ id: it.id, d: s.dueAt }); });
    const picked = due.sort((a, b) => a.d - b.d).slice(0, max).map((x) => x.id);
    for (let i = 0; i < nw.length && picked.length < max; i++) picked.push(nw[i]);
    return { items: (await gMany('words', picked)).map((w) => ({ word: w, srs: sm.get(w.id) || null })), dueCount: due.length, newCount: nw.length };
  }
  async function recordMistake(info) {
    if (!info || !info.module || !info.refId) return null;
    const key = info.module + ':' + String(info.refId).toLowerCase(), now = Date.now(), e = await g1('mistakes', key);
    return p1('mistakes', { key, module: info.module, refId: String(info.refId), prompt: String(info.prompt || ''), answer: String(info.answer || ''), note: String(info.note || ''), wrongCount: e ? (+e.wrongCount || 0) + 1 : 1, ebbinghausStep: 0, nextReviewAt: now + EBBINGHAUS_HOURS[0] * HOUR_MS, resolved: false, updatedAt: now });
  }
  async function reviewMistake(key, ok) {
    const e = await g1('mistakes', key); if (!e) return null; const now = Date.now();
    if (ok) { e.ebbinghausStep = (+e.ebbinghausStep || 0) + 1; e.resolved = e.ebbinghausStep >= EBBINGHAUS_HOURS.length; e.nextReviewAt = now + (e.resolved ? 30 * DAY_MS : EBBINGHAUS_HOURS[e.ebbinghausStep] * HOUR_MS); }
    else { e.ebbinghausStep = 0; e.wrongCount = (+e.wrongCount || 0) + 1; e.resolved = false; e.nextReviewAt = now + EBBINGHAUS_HOURS[0] * HOUR_MS; }
    e.updatedAt = now; return p1('mistakes', e);
  }
  const getMistakes = (mod) => gAll('mistakes').then((a) => a.filter((m) => !m.resolved && (!mod || mod === 'ALL' || m.module === mod)).sort((x, y) => x.nextReviewAt - y.nextReviewAt));
  const getCheckin = (dk) => { const d = dk || getLocalDateKey(); return g1('checkins', d).then((r) => r || { date: d, reviewWords: 0, newWords: 0, ipaDone: 0, speakingDone: 0, grammarDone: 0 }); };
  async function incrementCheckin(f, d) { const r = await getCheckin(); r[f] = Math.max(0, (+r[f] || 0) + (d || 1)); return p1('checkins', r); }
  const setProgressItem = (k, v) => p1('progress', { key: String(k), value: v, updatedAt: Date.now() });
  const getAllProgressMap = () => gAll('progress').then((a) => { const m = {}; a.forEach((x) => { m[x.key] = x.value; }); return m; });
  async function getDashboardStats() {
    const config = loadConfig(), sm = await getAllSRSMap(), cks = await gAll('checkins'), mks = await getMistakes('ALL'), now = Date.now();
    const byLevel = { L1: { total: 0, learned: 0, mastered: 0, due: 0 }, L2: { total: 0, learned: 0, mastered: 0, due: 0 }, L3: { total: 0, learned: 0, mastered: 0, due: 0 }, L4: { total: 0, learned: 0, mastered: 0, due: 0 } };
    let learnedTotal = 0, masteredTotal = 0, dueTotal = 0;
    wIdx.forEach((it) => { const b = byLevel[it.lv] || byLevel.L3; b.total++; const s = sm.get(it.id); if (s) { learnedTotal++; b.learned++; if (s.status === 'mastered') { masteredTotal++; b.mastered++; } if (s.dueAt <= now) { dueTotal++; b.due++; } } });
    const act = new Set(cks.filter((c) => (c.reviewWords || 0) + (c.newWords || 0) + (c.ipaDone || 0) + (c.speakingDone || 0) + (c.grammarDone || 0) > 0).map((c) => c.date));
    const todayK = getLocalDateKey(), cur = new Date(); let streak = 0;
    if (!act.has(todayK)) cur.setDate(cur.getDate() - 1);
    for (let i = 0; i < 365 && act.has(getLocalDateKey(cur.getTime())); i++) { streak++; cur.setDate(cur.getDate() - 1); }
    const last7 = [];
    for (let off = 6; off >= 0; off--) { const d = new Date(); d.setDate(d.getDate() - off); const dk = getLocalDateKey(d.getTime()); last7.push({ date: dk, label: (d.getMonth() + 1) + '/' + d.getDate(), active: act.has(dk), isToday: dk === todayK }); }
    return { config, libraryTotal: wIdx.length, learnedTotal, masteredTotal, dueTotal, activeMistakes: mks.length, dueMistakes: mks.filter((m) => m.nextReviewAt <= now).length, byLevel, today: await getCheckin(todayK), streak, last7 };
  }
  const getCustomSpeaking = () => gAll('customSpeaking').then((a) => a.sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)));
  const saveCustomSpeaking = (it) => p1('customSpeaking', { id: it.id || ('cspk_' + Date.now() + '_' + Math.floor(Math.random() * 1e4)), category: it.category || 'custom', title: String(it.title || '自定义口语').trim(), en: String(it.en || '').trim(), zh: String(it.zh || '').trim(), annotated: String(it.annotated || it.en || '').trim(), keywords: normList(it.keywords), tip: String(it.tip || '自定义').trim(), createdAt: +it.createdAt || Date.now() });
  async function saveCustomSpeakingBatch(a) { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] && String(a[i].en || '').trim()) { await saveCustomSpeaking(a[i]); n++; } return n; }
  const deleteCustomSpeaking = (id) => d1('customSpeaking', id);
  async function exportBackup(mode) {
    const m = mode === 'full' ? 'full' : 'progress', ws = await gAll('words');
    const p = { schema: 'ielts-offline-pwa-backup', version: 1, mode: m, exportedAt: new Date().toISOString(), config: loadConfig(), srs: await gAll('srs'), mistakes: await gAll('mistakes'), progress: await gAll('progress'), checkins: await gAll('checkins'), customSpeaking: await gAll('customSpeaking') };
    if (m === 'full') p.words = ws;
    else { p.customMnemonics = {}; p.customWords = []; ws.forEach((w) => { if (w.customMnemonic) p.customMnemonics[w.id] = w.customMnemonic; if (w.source === 'custom') p.customWords.push(w); }); }
    return p;
  }
  async function importBackup(p, onProg) {
    if (!p || p.schema !== 'ielts-offline-pwa-backup') throw new Error('备份格式无效');
    if (p.config) saveConfig(p.config);
    const wl = Array.isArray(p.words) ? p.words : (Array.isArray(p.customWords) ? p.customWords : []);
    const ws = wl.length ? await importWordsBatch(wl, 'L3', onProg) : { added: 0, merged: 0 };
    if (p.customMnemonics) {
      const ext = await gMany('words', Object.keys(p.customMnemonics));
      await pMany('words', ext.filter((w) => p.customMnemonics[w.id]).map((w) => { w.customMnemonic = String(p.customMnemonics[w.id]); return w; }));
    }
    for (const s of ['srs', 'mistakes', 'progress', 'checkins', 'customSpeaking']) if (Array.isArray(p[s])) for (let i = 0; i < p[s].length; i += BATCH_SIZE) await pMany(s, p[s].slice(i, i + BATCH_SIZE));
    await rebuildWordIndex(); return { mode: p.mode || 'unknown', wordsAdded: ws.added || 0, wordsMerged: ws.merged || 0, srsCount: Array.isArray(p.srs) ? p.srs.length : 0 };
  }
  async function requestPersistence() {
    const info = { supported: false, persisted: false, usageBytes: 0, quotaBytes: 0 };
    try {
      const st = global.navigator && global.navigator.storage;
      if (st) {
        if (st.persisted) { info.supported = true; info.persisted = await st.persisted(); }
        if (!info.persisted && st.persist) { info.supported = true; info.persisted = await st.persist(); }
        if (st.estimate) { const e = await st.estimate(); info.usageBytes = +e.usage || 0; info.quotaBytes = +e.quota || 0; }
      }
    } catch (e) {}
    return info;
  }

  global.IeltsDB = { BATCH_SIZE, EBBINGHAUS_HOURS, DEFAULT_CONFIG, getLocalDateKey, loadConfig, saveConfig, openDB, seedWords, rebuildWordIndex, parseDelimitedRows, parseWordImportText, normalizeWordRecord, mergeWordRecords, importWordsBatch, queryWordsPage, getWordById, getWordsByLevel, updateCustomMnemonic, previewSRS, rateWordSRS, getAllSRSMap, getStudyQueue, recordMistake, reviewMistake, getMistakes, getCheckin, incrementCheckin, setProgressItem, getAllProgressMap, getDashboardStats, getCustomSpeaking, saveCustomSpeaking, saveCustomSpeakingBatch, deleteCustomSpeaking, exportBackup, importBackup, requestPersistence };
})(typeof window !== 'undefined' ? window : globalThis);
