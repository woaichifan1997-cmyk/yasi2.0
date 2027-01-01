(function (global) {
  'use strict';
  const DB = global.IeltsDB, DATA = global.IeltsData;
  const escapeHTML = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const esc = escapeHTML, escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const debounce = (fn, ms) => { let t; return function () { const a = arguments, c = this; clearTimeout(t); t = setTimeout(() => fn.apply(c, a), ms); }; };
  const shuf = (arr) => { const c = arr.slice(); for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)), t = c[i]; c[i] = c[j]; c[j] = t; } return c; };
  const fmtSec = (n) => { const s = Math.max(0, Math.floor(n)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  const fmtBytes = (b) => { b = +b || 0; return b < 1024 ? b + ' B' : (b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(2) + ' MB'); };
  const fmtDue = (ts) => { const d = ts - Date.now(); if (d <= 0) return '已到期'; const h = Math.round(d / 36e5); return h < 24 ? h + 'h后' : Math.round(h / 24) + 'd后'; };

  function diffSpelling(input, target) {
    const a = String(input || '').trim().toLowerCase(), b = String(target || '').trim().toLowerCase();
    const m = a.length, n = b.length, dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const out = []; let i = 0, j = 0;
    while (i < m && j < n) {
      if (a[i] === b[j]) { out.push({ type: 'ok', ch: b[j] }); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ type: 'del', ch: a[i++] });
      else out.push({ type: 'add', ch: b[j++] });
    }
    while (i < m) out.push({ type: 'del', ch: a[i++] });
    while (j < n) out.push({ type: 'add', ch: b[j++] });
    return out;
  }
  const renderAnnotatedSpeech = (raw) => esc(raw || '').replace(/\*([^*]+)\*/g, '<span class="spk-stress">$1</span>').replace(/\{([^}]+)\}/g, '<span class="spk-weak">$1</span>').replace(/‿/g, '<span class="spk-liaison" aria-hidden="true">‿</span>');
  function makeClozeSentence(ex, word) {
    if (!ex || !word) return esc(ex || '');
    const re = new RegExp('(' + escRe(word) + '[a-z]*)', 'i');
    if (re.test(ex)) return esc(ex).replace(re, '<span class="spk-blank">_____</span>');
    const i = ex.toLowerCase().indexOf(word.toLowerCase());
    return i !== -1 ? esc(ex.slice(0, i)) + '<span class="spk-blank">_____</span>' + esc(ex.slice(i + word.length)) : esc(ex) + ' <span class="spk-blank">(' + esc(word[0]) + '___)</span>';
  }
  function pickCompatibleAudioMime() {
    if (typeof global.MediaRecorder === 'undefined' || !global.MediaRecorder.isTypeSupported) return '';
    const ls = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
    for (let i = 0; i < ls.length; i++) { try { if (global.MediaRecorder.isTypeSupported(ls[i])) return ls[i]; } catch (e) {} }
    return '';
  }

  global.IeltsAppHelpers = { escapeHTML, diffSpelling, renderAnnotatedSpeech, makeClozeSentence, formatSeconds: fmtSec, pickCompatibleAudioMime };
  if (typeof document === 'undefined') return;

  const STAGE = { L1: ['L1 基础', '1.5k'], L2: ['L2 通用', '2k'], L3: ['L3 雅思核心', '3k'], L4: ['L4 学术替换', '1.5k+'] };
  const TITLES = { dashboard: '首页看板', ipa: '音标学习', vocab: '单词记忆', speaking: '口语练习', grammar: '语法学习' };
  const $ = (id) => document.getElementById(id), ga = (el, k) => el.getAttribute(k);
  const bt = (cls, attr, txt) => `<button type="button" class="${cls}" ${attr}>${txt}</button>`;
  const ch = (t, c) => `<span class="chip${c ? ' ' + c : ''}">${esc(t)}</span>`;
  const tabs = (items, cur, attr) => `<div class="subtabs">${items.map(([k, v]) => bt('tab-btn' + (cur === k ? ' is-active' : ''), `data-${attr}="${k}"`, esc(v))).join('')}</div>`;
  const spkBtns = (t) => bt('btn btn-sm btn-soft', `data-speak="${esc(t)}" data-slow="1"`, '0.7x') + bt('btn btn-sm btn-primary', `data-speak="${esc(t)}" data-slow="0"`, '1.0x');
  const on = (root, ev, sel, fn) => root.addEventListener(ev, (e) => { const el = e.target && e.target.closest ? e.target.closest(sel) : null; if (el && root.contains(el)) fn(el, e); });
  const optList = (arr, cur) => arr.map(([v, l]) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('');

  const S = {
    view: 'dashboard', cfg: DB.loadConfig(), swVer: '未检测', swReg: null, waitSW: null, pi: { supported: false, persisted: false, usageBytes: 0, quotaBytes: 0 }, toastT: null,
    ipaTab: 'chart', ipaF: 'all', ipaId: DATA.IPA_DATA[0].id, ipaSc: [0, 0], ipaQ: null,
    vTab: 'flash', rMode: 'standard', fQ: [], fIdx: 0, fFlip: false, fDue: 0, fNew: 0, pMode: 'mcq', pSt: null, mF: 'ALL',
    bQ: '', bLv: 'ALL', bTp: 'ALL', bSrs: 'ALL', bPg: 1, imp: null,
    sTab: 'basic', sIdx: 0, anno: true, hideKw: false, revKw: new Set(), cSpk: [], tH: null, tPh: 'idle', tLeft: 0, pMap: {},
    gTab: 'lessons', gLid: DATA.GRAMMAR_DATA[0].id, gType: 'mcq', dF: 'all', dIdx: 0, gEx: null,
    rec: null, rStream: null, rChunks: [], rUrl: '', rMime: '', rAt: 0, rTick: null, rOn: false, rTid: ''
  };
  const mainEl = $('app-main'), toastEl = $('toast'), netEl = $('net-status'), badgeEl = $('header-mistake-count');
  const wDlg = $('word-dialog'), sDlg = $('settings-dialog'), cDlg = $('confirm-dialog');

  function toast(msg, ms) {
    if (!toastEl) return; toastEl.textContent = String(msg || ''); toastEl.classList.add('is-show');
    clearTimeout(S.toastT); S.toastT = setTimeout(() => toastEl.classList.remove('is-show'), ms || 2500);
  }
  function dlFile(name, content, mime) {
    try { const u = URL.createObjectURL(new Blob([content], { type: mime })), a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); document.body.removeChild(a); setTimeout(() => URL.revokeObjectURL(u), 3000); }
    catch (e) { toast('当前环境不支持下载。'); }
  }
  function applyTheme(t) {
    const m = document.querySelector('meta[name="color-scheme"]');
    if (t === 'dark' || t === 'light') { document.documentElement.setAttribute('data-theme', t); if (m) m.setAttribute('content', t); }
    else { document.documentElement.removeAttribute('data-theme'); if (m) m.setAttribute('content', 'light dark'); }
  }
  function wireDialog(dlg) {
    if (!dlg) return; let down = false;
    const out = (e) => { const r = dlg.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
    dlg.addEventListener('pointerdown', (e) => { down = out(e); });
    dlg.addEventListener('pointerup', (e) => { if (down && out(e) && dlg.open) dlg.close('dismiss'); down = false; });
    dlg.addEventListener('close', () => { dlg.returnValue = ''; });
  }
  const askConfirm = (msg, ok) => new Promise((res) => {
    if (!cDlg || !cDlg.showModal) { res(global.confirm(msg)); return; }
    $('confirm-dialog-msg').textContent = msg; $('confirm-dialog-ok').textContent = ok || '确认';
    const done = () => { const v = cDlg.returnValue; cDlg.returnValue = ''; cDlg.removeEventListener('close', done); res(v === 'ok'); };
    cDlg.addEventListener('close', done); cDlg.showModal();
  });

  const stopTTS = () => { try { if (global.speechSynthesis) global.speechSynthesis.cancel(); } catch (e) {} };
  function speak(txt, slow) {
    const c = String(txt || '').trim(); if (!c) return;
    if (!('speechSynthesis' in global)) { toast('不支持语音朗读'); return; }
    try {
      stopTTS(); const u = new SpeechSynthesisUtterance(c), pref = S.cfg.accent || 'en-GB';
      u.lang = pref; u.rate = slow ? 0.7 : 1.0;
      const vs = global.speechSynthesis.getVoices ? global.speechSynthesis.getVoices() : [];
      if (vs.length) { const v = vs.find((x) => (x.lang || '').toLowerCase() === pref.toLowerCase()) || vs.find((x) => (x.lang || '').toLowerCase().indexOf('en') === 0); if (v) u.voice = v; }
      u.onerror = () => toast('朗读失败：请关闭静音键并下载英语语音包');
      global.speechSynthesis.speak(u);
    } catch (e) { toast('朗读异常，请重试'); }
  }
  function beep() {
    try { const AC = global.AudioContext || global.webkitAudioContext; if (!AC) return; const cx = new AC(), o = cx.createOscillator(), g = cx.createGain(); o.frequency.value = 660; g.gain.value = 0.08; o.connect(g); g.connect(cx.destination); o.start(); setTimeout(() => { try { o.stop(); cx.close(); } catch (e) {} }, 220); } catch (e) {}
  }
  const stopTimer = () => { clearInterval(S.tH); S.tH = null; };
  function freeStream() { clearInterval(S.rTick); S.rTick = null; if (S.rStream) { try { S.rStream.getTracks().forEach((t) => t.stop()); } catch (e) {} S.rStream = null; } S.rOn = false; }
  function stopRec(clear) { if (S.rec && S.rec.state === 'recording') try { S.rec.stop(); } catch (e) {} freeStream(); if (clear && S.rUrl) { try { URL.revokeObjectURL(S.rUrl); } catch (e) {} S.rUrl = ''; S.rMime = ''; } }
  async function toggleRec(tid) {
    if (S.rOn) { if (S.rec && S.rec.state === 'recording') S.rec.stop(); return; }
    if (!global.navigator || !global.navigator.mediaDevices || !global.navigator.mediaDevices.getUserMedia) { toast('需 HTTPS 或 localhost 才能录音'); return; }
    if (typeof global.MediaRecorder === 'undefined') { toast('当前 Safari 不支持 MediaRecorder'); return; }
    try {
      stopTTS(); const st = await global.navigator.mediaDevices.getUserMedia({ audio: true });
      S.rStream = st; S.rChunks = []; S.rTid = tid || '';
      const mime = pickCompatibleAudioMime(); let mr;
      if (mime) { try { mr = new global.MediaRecorder(st, { mimeType: mime }); } catch (e) { mr = new global.MediaRecorder(st); } } else mr = new global.MediaRecorder(st);
      S.rec = mr; S.rMime = mr.mimeType || mime || 'audio/mp4';
      mr.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) S.rChunks.push(ev.data); };
      mr.onstop = () => {
        const fm = S.rMime || (S.rChunks[0] && S.rChunks[0].type) || 'audio/mp4';
        if (S.rChunks.length) { if (S.rUrl) try { URL.revokeObjectURL(S.rUrl); } catch (e) {} S.rUrl = URL.createObjectURL(new Blob(S.rChunks, { type: fm })); S.rMime = fm; }
        freeStream(); paintRec();
      };
      mr.start(); S.rOn = true; S.rAt = Date.now(); paintRec();
      S.rTick = setInterval(() => { const el = $('rec-t'); if (el) el.textContent = fmtSec((Date.now() - S.rAt) / 1000); }, 250);
    } catch (e) { freeStream(); toast('录音失败：请检查麦克风权限与 HTTPS'); }
  }
  const recHTML = (tid) => {
    const has = S.rUrl && S.rTid === tid, d = pickCompatibleAudioMime() || '默认';
    return `<div class="recorder-box" id="rec-box" data-tid="${esc(tid)}"><div class="row-between"><strong>录音自听对比（本机）</strong>${ch(S.rOn ? '录音中' : 'MIME:' + (S.rMime || d))}</div><div class="muted" style="margin:4px 0 8px">仅真实回放对比，无离线 STT 自动打分。</div><div class="row">${bt('btn ' + (S.rOn ? 'btn-danger' : 'btn-accent'), `data-rec="${esc(tid)}"`, S.rOn ? '停止录音' : '开始录音')}<span id="rec-t" class="mono muted">${S.rOn ? fmtSec((Date.now() - S.rAt) / 1000) : '00:00'}</span>${has ? bt('btn btn-sm btn-ghost', 'data-rec-clr="1"', '清除') : ''}</div>${has ? `<audio controls playsinline preload="metadata" src="${esc(S.rUrl)}"></audio>` : ''}</div>`;
  };
  function paintRec() { const b = $('rec-box'); if (!b) return; const d = document.createElement('div'); d.innerHTML = recHTML(ga(b, 'data-tid')); b.parentNode.replaceChild(d.firstChild, b); }
  const updNet = () => { const o = global.navigator ? global.navigator.onLine : true; netEl.textContent = o ? '在线' : '离线可用'; netEl.classList.toggle('is-online', o); netEl.classList.toggle('is-offline', !o); };
  const updBadge = async () => { const m = await DB.getMistakes('ALL'); badgeEl.textContent = String(m.length); badgeEl.classList.toggle('is-zero', !m.length); };

  function go(v, sk, sv) {
    stopTTS(); stopTimer(); stopRec(false); S.view = v;
    if (sk) { S[sk] = sv; if (sk === 'sTab') S.sIdx = 0; }
    document.querySelectorAll('.nav-btn').forEach((b) => { const a = ga(b, 'data-nav') === v; b.classList.toggle('is-active', a); if (a) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    document.title = (TITLES[v] || '首页看板') + ' | 雅思离线学';
    render(); if (global.scrollTo) global.scrollTo(0, 0);
  }
  const render = () => { updBadge(); S.view === 'dashboard' ? rDash() : S.view === 'ipa' ? rIPA() : S.view === 'vocab' ? rVocab() : S.view === 'speaking' ? rSpk() : rGrm(); };

  /* 1. 看板 */
  async function rDash() {
    const st = await DB.getDashboardStats(), cfg = st.config, tg = Math.max(160, +cfg.targetWords || 8000);
    const lp = Math.min(100, Math.round((st.libraryTotal / tg) * 1000) / 10), mp = Math.min(100, Math.round((st.masteredTotal / tg) * 1000) / 10), t = st.today;
    const tasks = [['到期复习词', t.reviewWords, cfg.dailyReview, 'vocab|vTab|flash', '复习'], ['今日新词', t.newWords, cfg.dailyNew, 'vocab|vTab|flash', '背词'], ['音标练习', t.ipaDone, 5, 'ipa|ipaTab|minimal', '音标'], ['口语跟读/话题卡', t.speakingDone, 2, 'speaking|sTab|part2', '口语'], ['语法精讲/刷题', t.grammarDone, 4, 'grammar|gTab|lessons', '语法']];
    mainEl.innerHTML = `<section class="hero-card"><h1 class="page-title">英语与雅思离线学习看板</h1><p class="hero-sub">兼容 iOS 16 · 本地 IndexedDB · 目标 ${tg.toLocaleString()} 词</p>
      <div class="hero-metrics"><div class="hero-stat"><span class="hero-stat-num">${st.libraryTotal.toLocaleString()}</span><span class="hero-stat-lbl">当前词库</span></div><div class="hero-stat"><span class="hero-stat-num">${st.masteredTotal}</span><span class="hero-stat-lbl">已掌握词</span></div><div class="hero-stat"><span class="hero-stat-num">${st.streak} 天</span><span class="hero-stat-lbl">连续打卡</span></div></div>
      <div class="hero-track"><div class="hero-fill" style="width:${Math.max(lp, st.libraryTotal ? 2 : 0)}%"></div></div>
      <div class="hero-foot"><span>扩充 ${lp}%（${st.libraryTotal}/${tg}）</span><span>掌握 ${mp}%</span></div></section>
      <section class="card"><div class="row-between"><h2 class="section-title" style="margin:0">今日任务</h2>${ch('错题到期 ' + st.dueMistakes, st.dueMistakes ? 'chip-danger' : 'chip-success')}</div>
      <div class="stack" style="margin-top:8px">${tasks.map(([n, c, g, j, lb]) => `<div class="task-item${c >= g ? ' is-done' : ''}"><div><div class="task-name">${c >= g ? '✓ ' : ''}${n}</div><div class="muted">${c} / ${g}</div></div>${bt('btn btn-sm ' + (c >= g ? 'btn-success' : 'btn-primary'), `data-jump="${j}"`, lb)}</div>`).join('')}</div></section>
      <section class="card"><h2 class="section-title">学习阶段切换</h2><div class="stage-grid">${['L1', 'L2', 'L3', 'L4'].map((lv) => { const b = st.byLevel[lv], p = b.total ? Math.round((b.mastered / b.total) * 100) : 0; return bt('stage-btn' + (cfg.stage === lv ? ' is-active' : ''), `data-stage="${lv}"`, `<div class="row-between"><span class="stage-title">${STAGE[lv][0]}</span>${ch(STAGE[lv][1])}</div><div class="progress-track" style="margin:6px 0 3px"><div class="progress-fill" style="width:${p}%"></div></div><div class="muted">词 ${b.total} · 学 ${b.learned} · 待 ${b.due}</div>`); }).join('')}</div></section>
      <section class="card"><div class="row-between"><h2 class="section-title" style="margin:0">近 7 天打卡</h2>${ch(`已学 ${st.learnedTotal} · 到期 ${st.dueTotal}`, 'chip-primary')}</div>
      <div class="streak-dots">${st.last7.map((d) => `<div class="streak-day${d.active ? ' is-done' : ''}${d.isToday ? ' is-today' : ''}"><div>${d.label}</div><div>${d.active ? '✓' : '·'}</div></div>`).join('')}</div>
      <div class="row" style="margin-top:10px">${bt('btn btn-soft', 'data-jump="vocab|vTab|browse"', '扩充词库')}${bt('btn btn-ghost', 'data-jump="vocab|vTab|mistakes"', `错题(${st.activeMistakes})`)}${bt('btn btn-ghost', 'data-open-set="1"', '备份设置')}</div></section>`;
  }

  /* 2. 音标 */
  const ipaOf = (id) => DATA.IPA_DATA.find((p) => p.id === id) || DATA.IPA_DATA[0];
  function mkIpaQ(m) {
    if (m === 'minimal') {
      const mp = DATA.IPA_MINIMAL_PAIRS[Math.floor(Math.random() * DATA.IPA_MINIMAL_PAIRS.length)], pr = mp.pairs[Math.floor(Math.random() * mp.pairs.length)], ans = Math.random() < 0.5 ? 0 : 1;
      return { m, prompt: '听发音辨别最小对立体：', audio: pr[ans], opts: [{ l: `${pr[0]}(${pr[2]}) ${mp.a}`, v: 0 }, { l: `${pr[1]}(${pr[3]}) ${mp.b}`, v: 1 }], ans, ref: mp.id, exp: `${mp.a} vs ${mp.b}：${mp.tip}` };
    }
    const t = DATA.IPA_DATA[Math.floor(Math.random() * DATA.IPA_DATA.length)], ex = t.examples[Math.floor(Math.random() * t.examples.length)];
    if (m === 'listen') return { m, prompt: '听词选目标音标：', audio: ex.word, hint: `${ex.word}(${ex.zh})`, opts: shuf([t].concat(shuf(DATA.IPA_DATA.filter((p) => p.id !== t.id && p.category === t.category)).slice(0, 3))).map((p) => ({ l: `${p.symbol} ${p.group}`, v: p.id })), ans: t.id, ref: t.id, exp: `${ex.word} ${ex.ipa} · ${t.mouth}` };
    if (m === 'symbol2word') return { m, prompt: `哪个词含音标 ${t.symbol}？`, sym: t.symbol, opts: shuf([{ l: `${ex.word}(${ex.zh})`, v: t.id }].concat(shuf(DATA.IPA_DATA.filter((p) => p.id !== t.id)).slice(0, 3).map((p) => ({ l: `${p.examples[0].word}(${p.examples[0].zh})`, v: p.id })))), ans: t.id, ref: t.id, exp: `${ex.word} ${ex.ipa} · 拼读 ${t.phonics.join('/')}` };
    const pat = t.phonics[Math.floor(Math.random() * t.phonics.length)];
    return { m, prompt: `组合 “${pat}” 常发哪个音？`, audio: ex.word, opts: shuf([t].concat(shuf(DATA.IPA_DATA.filter((p) => p.id !== t.id && p.phonics.indexOf(pat) === -1)).slice(0, 3))).map((p) => ({ l: `${p.symbol} (${p.examples[0].word})`, v: p.id })), ans: t.id, ref: t.id, exp: `口诀：${t.mnemonic}` };
  }
  function rIPA() {
    const ts = [['chart', '48音标'], ['minimal', '最小对立'], ['listen', '听音选标'], ['symbol2word', '看标选词'], ['phonics', '拼读匹配'], ['shadow', '跟读录音']];
    let body = '';
    if (S.ipaTab === 'chart') {
      const sel = ipaOf(S.ipaId), pt = sel.pairId ? ipaOf(sel.pairId) : null;
      body = `<div class="card"><div class="row" style="margin-bottom:8px">${[['all', '全部48'], ['vowel', '元音20'], ['consonant', '辅音28']].map(([k, l]) => bt('btn btn-sm ' + (S.ipaF === k ? 'btn-primary' : 'btn-ghost'), `data-ipaf="${k}"`, l)).join('')}</div>
        <div class="ipa-grid">${DATA.IPA_DATA.filter((p) => S.ipaF === 'all' || p.category === S.ipaF).map((p) => bt(`ipa-tile ${p.category === 'vowel' ? 'is-vowel' : 'is-consonant'}${p.id === sel.id ? ' is-selected' : ''}`, `data-ipaid="${p.id}"`, `<span class="ipa-tile-sym">${esc(p.symbol)}</span><span class="ipa-tile-tag">${esc(p.group)}</span>`)).join('')}</div>
        <div class="card-soft"><div class="row-between"><div class="row" style="gap:10px"><span class="ipa-detail-sym">${esc(sel.symbol)}</span><div>${ch(sel.group, 'chip-primary')} ${ch(sel.pairType)}<div><strong>口诀：</strong>${esc(sel.mnemonic)}</div></div></div>${pt ? bt('btn btn-sm btn-warn', `data-ipaid="${pt.id}"`, '对比 ' + esc(pt.symbol)) : ''}</div>
        <p style="margin:6px 0 4px"><strong>口型：</strong>${esc(sel.mouth)}</p><p style="margin:0 0 8px"><strong>拼读：</strong>${sel.phonics.map((x) => ch(x, 'mono')).join(' ')}</p>
        <div class="list-gap">${sel.examples.map((e) => `<div class="example-pill"><div><strong>${esc(e.word)}</strong> <span class="ipa-text muted">${esc(e.ipa)}</span> ${esc(e.zh)}</div><div class="row">${spkBtns(e.word)}</div></div>`).join('')}</div></div></div>`;
    } else if (S.ipaTab === 'shadow') {
      const sel = ipaOf(S.ipaId);
      body = `<div class="card"><div class="row" style="margin-bottom:8px"><select id="ipa-sel" aria-label="选择音标" style="max-width:240px">${optList(DATA.IPA_DATA.map((p) => [p.id, `${p.symbol} ${p.group} (${p.examples[0].word})`]), sel.id)}</select></div>
        <div class="card-soft"><div class="row-between"><span class="ipa-detail-sym">${esc(sel.symbol)}</span><div class="row">${spkBtns(sel.examples.map((e) => e.word).join(', '))}</div></div><p style="margin:4px 0">${sel.examples.map((e) => `<strong>${esc(e.word)}</strong> <span class="ipa-text muted">${esc(e.ipa)}</span>`).join(' / ')}</p><div class="muted">${esc(sel.mouth)}</div></div>
        ${recHTML('ipa_' + sel.id)}<div style="margin-top:8px">${bt('btn btn-success', 'id="btn-ipa-sdone"', '完成跟读打卡 +1')}</div></div>`;
    } else {
      if (!S.ipaQ || S.ipaQ.m !== S.ipaTab) S.ipaQ = mkIpaQ(S.ipaTab);
      const q = S.ipaQ, ok = q.done && q.pk === q.ans;
      body = `<div class="card"><div class="row-between"><strong>${ts.find((x) => x[0] === S.ipaTab)[1]}</strong>${ch(`正确 ${S.ipaSc[0]}/${S.ipaSc[1]}`, 'chip-primary')}</div>
        <p>${esc(q.prompt)}</p>${q.sym ? `<div class="ipa-detail-sym" style="text-align:center;margin:6px 0">${esc(q.sym)}</div>` : ''}${q.audio ? `<div class="row">${spkBtns(q.audio)}</div>` : ''}${q.done && q.hint ? `<div class="muted">示范：${esc(q.hint)}</div>` : ''}
        <div class="option-grid">${q.opts.map((o, i) => bt('option-btn' + (q.done ? (o.v === q.ans ? ' is-correct' : (o.v === q.pk ? ' is-wrong' : '')) : ''), `data-ipao="${i}"${q.done ? ' disabled' : ''}`, esc(o.l))).join('')}</div>
        ${q.done ? `<div class="feedback-box ${ok ? 'is-ok' : 'is-bad'}"><strong>${ok ? '正确！' : '答错（已入错题）'}</strong> ${esc(q.exp)}</div><div style="margin-top:8px">${bt('btn btn-primary', 'id="btn-ipa-nx"', '下一题')}</div>` : ''}</div>`;
    }
    mainEl.innerHTML = `<h1 class="page-title">音标学习（48 音标）</h1><p class="page-sub">口型、清浊长短对立、拼读与最小对立体辨音。</p>${tabs(ts, S.ipaTab, 'ipat')}${body}`;
  }

  /* 3. 单词 */
  async function rVocab() {
    mainEl.innerHTML = `<h1 class="page-title">单词记忆（8,000+ 容量）</h1><p class="page-sub">L1→L4 · 4 档 SRS · 艾宾浩斯错题回炉</p>${tabs([['flash', 'SRS闪卡'], ['practice', '多维练习'], ['mistakes', '错题回炉'], ['browse', '词库与导入']], S.vTab, 'vt')}<div id="v-box"></div>`;
    const box = $('v-box');
    S.vTab === 'flash' ? await rFlash(box) : S.vTab === 'practice' ? await rVP(box) : S.vTab === 'mistakes' ? await rMistakes(box) : await rBrowse(box);
  }
  async function rFlash(box) {
    if (!S.fQ.length || S.fIdx >= S.fQ.length) { const q = await DB.getStudyQueue(S.cfg.stage, 25); S.fQ = q.items; S.fDue = q.dueCount; S.fNew = q.newCount; S.fIdx = 0; S.fFlip = false; }
    if (!S.fQ.length) { box.innerHTML = `<div class="card"><strong>当前阶段暂无待学词</strong><div style="margin-top:8px">${bt('btn btn-primary', 'id="btn-fall"', '加载全部阶段')}</div></div>`; return; }
    const { word: w, srs: s } = S.fQ[S.fIdx], pv = [1, 2, 3, 4].map((r) => DB.previewSRS(s, r));
    const hint = S.rMode === 'initial' ? `<div class="flash-hint">首字母：<strong>${esc(w.word[0] + ' ' + '_ '.repeat(Math.max(1, w.word.length - 1)).trim())}</strong><br><span class="muted">${esc((w.pos ? w.pos + ' ' : '') + w.meaning)}</span></div>`
      : (S.rMode === 'cloze' ? `<div class="flash-hint">${makeClozeSentence(w.example, w.word)}<br><span class="muted">${esc(w.exampleZh || w.meaning)}</span></div>` : '');
    const show = S.rMode === 'standard' || S.fFlip;
    box.innerHTML = `<div class="card"><div class="row-between"><div class="row">${ch(STAGE[S.cfg.stage || 'L1'][0], 'chip-primary')}${ch('到期 ' + S.fDue)}${ch('新词 ' + S.fNew)}${ch((S.fIdx + 1) + '/' + S.fQ.length)}</div>
      <select id="f-mode" aria-label="回忆模式" style="max-width:136px;min-height:40px">${optList([['standard', '标准闪卡'], ['initial', '首字母提示'], ['cloze', '例句挖空']], S.rMode)}</select></div></div>
      <div class="flashcard"><div style="text-align:center">${ch(w.level + ' · ' + w.topic)}</div><div class="flash-word">${show ? esc(w.word) : '???'}</div>${show && w.ipa ? `<div class="flash-ipa">${esc(w.ipa)}</div>` : ''}<div class="row" style="justify-content:center">${spkBtns(w.word)}</div>
      ${!S.fFlip ? `${hint}<div style="text-align:center;margin-top:10px">${bt('btn btn-accent', 'id="btn-flip" style="min-width:170px"', '显示答案与助记')}</div>` : `<div class="flash-detail">
        <div class="field-row"><span class="field-label">释义</span><strong>${esc((w.pos ? w.pos + ' ' : '') + (w.meaning || '暂无'))}</strong></div>
        ${w.root ? `<div class="field-row"><span class="field-label">词根</span>${esc(w.root)}</div>` : ''}
        ${w.collocations && w.collocations.length ? `<div class="field-row"><span class="field-label">搭配</span>${w.collocations.map((c) => ch(c)).join(' ')}</div>` : ''}
        ${w.synonyms && w.synonyms.length ? `<div class="field-row"><span class="field-label">替换</span>${w.synonyms.map((c) => ch(c, 'chip-primary')).join(' ')}</div>` : ''}
        ${w.example ? `<div class="field-row"><span class="field-label">例句</span>${esc(w.example)}<div class="muted">${esc(w.exampleZh || '')}</div></div>` : ''}
        ${w.mnemonic ? `<div class="field-row"><span class="field-label">助记</span>${esc(w.mnemonic)}</div>` : ''}
        ${w.customMnemonic ? `<div class="field-row"><span class="field-label">我的</span><strong>${esc(w.customMnemonic)}</strong></div>` : ''}
        <div class="row" style="margin-top:8px">${bt('btn btn-sm btn-soft', `data-speak="${esc(w.example || w.word)}" data-slow="0"`, '朗读例句')}${bt('btn btn-sm btn-ghost', `data-wopen="${esc(w.id)}"`, '编辑助记')}</div></div>`}</div>
      ${S.fFlip ? `<div class="srs-grid">${[['重来', 1], ['困难', 2], ['记住', 3], ['秒懂', 4]].map(([lb, r], i) => bt('srs-btn srs-' + r, `data-srs="${r}"`, `${lb}<small>${esc(pv[i].label)}</small>`)).join('')}</div>` : ''}`;
  }
  async function mkVP(mode) {
    let ws = await DB.getWordsByLevel(S.cfg.stage, 60); if (ws.length < 6) ws = await DB.getWordsByLevel('ALL', 60); if (ws.length < 4) return null;
    if (mode === 'spell') return { mode, t: ws[Math.floor(Math.random() * ws.length)], done: false, inp: '', diff: null, ok: false };
    if (mode === 'match') {
      const a = shuf(ws.filter((x) => x.synonyms && x.synonyms.length)).slice(0, 5), cs = a.length >= 4 ? a : shuf(ws).slice(0, 5);
      return { mode, left: cs.map((x) => ({ id: x.id, l: x.word })), right: shuf(cs.map((x) => ({ id: x.id, l: (x.synonyms && x.synonyms[0]) || x.meaning }))), sl: '', m: new Set(), wr: '', mv: 0 };
    }
    const pool = mode === 'cloze' ? ws.filter((x) => x.example) : ws, t = (pool.length ? pool : ws)[Math.floor(Math.random() * (pool.length || ws.length))];
    return { mode, t, opts: shuf([t].concat(shuf(ws.filter((x) => x.id !== t.id)).slice(0, 3))), done: false, pk: '' };
  }
  async function rVP(box) {
    if (!S.pSt || S.pSt.mode !== S.pMode) S.pSt = await mkVP(S.pMode);
    const p = S.pSt, bar = [['mcq', '英→中'], ['zh2en', '中→英'], ['spell', '听音拼写'], ['cloze', '语境完形'], ['match', '同义速配']].map(([k, l]) => bt('btn btn-sm ' + (S.pMode === k ? 'btn-primary' : 'btn-ghost'), `data-pm="${k}"`, l)).join('');
    if (!p) { box.innerHTML = `<div class="card"><div class="row">${bar}</div><p class="muted">词库不足。</p></div>`; return; }
    let h = '';
    if (p.mode === 'spell') {
      const w = p.t;
      h = `<div class="row">${spkBtns(w.word)}</div><div class="flash-hint">${esc((w.pos ? w.pos + ' ' : '') + w.meaning)} · 首字母 <strong>${esc(w.word[0])}</strong>（${w.word.length}位）</div>
        <form id="sp-form" class="row"><input id="sp-in" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="输入拼写" placeholder="输入英文单词" value="${esc(p.inp)}"${p.done ? ' disabled' : ''} style="flex:1;min-width:150px">${p.done ? bt('btn btn-primary', 'id="btn-vpnx"', '下一题') : '<button type="submit" class="btn btn-primary">检查</button>'}</form>
        ${p.done ? `<div class="diff-box">${p.diff.map((d) => `<span class="diff-${d.type}">${esc(d.ch)}</span>`).join('')}</div><div class="muted">绿=对 · 红划=错/多 · 蓝=漏</div><div class="feedback-box ${p.ok ? 'is-ok' : 'is-bad'}">${p.ok ? '拼写正确！' : '正确：<strong>' + esc(w.word) + '</strong>（已入错题）'}</div>` : ''}`;
    } else if (p.mode === 'match') {
      h = `<div class="row-between"><span class="muted">先点左词再点右同义替换：</span>${ch(p.m.size + '/' + p.left.length, 'chip-primary')}</div><div class="match-grid">
        <div class="match-col">${p.left.map((x) => bt('match-btn' + (p.m.has(x.id) ? ' is-matched' : (p.sl === x.id ? ' is-selected' : '')), `data-ml="${esc(x.id)}"${p.m.has(x.id) ? ' disabled' : ''}`, esc(x.l))).join('')}</div>
        <div class="match-col">${p.right.map((x) => bt('match-btn' + (p.m.has(x.id) ? ' is-matched' : (p.wr === x.id ? ' is-wrong' : '')), `data-mr="${esc(x.id)}"${p.m.has(x.id) ? ' disabled' : ''}`, esc(x.l))).join('')}</div></div>
        ${p.m.size === p.left.length ? `<div class="feedback-box is-ok">全部配对！共 ${p.mv} 次。</div><div style="margin-top:8px">${bt('btn btn-primary', 'id="btn-vpnx"', '再来一组')}</div>` : ''}`;
    } else {
      const w = p.t, ok = p.done && p.pk === w.id;
      const hd = p.mode === 'mcq' ? `<div class="flash-word">${esc(w.word)}</div><div class="flash-ipa">${esc(w.ipa || '')}</div><div class="row" style="justify-content:center">${spkBtns(w.word)}</div>` : (p.mode === 'zh2en' ? `<div class="flash-hint"><strong>${esc((w.pos ? w.pos + ' ' : '') + w.meaning)}</strong></div>` : `<div class="flash-hint">${makeClozeSentence(w.example, w.word)}<div class="muted">${esc(w.exampleZh || w.meaning)}</div></div>`);
      h = `${hd}<div class="option-grid">${p.opts.map((o) => bt('option-btn' + (p.done ? (o.id === w.id ? ' is-correct' : (o.id === p.pk ? ' is-wrong' : '')) : ''), `data-vpo="${esc(o.id)}"${p.done ? ' disabled' : ''}`, esc(p.mode === 'mcq' ? ((o.pos ? o.pos + ' ' : '') + o.meaning) : o.word))).join('')}</div>${p.done ? `<div class="feedback-box ${ok ? 'is-ok' : 'is-bad'}"><strong>${ok ? '正确！' : '答错（已入错题）'}</strong> ${esc(w.word + ' ' + w.meaning)}</div><div style="margin-top:8px">${bt('btn btn-primary', 'id="btn-vpnx"', '下一题')}</div>` : ''}`;
    }
    box.innerHTML = `<div class="card"><div class="row" style="margin-bottom:10px">${bar}</div>${h}</div>`;
  }
  async function rMistakes(box) {
    const ls = await DB.getMistakes(S.mF), ml = { word: '单词', ipa: '音标', grammar: '语法' };
    box.innerHTML = `<div class="card"><div class="row-between"><h2 class="section-title" style="margin:0">艾宾浩斯错题</h2><span class="muted">12h→1→2→4→7→15d</span></div>
      <div class="row" style="margin:8px 0">${[['ALL', '全部'], ['word', '单词'], ['ipa', '音标'], ['grammar', '语法']].map(([k, l]) => bt('btn btn-sm ' + (S.mF === k ? 'btn-primary' : 'btn-ghost'), `data-mf="${k}"`, l)).join('')}</div>
      ${ls.length ? ls.map((m) => `<div class="card-soft" style="margin-bottom:8px"><div class="row">${ch(ml[m.module] || m.module, 'chip-primary')}${ch(fmtDue(m.nextReviewAt), m.nextReviewAt <= Date.now() ? 'chip-danger' : 'chip-warn')}${ch(`${m.ebbinghausStep + 1}/6阶·错${m.wrongCount}次`)}</div>
      <div style="margin:6px 0 2px;font-weight:700">${esc(m.prompt)}</div><div class="muted">答案：${esc(m.answer)}</div>${m.note ? `<div class="muted">${esc(m.note)}</div>` : ''}
      <div class="row" style="margin-top:8px">${bt('btn btn-sm btn-success', `data-mkp="${esc(m.key)}"`, '记住了(晋级)')}${bt('btn btn-sm btn-danger', `data-mkf="${esc(m.key)}"`, '忘了(12h)')}</div></div>`).join('') : '<div class="muted">暂无待回炉错题。</div>'}</div>`;
  }
  async function rBrowse(box) {
    const r = await DB.queryWordsPage({ query: S.bQ, level: S.bLv, topic: S.bTp, srsFilter: S.bSrs, page: S.bPg, pageSize: S.cfg.pageSize || 40 }); S.bPg = r.page;
    box.innerHTML = `<div class="card"><div class="row-between"><h2 class="section-title" style="margin:0">分批导入（200/批）</h2>${ch('小写去重合并', 'chip-primary')}</div>
      <div class="filter-grid" style="margin:8px 0"><select id="imp-lv" aria-label="默认分级">${optList([['L1', 'L1 基础'], ['L2', 'L2 通用'], ['L3', 'L3 核心'], ['L4', 'L4 学术']], 'L3')}</select><select id="imp-fmt" aria-label="格式">${optList([['auto', '自动'], ['json', 'JSON'], ['csv', 'CSV'], ['tsv', 'TSV'], ['txt', 'TXT']], 'auto')}</select></div>
      <input id="imp-file" type="file" accept=".json,.csv,.tsv,.txt" aria-label="选择词库" style="margin-bottom:8px">
      <textarea id="imp-txt" placeholder="粘贴 JSON/CSV/TSV/TXT，如：word | /ipa/ | 释义 | L3 | 例句 | 助记"></textarea>
      <div class="row" style="margin-top:8px">${bt('btn btn-primary', 'id="btn-imp"', '开始导入')}${bt('btn btn-sm btn-ghost', 'data-tpl="json"', 'JSON模板')}${bt('btn btn-sm btn-ghost', 'data-tpl="csv"', 'CSV模板')}${bt('btn btn-sm btn-ghost', 'data-tpl="txt"', 'TXT模板')}</div>
      <div id="imp-box">${S.imp ? `<div style="margin-top:8px"><progress class="native-progress" max="${Math.max(1, S.imp.total)}" value="${S.imp.processed}"></progress><div class="muted" id="imp-st">${esc(S.imp.label)}（${S.imp.processed}/${S.imp.total}·增${S.imp.added}·合${S.imp.merged}·跳${S.imp.skipped}）</div></div>` : ''}</div></div>
      <div class="card"><div class="row-between" style="margin-bottom:8px"><h2 class="section-title" style="margin:0">词库（${r.libraryTotal}）</h2>${ch('命中 ' + r.total)}</div>
      <input id="b-q" type="search" placeholder="搜索英文/释义/同义词（250ms 防抖）" value="${esc(S.bQ)}" aria-label="搜索" style="margin-bottom:8px">
      <div class="filter-grid" style="margin-bottom:8px">
        <select id="b-lv" aria-label="级别">${optList([['ALL', '全部级别'], ['L1', 'L1'], ['L2', 'L2'], ['L3', 'L3'], ['L4', 'L4']], S.bLv)}</select>
        <select id="b-tp" aria-label="话题">${optList([['ALL', '全部话题']].concat(r.topics.map((t) => [t, t])), S.bTp)}</select>
        <select id="b-srs" aria-label="状态">${optList([['ALL', '全部状态'], ['new', '未学'], ['due', '到期'], ['learning', '学习中'], ['mastered', '已掌握']], S.bSrs)}</select>
        <select id="b-ps" aria-label="每页">${optList([[30, '30/页'], [40, '40/页'], [50, '50/页']], r.pageSize)}</select></div>
      <div id="w-rows" class="list-gap"></div><div id="w-pg" class="pager"></div></div>`;
    paintRows(r);
  }
  function paintRows(r) {
    const rEl = $('w-rows'), pEl = $('w-pg'); if (!rEl || !pEl) return;
    rEl.innerHTML = r.rows.length ? r.rows.map(({ word: w, srs: s }) => {
      const tg = !s ? ['未学', ''] : (s.status === 'mastered' ? ['已掌握', 'chip-success'] : (s.dueAt <= Date.now() ? ['到期', 'chip-danger'] : ['复习中', 'chip-primary']));
      return `<div class="word-row"><div class="word-row-main"><div class="word-row-title">${esc(w.word)} <span class="ipa-text muted">${esc(w.ipa || '')}</span></div><div class="muted">${esc((w.pos ? w.pos + ' ' : '') + (w.meaning || '待补'))}</div><div class="row" style="margin-top:3px;gap:4px">${ch(w.level)}${ch(w.topic)}${ch(tg[0], tg[1])}</div></div><div class="row">${bt('btn btn-sm btn-soft', `data-speak="${esc(w.word)}" data-slow="0"`, '听')}${bt('btn btn-sm btn-ghost', `data-wopen="${esc(w.id)}"`, '详情')}</div></div>`;
    }).join('') : '<div class="muted">无匹配词条。</div>';
    pEl.innerHTML = `${bt('btn btn-sm btn-ghost', `data-pg="${r.page - 1}"${r.page <= 1 ? ' disabled' : ''}`, '上一页')}<span class="muted">${r.page}/${r.totalPages}页（共${r.total}）</span>${bt('btn btn-sm btn-ghost', `data-pg="${r.page + 1}"${r.page >= r.totalPages ? ' disabled' : ''}`, '下一页')}`;
  }
  async function openWord(id) {
    const w = await DB.getWordById(id); if (!w || !wDlg) return;
    $('word-dialog-title').textContent = w.word + (w.ipa ? ' ' + w.ipa : '');
    $('word-dialog-body').innerHTML = `<div class="stack"><div class="row">${ch(w.level, 'chip-primary')}${ch(w.topic)}${spkBtns(w.word)}</div>
      <div><strong>释义：</strong>${esc((w.pos ? w.pos + ' ' : '') + w.meaning)}</div>${w.root ? `<div><strong>词根：</strong>${esc(w.root)}</div>` : ''}
      ${w.collocations.length ? `<div><strong>搭配：</strong>${w.collocations.map((c) => ch(c)).join(' ')}</div>` : ''}${w.synonyms.length ? `<div><strong>替换：</strong>${w.synonyms.map((s) => ch(s, 'chip-primary')).join(' ')}</div>` : ''}
      ${w.example ? `<div class="card-soft"><div>${esc(w.example)}</div><div class="muted">${esc(w.exampleZh || '')}</div></div>` : ''}${w.mnemonic ? `<div><strong>助记：</strong>${esc(w.mnemonic)}</div>` : ''}
      <hr class="hr"><label for="wd-m"><strong>自定义助记：</strong></label><textarea id="wd-m">${esc(w.customMnemonic || '')}</textarea><div class="row" style="justify-content:flex-end">${bt('btn btn-primary', 'id="wd-sv"', '保存')}</div></div>`;
    $('wd-sv').onclick = async () => { await DB.updateCustomMnemonic(w.id, $('wd-m').value); toast('助记已保存'); wDlg.close('ok'); if (S.view === 'vocab' && S.vTab === 'flash') { const q = S.fQ[S.fIdx]; if (q && q.word.id === w.id) q.word.customMnemonic = $('wd-m').value.trim(); rFlash($('v-box')); } };
    wDlg.showModal();
  }

  /* 4. 口语 */
  function mask(txt, kws) {
    let h = esc(txt || '');
    (kws || []).forEach((k) => { const kw = String(k || '').trim(); if (!kw) return; const rev = S.revKw.has(kw.toLowerCase()); h = h.replace(new RegExp('(' + escRe(kw) + ')', 'ig'), (m) => bt('spk-blank' + (rev ? ' is-revealed' : ''), `data-kw="${esc(kw.toLowerCase())}"`, rev ? esc(m) : '提示')); });
    return h;
  }
  async function rSpk() {
    S.cSpk = await DB.getCustomSpeaking(); S.pMap = await DB.getAllProgressMap();
    const items = S.sTab === 'custom' ? S.cSpk : (DATA.SPEAKING_DATA[S.sTab] || []);
    let body = S.sTab === 'custom' ? `<div class="card"><div class="stack"><input id="cs-t" type="text" placeholder="标题"><textarea id="cs-en" placeholder="单条英文（支持 *重音* {弱读} ‿连读）；批量导入支持 JSON 数组或每行 “标题 | 英文 | 中文 | 关键词”"></textarea><input id="cs-zh" type="text" placeholder="中文译文"><input id="cs-kw" type="text" placeholder="关键词（; 分隔）"><div class="row">${bt('btn btn-primary', 'id="btn-cs-add"', '存单条')}${bt('btn btn-soft', 'id="btn-cs-bat"', '批量导入')}</div></div></div>` : '';
    if (items.length) {
      if (S.sIdx >= items.length) S.sIdx = 0;
      const cur = items[S.sIdx], ev = S.pMap['spk_eval_' + cur.id] || {};
      const sent = S.hideKw ? mask(cur.en, cur.keywords) : (S.anno ? renderAnnotatedSpeech(cur.annotated || cur.en) : esc(cur.en));
      const p2 = S.sTab === 'part2' ? `<div class="timer-box"><div class="row-between"><div><strong>Part 2 倒计时</strong><div class="muted" id="p2-l">${S.tPh === 'prep' ? '1min准备' : (S.tPh === 'speak' ? '2min陈述' : '准备1min→陈述2min')}</div></div><span id="p2-v" class="timer-display">${fmtSec(S.tPh === 'idle' ? 60 : S.tLeft)}</span></div><div class="row" style="margin-top:8px">${bt('btn btn-sm btn-primary', 'data-p2="prep"', '1min准备')}${bt('btn btn-sm btn-accent', 'data-p2="speak"', '2min陈述')}${bt('btn btn-sm btn-ghost', 'data-p2="stop"', '停止')}</div></div>` : '';
      body += `<div class="card"><div class="row-between" style="margin-bottom:8px"><select id="s-sel" aria-label="口语条目" style="flex:1;min-width:160px">${optList(items.map((x, i) => [i, (i + 1) + '. ' + x.title]), S.sIdx)}</select><div class="row">${bt('btn btn-sm btn-ghost', `data-sstep="-1"${S.sIdx <= 0 ? ' disabled' : ''}`, '上条')}${bt('btn btn-sm btn-ghost', `data-sstep="1"${S.sIdx >= items.length - 1 ? ' disabled' : ''}`, '下条')}</div></div>
        ${cur.question ? `<div class="card-soft" style="margin-bottom:8px"><strong>提问：</strong>${esc(cur.question)}${cur.bullets ? `<ul class="cue-list">${cur.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}</div>` : ''}${p2}
        <div class="row" style="margin:8px 0">${spkBtns(cur.en)}${bt('btn btn-sm btn-ghost', 'id="btn-stts"', '停读')}${bt('btn btn-sm ' + (S.anno ? 'btn-accent' : 'btn-ghost'), 'id="btn-anno"', S.anno ? '隐标注' : '显标注')}${bt('btn btn-sm ' + (S.hideKw ? 'btn-warn' : 'btn-ghost'), 'id="btn-mask"', S.hideKw ? '显原文' : '隐词复述')}</div>
        <div class="muted" style="font-size:12px"><span class="spk-liaison">‿</span>连读 · <span class="spk-weak">虚线</span>弱读 · <span class="spk-stress">高亮</span>重音</div>
        <div class="spk-sentence">${sent}</div><div class="muted">译文：${esc(cur.zh || '')}</div>${cur.tip ? `<div class="pitfall-box">技巧：${esc(cur.tip)}</div>` : ''}
        ${recHTML(`spk_${S.sTab}_${S.sIdx}`)}
        <div style="margin-top:10px"><strong>四维自评（自动保存）</strong><div class="checklist">${[['fluency', '流利度：停顿自然'], ['linkers', '连词：while/however/therefore'], ['tense', '时态：过去与现在不混跳'], ['vocab', '词汇：替换重复词并加细节']].map(([k, l]) => `<label class="check-label"><input type="checkbox" data-sev="${k}"${ev[k] ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
        <div class="row" style="margin-top:10px">${bt('btn btn-success', 'id="btn-sdone"', '打卡 +1')}${S.sTab === 'custom' ? bt('btn btn-sm btn-danger', 'id="btn-cs-del"', '删除') : ''}</div></div>`;
    }
    mainEl.innerHTML = `<h1 class="page-title">口语练习（基础 → Part 1–3）</h1><p class="page-sub">影子跟读、连弱重音标注、关键词隐去复述与本地录音自听。</p>${tabs([['basic', '基础30'], ['part1', 'P1(10)'], ['part2', 'P2(6)'], ['part3', 'P3(10)'], ['custom', `自定义(${S.cSpk.length})`]], S.sTab, 'stab')}${body}`;
  }

  /* 5. 语法 */
  const mkGEx = (l, t) => t === 'reorder' ? { lid: l.id, t, pool: shuf(l.exercises[t].chunks), pk: [], done: false, ok: false } : (t === 'backbone' ? { lid: l.id, t, set: new Set(), done: false, ok: false } : { lid: l.id, t, pk: null, done: false, ok: false });
  function gCtx() {
    if (S.gTab === 'lessons') return { l: DATA.GRAMMAR_DATA.find((g) => g.id === S.gLid) || DATA.GRAMMAR_DATA[0], t: S.gType, len: 0 };
    const dk = []; DATA.GRAMMAR_DATA.forEach((g) => ['mcq', 'error', 'reorder', 'backbone'].forEach((t) => { if (S.dF === 'all' || S.dF === t) dk.push({ l: g, t }); }));
    if (S.dIdx >= dk.length) S.dIdx = 0; return { l: dk[S.dIdx].l, t: dk[S.dIdx].t, len: dk.length };
  }
  function gExHTML(l, st) {
    const d = l.exercises[st.t];
    if (st.t === 'mcq') return `<p><strong>[单选]</strong> ${esc(d.q)}</p><div class="option-grid">${d.options.map((o, i) => bt('option-btn' + (st.done ? (i === d.answer ? ' is-correct' : (i === st.pk ? ' is-wrong' : '')) : ''), `data-go="${i}"${st.done ? ' disabled' : ''}`, esc(o))).join('')}</div>${st.done ? `<div class="feedback-box ${st.ok ? 'is-ok' : 'is-bad'}">${st.ok ? '正确！' : '答错（已入错题）'} ${esc(d.exp)}</div>` : ''}`;
    if (st.t === 'error') return `<p><strong>[改错]</strong> ${esc(d.prompt)}</p><div class="token-tray">${d.segments.map((s, i) => bt('word-token' + (st.done ? (i === d.wrongIndex ? ' is-correct' : (i === st.pk ? ' is-extra' : '')) : ''), `data-ge="${i}"${st.done ? ' disabled' : ''}`, esc(s))).join('')}</div>${st.done ? `<div class="feedback-box ${st.ok ? 'is-ok' : 'is-bad'}">${st.ok ? '找对！' : '有误（已入错题）'} 应改：<strong>${esc(d.fix)}</strong>。${esc(d.exp)}</div>` : ''}`;
    if (st.t === 'reorder') {
      const u = new Set(st.pk);
      return `<p><strong>[拼句]</strong> ${esc(d.zh)}</p><div class="token-tray">${st.pk.length ? st.pk.map((pi, pos) => bt('word-token is-picked', `data-gu="${pos}"${st.done ? ' disabled' : ''}`, esc(st.pool[pi]))).join('') : '<span class="muted">点选词块...</span>'}</div><div class="token-tray">${st.pool.map((c, i) => bt('word-token' + (u.has(i) ? ' is-used' : ''), `data-gp="${i}"${st.done || u.has(i) ? ' disabled' : ''}`, esc(c))).join('')}</div>${st.done ? `<div class="feedback-box ${st.ok ? 'is-ok' : 'is-bad'}">${st.ok ? '正确！' : '有误（已入错题）'} ${esc(d.answer.join(' '))}。${esc(d.exp)}</div>` : `<div class="row">${bt('btn btn-primary', 'id="btn-rok"', '提交')}${bt('btn btn-sm btn-ghost', 'id="btn-rrst"', '重置')}</div>`}`;
    }
    const ans = new Set(d.backboneIndices);
    return `<p><strong>[主干]</strong> 点选核心主干（主+谓+宾/表）：</p><div class="token-tray">${d.tokens.map((tok, i) => { const pk = st.set.has(i), c = ans.has(i); return bt('word-token' + (st.done ? (c && pk ? ' is-correct' : (c ? ' is-missed' : (pk ? ' is-extra' : ''))) : (pk ? ' is-picked' : '')), `data-gbb="${i}"${st.done ? ' disabled' : ''}`, esc(tok)); }).join('')}</div>${st.done ? `<div class="muted">绿=对 · 黄=漏 · 红=多余</div><div class="feedback-box ${st.ok ? 'is-ok' : 'is-bad'}">${st.ok ? '精准！' : '偏差（已入错题）'} ${esc(d.exp)}</div>` : bt('btn btn-primary', 'id="btn-bbok"', '核对主干')}`;
  }
  function rGrm() {
    const cx = gCtx(), l = cx.l; if (!S.gEx || S.gEx.lid !== l.id || S.gEx.t !== cx.t) S.gEx = mkGEx(l, cx.t);
    const body = S.gTab === 'lessons' ? `<div class="card"><select id="g-sel" aria-label="选择章节"><optgroup label="基础 8 节">${optList(DATA.GRAMMAR_DATA.filter((g) => g.tier === 'basic').map((g) => [g.id, g.num + '. ' + g.title]), l.id)}</optgroup><optgroup label="雅思进阶 3 节">${optList(DATA.GRAMMAR_DATA.filter((g) => g.tier === 'ielts').map((g) => [g.id, g.num + '. ' + g.title]), l.id)}</optgroup></select>
      <h2 class="section-title" style="margin-top:10px">${l.num}. ${esc(l.title)}</h2><div class="mantra-box">口诀：${esc(l.mantra)}</div><div class="formula-box">${esc(l.formula)}</div>
      <div class="list-gap">${l.examples.map((e) => `<div class="example-pill"><div><strong>${esc(e.en)}</strong><div class="muted">${esc(e.zh)}</div></div>${bt('btn btn-sm btn-soft', `data-speak="${esc(e.en)}" data-slow="0"`, '听')}</div>`).join('')}</div><div class="pitfall-box">易错：${esc(l.pitfall)}</div></div>
      <div class="card"><div class="row-between" style="margin-bottom:8px"><strong>随堂练习</strong><div class="row">${[['mcq', '单选'], ['error', '改错'], ['reorder', '拼句'], ['backbone', '主干']].map(([k, lb]) => bt('btn btn-sm ' + (S.gType === k ? 'btn-primary' : 'btn-ghost'), `data-gt="${k}"`, lb)).join('')}</div></div>${gExHTML(l, S.gEx)}<div style="margin-top:8px">${bt('btn btn-sm btn-ghost', 'id="btn-gredo"', '重做')}</div></div>`
      : `<div class="card"><div class="row-between" style="margin-bottom:8px"><div class="row">${[['all', '全部44'], ['mcq', '单选'], ['error', '改错'], ['reorder', '拼句'], ['backbone', '主干']].map(([k, lb]) => bt('btn btn-sm ' + (S.dF === k ? 'btn-primary' : 'btn-ghost'), `data-df="${k}"`, lb)).join('')}</div>${ch((S.dIdx + 1) + '/' + cx.len, 'chip-primary')}</div><div class="muted">${l.num}. ${esc(l.title)}</div>${gExHTML(l, S.gEx)}<div class="row" style="margin-top:10px">${bt('btn btn-ghost', `data-ds="-1"${S.dIdx <= 0 ? ' disabled' : ''}`, '上一题')}${bt('btn btn-primary', `data-ds="1"${S.dIdx >= cx.len - 1 ? ' disabled' : ''}`, '下一题')}</div></div>`;
    mainEl.innerHTML = `<h1 class="page-title">语法学习（基础 → 长难句）</h1><p class="page-sub">口诀+公式+对照例句+易错提醒，配 44 题。</p>${tabs([['lessons', '11节精讲'], ['drill', '专项刷题(44)']], S.gTab, 'gtab')}${body}`;
  }

  /* 设置弹窗 */
  async function openSet() {
    S.pi = await DB.requestPersistence(); const c = DB.loadConfig(), pi = S.pi;
    $('settings-dialog-body').innerHTML = `<div class="stack"><div class="card-soft"><strong>外观主题</strong><div class="row" style="margin-top:8px">${[['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']].map(([k, l]) => bt('btn btn-sm ' + (c.theme === k ? 'btn-primary' : 'btn-ghost'), `data-th="${k}"`, l)).join('')}</div></div>
      <div class="filter-grid"><div><label for="s-acc" class="muted">口音</label><select id="s-acc">${optList([['en-GB', '英音'], ['en-US', '美音']], c.accent)}</select></div><div><label for="s-tgt" class="muted">目标词量</label><input id="s-tgt" type="number" min="160" max="50000" step="100" value="${esc(c.targetWords)}"></div><div><label for="s-new" class="muted">日新词</label><input id="s-new" type="number" min="5" max="200" value="${esc(c.dailyNew)}"></div><div><label for="s-rev" class="muted">日复习</label><input id="s-rev" type="number" min="5" max="300" value="${esc(c.dailyReview)}"></div></div>
      <div class="row" style="justify-content:flex-end">${bt('btn btn-sm btn-primary', 'id="btn-ssv"', '保存设置')}</div><hr class="hr">
      <div class="card-soft"><strong>离线缓存与存储</strong><div class="muted">CACHE_VERSION：<span class="mono">${esc(S.swVer)}</span></div><div class="muted">persist()：${pi.persisted ? '已锁定持久化' : (pi.supported ? '未锁定（建议添加到主屏幕并备份）' : '不支持查询')}</div><div class="muted">空间：${fmtBytes(pi.usageBytes)}${pi.quotaBytes ? ' / ' + fmtBytes(pi.quotaBytes) : ''}</div><div class="row" style="margin-top:8px">${bt('btn btn-sm btn-ghost', 'id="btn-swc"', '检查更新')}${S.waitSW ? bt('btn btn-sm btn-accent', 'id="btn-swu"', '应用新版') : ''}</div></div>
      <div class="card-soft"><strong>JSON 备份与恢复</strong><div class="row" style="margin:8px 0">${bt('btn btn-sm btn-soft', 'id="btn-ep"', '仅进度备份')}${bt('btn btn-sm btn-primary', 'id="btn-ef"', '全量备份')}</div><label for="imp-bk" class="muted">恢复 .json 备份：</label><input id="imp-bk" type="file" accept=".json,application/json"></div></div>`;
    if (!sDlg.open) sDlg.showModal();
  }

  /* 全局事件委托 */
  const debQ = debounce(async (v) => { S.bQ = v; S.bPg = 1; paintRows(await DB.queryWordsPage({ query: v, level: S.bLv, topic: S.bTp, srsFilter: S.bSrs, page: 1, pageSize: S.cfg.pageSize || 40 })); }, 250);
  function bind() {
    on(document, 'click', '[data-speak]', (el) => speak(ga(el, 'data-speak'), ga(el, 'data-slow') === '1'));
    on(document, 'click', '[data-rec]', (el) => toggleRec(ga(el, 'data-rec')));
    on(document, 'click', '[data-rec-clr]', () => { stopRec(true); paintRec(); });
    on(document, 'click', '[data-wopen]', (el) => openWord(ga(el, 'data-wopen')));
    on(document, 'click', '[data-open-set]', openSet);
    on(document, 'click', '[data-jump]', (el) => { const p = ga(el, 'data-jump').split('|'); go(p[0], p[1], p[2]); });
    on(document, 'click', '.nav-btn', (el) => go(ga(el, 'data-nav')));
    $('btn-open-settings').addEventListener('click', openSet);
    $('btn-header-mistakes').addEventListener('click', () => go('vocab', 'vTab', 'mistakes'));

    on(mainEl, 'click', '[data-stage]', (el) => { const lv = ga(el, 'data-stage'); S.cfg = DB.saveConfig({ stage: lv }); S.fQ = []; S.fIdx = 0; toast('阶段：' + STAGE[lv][0]); rDash(); });
    on(mainEl, 'click', '[data-ipat]', (el) => { S.ipaTab = ga(el, 'data-ipat'); stopRec(false); rIPA(); });
    on(mainEl, 'click', '[data-ipaf]', (el) => { S.ipaF = ga(el, 'data-ipaf'); rIPA(); });
    on(mainEl, 'click', '[data-ipaid]', (el) => { S.ipaId = ga(el, 'data-ipaid'); rIPA(); });
    on(mainEl, 'click', '#btn-ipa-sdone', async () => { await DB.incrementCheckin('ipaDone', 1); toast('已打卡 +1'); });
    on(mainEl, 'click', '#btn-ipa-nx', () => { S.ipaQ = mkIpaQ(S.ipaTab); rIPA(); });
    on(mainEl, 'click', '[data-ipao]', async (el) => { const q = S.ipaQ; if (!q || q.done) return; q.done = true; q.pk = q.opts[+ga(el, 'data-ipao')].v; S.ipaSc[1]++; if (q.pk === q.ans) S.ipaSc[0]++; else await DB.recordMistake({ module: 'ipa', refId: q.ref + '_' + q.m, prompt: q.prompt, answer: q.opts.find((o) => o.v === q.ans).l, note: q.exp }); await DB.incrementCheckin('ipaDone', 1); rIPA(); });

    on(mainEl, 'click', '[data-vt]', (el) => { S.vTab = ga(el, 'data-vt'); rVocab(); });
    on(mainEl, 'click', '#btn-fall', async () => { const q = await DB.getStudyQueue('ALL', 25); S.fQ = q.items; S.fIdx = 0; rFlash($('v-box')); });
    on(mainEl, 'click', '#btn-flip', () => { S.fFlip = true; rFlash($('v-box')); });
    on(mainEl, 'click', '[data-srs]', async (el) => { const r = +ga(el, 'data-srs'); await DB.rateWordSRS(S.fQ[S.fIdx].word.id, r); if (r === 1) toast('已入错题本，10分钟后重现'); S.fIdx++; S.fFlip = false; updBadge(); rFlash($('v-box')); });
    on(mainEl, 'click', '[data-pm]', async (el) => { S.pMode = ga(el, 'data-pm'); S.pSt = await mkVP(S.pMode); rVP($('v-box')); });
    on(mainEl, 'click', '#btn-vpnx', async () => { S.pSt = await mkVP(S.pMode); rVP($('v-box')); });
    on(mainEl, 'click', '[data-vpo]', async (el) => { const p = S.pSt; if (!p || p.done) return; p.done = true; p.pk = ga(el, 'data-vpo'); if (p.pk !== p.t.id) await DB.recordMistake({ module: 'word', refId: p.t.id, prompt: p.t.word, answer: p.t.meaning, note: p.t.mnemonic }); await DB.incrementCheckin('reviewWords', 1); updBadge(); rVP($('v-box')); });
    on(mainEl, 'click', '[data-ml]', (el) => { S.pSt.sl = ga(el, 'data-ml'); S.pSt.wr = ''; rVP($('v-box')); });
    on(mainEl, 'click', '[data-mr]', async (el) => { const p = S.pSt; if (!p.sl) return toast('先点左词'); const r = ga(el, 'data-mr'); p.mv++; if (p.sl === r) { p.m.add(r); p.sl = ''; p.wr = ''; if (p.m.size === p.left.length) await DB.incrementCheckin('reviewWords', 2); } else p.wr = r; rVP($('v-box')); });
    on(mainEl, 'submit', '#sp-form', async (el, e) => { e.preventDefault(); const p = S.pSt; if (!p || p.done) return; const v = $('sp-in').value.trim(); p.inp = v; p.done = true; p.ok = v.toLowerCase() === p.t.word.toLowerCase(); p.diff = diffSpelling(v, p.t.word); if (!p.ok) await DB.recordMistake({ module: 'word', refId: p.t.id, prompt: '听写:' + p.t.meaning, answer: p.t.word, note: '输入:' + (v || '空') }); await DB.incrementCheckin('reviewWords', 1); updBadge(); rVP($('v-box')); });
    on(mainEl, 'click', '[data-mf]', (el) => { S.mF = ga(el, 'data-mf'); rMistakes($('v-box')); });
    on(mainEl, 'click', '[data-mkp]', async (el) => { const r = await DB.reviewMistake(ga(el, 'data-mkp'), true); toast(r && r.resolved ? '6阶完成！' : '已晋级'); updBadge(); rMistakes($('v-box')); });
    on(mainEl, 'click', '[data-mkf]', async (el) => { await DB.reviewMistake(ga(el, 'data-mkf'), false); toast('已重置12h'); updBadge(); rMistakes($('v-box')); });
    on(mainEl, 'click', '[data-pg]', async (el) => { S.bPg = +ga(el, 'data-pg') || 1; paintRows(await DB.queryWordsPage({ query: S.bQ, level: S.bLv, topic: S.bTp, srsFilter: S.bSrs, page: S.bPg, pageSize: S.cfg.pageSize || 40 })); });
    on(mainEl, 'click', '[data-tpl]', (el) => {
      const t = ga(el, 'data-tpl');
      if (t === 'json') dlFile('ielts-tpl.json', JSON.stringify([{ word: 'alleviate', ipa: '/əˈliːvieɪt/', pos: 'v.', meaning: '减轻', level: 'L4', topic: '社会', root: 'al+levi+ate', collocations: ['alleviate traffic'], synonyms: ['relieve', 'mitigate'], example: 'Metro alleviates traffic.', exampleZh: '地铁缓解拥堵。', mnemonic: 'levi=轻' }], null, 2), 'application/json');
      else if (t === 'csv') dlFile('ielts-tpl.csv', 'word,ipa,pos,meaning,level,topic,root,collocations,synonyms,example,exampleZh,mnemonic\nalleviate,/əˈliːvieɪt/,v.,减轻,L4,社会,al+levi+ate,alleviate traffic,relieve;mitigate,"Metro alleviates traffic.",地铁缓解拥堵。,levi=轻\n', 'text/csv');
      else dlFile('ielts-tpl.txt', 'alleviate | /əˈliːvieɪt/ | 减轻 | L4 | Metro alleviates traffic. | levi=轻\n', 'text/plain');
    });
    on(mainEl, 'click', '#btn-imp', async () => {
      const fi = $('imp-file'), lv = $('imp-lv').value; let fmt = $('imp-fmt').value, raw = $('imp-txt').value;
      if (fi.files && fi.files[0]) { try { raw = await fi.files[0].text(); const m = fi.files[0].name.match(/\.(json|csv|tsv|txt)$/i); if (fmt === 'auto' && m) fmt = m[1].toLowerCase(); } catch (e) { return toast('读取失败'); } }
      if (!raw || !raw.trim()) return toast('请选择文件或粘贴文本');
      let arr; try { arr = DB.parseWordImportText(raw, fmt, lv); } catch (e) { return toast('解析失败，请检查格式'); }
      if (!arr.length) return toast('无有效词条');
      $('imp-box').innerHTML = `<div style="margin-top:8px"><progress class="native-progress" max="${arr.length}" value="0"></progress><div class="muted" id="imp-st">导入中...</div></div>`;
      const sum = await DB.importWordsBatch(arr, lv, (pr) => { const pg = mainEl.querySelector('progress.native-progress'), tx = $('imp-st'); if (pg) pg.value = pr.processed; if (tx) tx.textContent = `${pr.processed}/${pr.total}·增${pr.added}·合${pr.merged}·跳${pr.skipped}`; });
      S.imp = { processed: sum.total, total: sum.total, added: sum.added, merged: sum.merged, skipped: sum.skipped, label: '完成，总量' + sum.librarySize }; S.fQ = []; toast(`导入成功：增${sum.added} 合${sum.merged}`); rBrowse($('v-box'));
    });

    on(mainEl, 'click', '[data-stab]', (el) => { stopTTS(); stopTimer(); stopRec(false); S.sTab = ga(el, 'data-stab'); S.sIdx = 0; S.revKw = new Set(); rSpk(); });
    on(mainEl, 'click', '[data-sstep]', (el) => { const items = S.sTab === 'custom' ? S.cSpk : (DATA.SPEAKING_DATA[S.sTab] || []); stopTTS(); stopTimer(); stopRec(true); S.sIdx = Math.max(0, Math.min(Math.max(0, items.length - 1), S.sIdx + +ga(el, 'data-sstep'))); S.revKw = new Set(); rSpk(); });
    on(mainEl, 'click', '#btn-stts', stopTTS);
    on(mainEl, 'click', '#btn-anno', () => { S.anno = !S.anno; rSpk(); });
    on(mainEl, 'click', '#btn-mask', () => { S.hideKw = !S.hideKw; S.revKw = new Set(); rSpk(); });
    on(mainEl, 'click', '[data-kw]', (el) => { const k = ga(el, 'data-kw'); S.revKw.has(k) ? S.revKw.delete(k) : S.revKw.add(k); rSpk(); });
    on(mainEl, 'click', '[data-p2]', (el) => {
      const m = ga(el, 'data-p2'); stopTimer();
      if (m === 'stop') { S.tPh = 'idle'; if ($('p2-v')) $('p2-v').textContent = '01:00'; if ($('p2-l')) $('p2-l').textContent = '已停止'; return; }
      const goP = (ph, sc) => { stopTimer(); S.tPh = ph; S.tLeft = sc; if ($('p2-l')) $('p2-l').textContent = ph === 'prep' ? '1min准备' : '2min陈述'; if ($('p2-v')) $('p2-v').textContent = fmtSec(sc); S.tH = setInterval(() => { S.tLeft--; if ($('p2-v')) $('p2-v').textContent = fmtSec(S.tLeft); if (S.tLeft <= 0) { beep(); if (S.tPh === 'prep') { toast('进入2分钟陈述！'); goP('speak', 120); } else { stopTimer(); S.tPh = 'done'; toast('时间到，请回放自评'); } } }, 1000); };
      goP(m, m === 'prep' ? 60 : 120);
    });
    on(mainEl, 'click', '#btn-cs-add', async () => { const en = $('cs-en').value.trim(); if (!en) return toast('请输入英文'); await DB.saveCustomSpeaking({ title: $('cs-t').value.trim() || '自定义口语', en: en.replace(/[*{}‿]/g, ''), annotated: en, zh: $('cs-zh').value.trim(), keywords: $('cs-kw').value }); S.sIdx = 0; toast('已保存'); rSpk(); });
    on(mainEl, 'click', '#btn-cs-bat', async () => {
      const raw = $('cs-en').value.trim(); if (!raw) return toast('请粘贴 JSON 或 TXT');
      let arr; try { arr = raw[0] === '[' ? JSON.parse(raw) : raw.split(/\r?\n/).filter((l) => l.trim()).map((l) => { const p = l.split('|').map((s) => s.trim()); return p.length >= 2 ? { title: p[0], en: p[1], zh: p[2] || '', keywords: p[3] || '' } : { title: '自定义句', en: p[0] }; }); } catch (e) { return toast('格式错误'); }
      toast('已导入 ' + (await DB.saveCustomSpeakingBatch(arr)) + ' 条'); rSpk();
    });
    on(mainEl, 'click', '#btn-cs-del', async () => { if (!(await askConfirm('删除此条自定义口语？', '删除'))) return; await DB.deleteCustomSpeaking(S.cSpk[S.sIdx].id); S.sIdx = 0; rSpk(); });
    on(mainEl, 'click', '#btn-sdone', async () => { await DB.incrementCheckin('speakingDone', 1); toast('口语打卡 +1'); });

    const finG = async (ok, pr, ans, cx) => { S.gEx.done = true; S.gEx.ok = ok; if (!ok) await DB.recordMistake({ module: 'grammar', refId: cx.l.id + '_' + cx.t, prompt: `[${cx.l.title}] ${pr}`, answer: ans, note: cx.l.exercises[cx.t].exp }); await DB.incrementCheckin('grammarDone', 1); updBadge(); rGrm(); };
    on(mainEl, 'click', '[data-gtab]', (el) => { S.gTab = ga(el, 'data-gtab'); S.gEx = null; rGrm(); });
    on(mainEl, 'click', '[data-gt]', (el) => { S.gType = ga(el, 'data-gt'); S.gEx = null; rGrm(); });
    on(mainEl, 'click', '[data-df]', (el) => { S.dF = ga(el, 'data-df'); S.dIdx = 0; S.gEx = null; rGrm(); });
    on(mainEl, 'click', '[data-ds]', (el) => { S.dIdx = Math.max(0, S.dIdx + +ga(el, 'data-ds')); S.gEx = null; rGrm(); });
    on(mainEl, 'click', '#btn-gredo', () => { S.gEx = null; rGrm(); });
    on(mainEl, 'click', '[data-go]', (el) => { if (S.gEx.done) return; const cx = gCtx(), d = cx.l.exercises.mcq; S.gEx.pk = +ga(el, 'data-go'); finG(S.gEx.pk === d.answer, d.q, d.options[d.answer], cx); });
    on(mainEl, 'click', '[data-ge]', (el) => { if (S.gEx.done) return; const cx = gCtx(), d = cx.l.exercises.error; S.gEx.pk = +ga(el, 'data-ge'); finG(S.gEx.pk === d.wrongIndex, d.segments.join(' '), d.fix, cx); });
    on(mainEl, 'click', '[data-gp]', (el) => { S.gEx.pk.push(+ga(el, 'data-gp')); rGrm(); });
    on(mainEl, 'click', '[data-gu]', (el) => { S.gEx.pk.splice(+ga(el, 'data-gu'), 1); rGrm(); });
    on(mainEl, 'click', '#btn-rrst', () => { S.gEx.pk = []; rGrm(); });
    on(mainEl, 'click', '#btn-rok', () => { const cx = gCtx(), d = cx.l.exercises.reorder; if (S.gEx.pk.length !== S.gEx.pool.length) return toast('请选完词块'); finG(S.gEx.pk.map((i) => S.gEx.pool[i]).join(' ') === d.answer.join(' '), d.zh, d.answer.join(' '), cx); });
    on(mainEl, 'click', '[data-gbb]', (el) => { const i = +ga(el, 'data-gbb'); S.gEx.set.has(i) ? S.gEx.set.delete(i) : S.gEx.set.add(i); rGrm(); });
    on(mainEl, 'click', '#btn-bbok', () => { const cx = gCtx(), d = cx.l.exercises.backbone, ans = new Set(d.backboneIndices); let ok = ans.size === S.gEx.set.size; ans.forEach((v) => { if (!S.gEx.set.has(v)) ok = false; }); finG(ok, d.tokens.join(' '), d.backboneIndices.map((i) => d.tokens[i]).join(' + '), cx); });

    on(mainEl, 'input', '#b-q', (el) => debQ(el.value));
    on(mainEl, 'change', '#ipa-sel', (el) => { S.ipaId = el.value; stopRec(true); rIPA(); });
    on(mainEl, 'change', '#f-mode', (el) => { S.rMode = el.value; S.fFlip = false; rFlash($('v-box')); });
    on(mainEl, 'change', '#b-lv', (el) => { S.bLv = el.value; S.bPg = 1; rBrowse($('v-box')); });
    on(mainEl, 'change', '#b-tp', (el) => { S.bTp = el.value; S.bPg = 1; rBrowse($('v-box')); });
    on(mainEl, 'change', '#b-srs', (el) => { S.bSrs = el.value; S.bPg = 1; rBrowse($('v-box')); });
    on(mainEl, 'change', '#b-ps', (el) => { S.cfg = DB.saveConfig({ pageSize: +el.value || 40 }); S.bPg = 1; rBrowse($('v-box')); });
    on(mainEl, 'change', '#s-sel', (el) => { stopTTS(); stopTimer(); stopRec(true); S.sIdx = +el.value || 0; S.revKw = new Set(); rSpk(); });
    on(mainEl, 'change', '[data-sev]', async (el) => { const cur = (S.sTab === 'custom' ? S.cSpk : DATA.SPEAKING_DATA[S.sTab])[S.sIdx]; if (!cur) return; const k = 'spk_eval_' + cur.id, o = S.pMap[k] || {}; o[ga(el, 'data-sev')] = el.checked; S.pMap[k] = o; await DB.setProgressItem(k, o); });
    on(mainEl, 'change', '#g-sel', (el) => { S.gLid = el.value; S.gEx = null; rGrm(); });

    on(sDlg, 'click', '[data-th]', (el) => { const th = ga(el, 'data-th'); S.cfg = DB.saveConfig({ theme: th }); applyTheme(th); openSet(); });
    on(sDlg, 'click', '#btn-ssv', () => { S.cfg = DB.saveConfig({ accent: $('s-acc').value, targetWords: Math.max(160, +$('s-tgt').value || 8000), dailyNew: Math.max(5, +$('s-new').value || 20), dailyReview: Math.max(5, +$('s-rev').value || 30) }); toast('已保存'); render(); sDlg.close('ok'); });
    on(sDlg, 'click', '#btn-swc', async () => { if (!S.swReg) return toast('需 HTTPS 启用 SW'); try { await S.swReg.update(); toast('已检查更新'); } catch (e) { toast('当前离线'); } });
    on(sDlg, 'click', '#btn-swu', () => { if (S.waitSW) S.waitSW.postMessage({ type: 'SKIP_WAITING' }); });
    on(sDlg, 'click', '#btn-ep', async () => { dlFile(`ielts-progress-${DB.getLocalDateKey()}.json`, JSON.stringify(await DB.exportBackup('progress')), 'application/json'); toast('已导出仅进度备份'); });
    on(sDlg, 'click', '#btn-ef', async () => { dlFile(`ielts-full-${DB.getLocalDateKey()}.json`, JSON.stringify(await DB.exportBackup('full')), 'application/json'); toast('已导出全量备份'); });
    on(sDlg, 'change', '#imp-bk', async (el) => {
      const f = el.files && el.files[0]; if (!f) return;
      try { const p = JSON.parse(await f.text()); if (!(await askConfirm(`确认恢复${p.mode === 'full' ? '全量' : '仅进度'}备份？`, '恢复'))) return; const r = await DB.importBackup(p); S.fQ = []; toast(`恢复成功：增${r.wordsAdded} 合${r.wordsMerged}`); render(); sDlg.close('ok'); }
      catch (e) { toast('恢复失败：' + (e.message || 'JSON 无效')); }
    });
  }

  function qVer(w) { if (!w || typeof MessageChannel === 'undefined') return; try { const c = new MessageChannel(); c.port1.onmessage = (e) => { if (e.data && e.data.version) S.swVer = e.data.version; }; w.postMessage({ type: 'GET_VERSION' }, [c.port2]); } catch (e) {} }
  async function regSW() {
    if (!('serviceWorker' in global.navigator)) return;
    try {
      const reg = await global.navigator.serviceWorker.register('./sw.js', { scope: './' }); S.swReg = reg; if (reg.active) qVer(reg.active); if (reg.waiting) S.waitSW = reg.waiting;
      reg.addEventListener('updatefound', () => { const n = reg.installing; if (n) n.addEventListener('statechange', () => { if (n.state === 'installed' && global.navigator.serviceWorker.controller) { S.waitSW = n; toast('发现新版，可在设置中更新（不清空词库）', 4000); } }); });
      global.navigator.serviceWorker.addEventListener('controllerchange', () => { if (S.waitSW) { S.waitSW = null; global.location.reload(); } });
    } catch (e) { S.swVer = '未启用(需HTTPS)'; }
  }
  async function boot() {
    applyTheme(S.cfg.theme); [wDlg, sDlg, cDlg].forEach(wireDialog); updNet();
    global.addEventListener('online', updNet); global.addEventListener('offline', updNet); bind();
    if (global.speechSynthesis && global.speechSynthesis.getVoices) try { global.speechSynthesis.getVoices(); } catch (e) {}
    try { await DB.openDB(); await DB.seedWords(DATA.SEED_WORDS); await DB.rebuildWordIndex(); S.pi = await DB.requestPersistence(); } catch (e) { toast('存储异常，已切内存模式'); }
    regSW(); render();
  }
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', boot) : boot();
})(typeof window !== 'undefined' ? window : globalThis);
