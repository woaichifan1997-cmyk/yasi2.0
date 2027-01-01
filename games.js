/* ==========================================================================
 * games.js — 雅思四维复习小游戏中心 核心引擎与四大玩法
 * 约束：严格 ES2020，零依赖，无 HTML5 Drag API（统一 Pointer Events），
 *       动效仅用 transform/opacity，全量存储捕获异常
 * ========================================================================== */
(function (root) {
  'use strict';

  var Data = root.IELTSGamesData;
  if (!Data) {
    throw new Error('games-data.js must be loaded before games.js');
  }

  var LOCAL_STORAGE_KEY = 'ielts_four_dim_games_v1';
  var DAY_MS = 86400000;

  var DEFAULT_SETTINGS = {
    muted: false,
    sfxEnabled: true,
    ttsEnabled: true,
    rate: 1.0,
    ipaFallback: false,
    syntaxRoles: true,
    autoWriteSrs: false,
    rushSeconds: 75,
    theme: 'auto'
  };

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function cloneShallow(obj) {
    var out = {};
    var k;
    if (!obj || typeof obj !== 'object') return out;
    for (k in obj) {
      if (hasOwn(obj, k)) {
        out[k] = obj[k];
      }
    }
    return out;
  }

  function shuffle(arr) {
    var copy = arr.slice();
    for (var i = copy.length - 1; i > 0; i -= 1) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function isSameLocalDay(tsA, tsB) {
    if (!tsA || !tsB) return false;
    var a = new Date(tsA);
    var b = new Date(tsB);
    return (
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate()
    );
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function makeEl(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  function clearEl(el) {
    while (el && el.firstChild) {
      el.removeChild(el.firstChild);
    }
  }

  function announce(msg) {
    var node = document.getElementById('sr-announcer');
    if (!node) return;
    node.textContent = '';
    setTimeout(function () {
      node.textContent = msg;
    }, 20);
  }

  /* ------------------------------------------------------------------------
   * SM-2 兼容间隔重复计算（返回全新 patch 对象）
   * ------------------------------------------------------------------------ */
  function computeSm2(prev, quality, nowMs) {
    var now = typeof nowMs === 'number' ? nowMs : Date.now();
    var q = clamp(Math.round(quality), 0, 5);
    var ef = prev && typeof prev.easeFactor === 'number' ? prev.easeFactor : 2.5;
    var reps = prev && typeof prev.repetitions === 'number' ? prev.repetitions : 0;
    var interval = prev && typeof prev.interval === 'number' ? prev.interval : 0;
    var wrongCount = prev && typeof prev.wrongCount === 'number' ? prev.wrongCount : 0;
    var hitCount = prev && typeof prev.hitCount === 'number' ? prev.hitCount : 0;

    if (q < 3) {
      reps = 0;
      interval = 0.08;
      wrongCount += 1;
    } else {
      hitCount += 1;
      if (reps === 0) {
        interval = 1;
      } else if (reps === 1) {
        interval = 3;
      } else {
        interval = Math.max(1, Math.round(interval * ef));
      }
      reps += 1;
    }

    ef = ef + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
    if (ef < 1.3) ef = 1.3;
    ef = Math.round(ef * 100) / 100;

    var nextReview = now + Math.round(interval * DAY_MS);
    return {
      easeFactor: ef,
      repetitions: reps,
      interval: interval,
      nextReview: nextReview,
      wrongCount: wrongCount,
      hitCount: hitCount,
      lastStudiedAt: now,
      learnedToday: true,
      mastered: reps >= 2 && q >= 3
    };
  }

  /* ------------------------------------------------------------------------
   * 模块 1：AudioEngine（Web Audio API 合成反馈 + speechSynthesis 朗读）
   * ------------------------------------------------------------------------ */
  var AudioEngine = (function () {
    var ctx = null;
    var unlocked = false;
    var cachedVoice = null;
    var stateRef = {
      muted: false,
      sfxEnabled: true,
      ttsEnabled: true,
      rate: 1.0
    };

    function configure(settings) {
      if (!settings) return;
      stateRef.muted = Boolean(settings.muted);
      stateRef.sfxEnabled = settings.sfxEnabled !== false;
      stateRef.ttsEnabled = settings.ttsEnabled !== false;
      stateRef.rate = Number(settings.rate) === 0.7 ? 0.7 : 1.0;
    }

    function ensureContext() {
      var AudioCtx = root.AudioContext || root.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!ctx) {
        try {
          ctx = new AudioCtx();
        } catch (err) {
          ctx = null;
        }
      }
      return ctx;
    }

    function unlock() {
      var ac = ensureContext();
      if (!ac) return;
      if (ac.state === 'suspended') {
        try {
          var p = ac.resume();
          if (p && typeof p.catch === 'function') p.catch(function () {});
        } catch (err) {}
      }
      if (!unlocked) {
        try {
          var buf = ac.createBuffer(1, 1, 22050);
          var src = ac.createBufferSource();
          src.buffer = buf;
          src.connect(ac.destination);
          if (typeof src.start === 'function') src.start(0);
          unlocked = true;
        } catch (err) {}
      }
    }

    function playTone(freq, durationSec, type, volume, startOffset) {
      if (stateRef.muted || !stateRef.sfxEnabled) return;
      var ac = ensureContext();
      if (!ac || ac.state === 'suspended') return;
      try {
        var now = ac.currentTime + (startOffset || 0);
        var osc = ac.createOscillator();
        var gain = ac.createGain();
        osc.type = type || 'sine';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(volume || 0.14, now + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
        osc.connect(gain);
        gain.connect(ac.destination);
        osc.start(now);
        osc.stop(now + durationSec + 0.02);
      } catch (err) {}
    }

    function playSfx(name, combo) {
      if (stateRef.muted || !stateRef.sfxEnabled) return;
      unlock();
      if (name === 'tap') {
        playTone(520, 0.055, 'triangle', 0.07, 0);
      } else if (name === 'flip') {
        playTone(440, 0.06, 'sine', 0.08, 0);
        playTone(620, 0.07, 'sine', 0.06, 0.045);
      } else if (name === 'correct') {
        var pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
        var idx = Math.min(pentatonic.length - 1, Math.max(0, (combo || 1) - 1));
        var base = pentatonic[idx];
        playTone(base, 0.16, 'triangle', 0.13, 0);
        playTone(base * 1.25, 0.22, 'sine', 0.11, 0.07);
      } else if (name === 'bonus') {
        playTone(659.25, 0.14, 'triangle', 0.13, 0);
        playTone(880.0, 0.16, 'triangle', 0.12, 0.07);
        playTone(1174.66, 0.28, 'sine', 0.14, 0.15);
      } else if (name === 'error') {
        playTone(210, 0.13, 'sawtooth', 0.065, 0);
        playTone(170, 0.18, 'sawtooth', 0.065, 0.1);
      } else if (name === 'train') {
        playTone(392, 0.16, 'triangle', 0.12, 0);
        playTone(523.25, 0.24, 'triangle', 0.12, 0.09);
        playTone(659.25, 0.3, 'sine', 0.1, 0.2);
        playTone(783.99, 0.18, 'sine', 0.08, 0.42);
      } else if (name === 'clear') {
        playTone(523.25, 0.16, 'triangle', 0.12, 0);
        playTone(659.25, 0.16, 'triangle', 0.12, 0.08);
        playTone(783.99, 0.16, 'triangle', 0.12, 0.16);
        playTone(1046.5, 0.36, 'sine', 0.15, 0.24);
      }
    }

    function selectVoice() {
      if (cachedVoice) return cachedVoice;
      if (!root.speechSynthesis || typeof root.speechSynthesis.getVoices !== 'function') {
        return null;
      }
      var voices = [];
      try {
        voices = root.speechSynthesis.getVoices() || [];
      } catch (err) {
        return null;
      }
      var gb = null;
      var us = null;
      var en = null;
      for (var i = 0; i < voices.length; i += 1) {
        var lang = String(voices[i].lang || '').toLowerCase();
        if (!gb && lang === 'en-gb') gb = voices[i];
        if (!gb && lang.indexOf('en-gb') === 0) gb = voices[i];
        if (!us && lang.indexOf('en-us') === 0) us = voices[i];
        if (!en && lang.indexOf('en') === 0) en = voices[i];
      }
      cachedVoice = gb || us || en || null;
      return cachedVoice;
    }

    if (root.speechSynthesis && typeof root.speechSynthesis.addEventListener === 'function') {
      try {
        root.speechSynthesis.addEventListener('voiceschanged', function () {
          cachedVoice = null;
          selectVoice();
        });
      } catch (err) {}
    }

    function speak(text, opts) {
      if (!text) return false;
      if (stateRef.muted || !stateRef.ttsEnabled) return false;
      if (!root.speechSynthesis || typeof root.SpeechSynthesisUtterance !== 'function') {
        return false;
      }
      unlock();
      try {
        var synth = root.speechSynthesis;
        if (synth.speaking || synth.pending) {
          synth.cancel();
        }
        var utt = new root.SpeechSynthesisUtterance(String(text));
        var v = selectVoice();
        if (v) utt.voice = v;
        utt.lang = v && v.lang ? v.lang : 'en-GB';
        var options = opts || {};
        utt.rate = typeof options.rate === 'number' ? options.rate : stateRef.rate;
        utt.pitch = 1.0;
        if (typeof options.onEnd === 'function') {
          var called = false;
          var done = function () {
            if (called) return;
            called = true;
            options.onEnd();
          };
          utt.onend = done;
          utt.onerror = done;
          setTimeout(done, Math.max(1400, String(text).length * 140));
        }
        synth.speak(utt);
        return true;
      } catch (err) {
        if (opts && typeof opts.onEnd === 'function') opts.onEnd();
        return false;
      }
    }

    function stopSpeech() {
      try {
        if (root.speechSynthesis && (root.speechSynthesis.speaking || root.speechSynthesis.pending)) {
          root.speechSynthesis.cancel();
        }
      } catch (err) {}
    }

    return {
      configure: configure,
      unlock: unlock,
      playSfx: playSfx,
      speak: speak,
      stopSpeech: stopSpeech
    };
  })();

  /* ------------------------------------------------------------------------
   * 模块 2：StorageHub（同源主 App IDB > 本地 IDB > localStorage > 内存）
   * ------------------------------------------------------------------------ */
  var StorageHub = (function () {
    var mode = 'memory';
    var localDb = null;
    var hostDbInfo = null;
    var memorySnapshot = {
      progress: {},
      scores: {
        bestByMode: {},
        bestStreak: 0,
        litRoots: {},
        totalSessions: 0
      },
      settings: cloneShallow(DEFAULT_SETTINGS),
      customBank: {
        words: [],
        roots: [],
        phonics: [],
        syntax: []
      }
    };
    var hostWords = [];
    var hostRecordMap = {};

    function reqToPromise(req) {
      return new Promise(function (resolve, reject) {
        req.onsuccess = function () {
          resolve(req.result);
        };
        req.onerror = function () {
          reject(req.error || new Error('IndexedDB request failed'));
        };
      });
    }

    function openLocalDb() {
      return new Promise(function (resolve, reject) {
        if (!root.indexedDB) {
          reject(new Error('IndexedDB unavailable'));
          return;
        }
        var req;
        try {
          req = root.indexedDB.open(Data.LOCAL_DB_NAME, Data.LOCAL_DB_VERSION);
        } catch (err) {
          reject(err);
          return;
        }
        req.onupgradeneeded = function (ev) {
          var db = ev.target.result;
          if (!db.objectStoreNames.contains('progress')) {
            db.createObjectStore('progress', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('custom_bank')) {
            db.createObjectStore('custom_bank', { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains('scores')) {
            db.createObjectStore('scores', { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains('settings')) {
            db.createObjectStore('settings', { keyPath: 'key' });
          }
        };
        req.onsuccess = function () {
          resolve(req.result);
        };
        req.onerror = function () {
          reject(req.error || new Error('Failed to open local DB'));
        };
        req.onblocked = function () {
          reject(new Error('Local DB blocked'));
        };
      });
    }

    function probeHostDbByName(dbName, explicitStores) {
      return new Promise(function (resolve) {
        if (!root.indexedDB || !dbName || dbName === Data.LOCAL_DB_NAME) {
          resolve(null);
          return;
        }
        var settled = false;
        var finish = function (val) {
          if (settled) return;
          settled = true;
          resolve(val);
        };
        var timer = setTimeout(function () {
          finish(null);
        }, 900);
        var req;
        var abortedByUpgrade = false;
        try {
          // 无版本号打开：若数据库不存在会触发 onupgradeneeded，立即 abort 以防创建空库
          req = root.indexedDB.open(dbName);
        } catch (err) {
          clearTimeout(timer);
          finish(null);
          return;
        }
        req.onupgradeneeded = function () {
          abortedByUpgrade = true;
          try {
            if (req.transaction) req.transaction.abort();
          } catch (err) {}
          clearTimeout(timer);
          finish(null);
        };
        req.onsuccess = function () {
          clearTimeout(timer);
          var db = req.result;
          if (abortedByUpgrade) {
            try { db.close(); } catch (err) {}
            finish(null);
            return;
          }
          var names = [];
          for (var i = 0; i < db.objectStoreNames.length; i += 1) {
            names.push(db.objectStoreNames[i]);
          }
          var findStore = function (preferred, list) {
            if (preferred && names.indexOf(preferred) !== -1) return preferred;
            for (var k = 0; k < list.length; k += 1) {
              if (names.indexOf(list[k]) !== -1) return list[k];
            }
            return null;
          };
          var stores = explicitStores || {};
          var wordStore = findStore(stores.words, Data.HOST_STORE_CANDIDATES.words);
          var srsStore = findStore(stores.srs, Data.HOST_STORE_CANDIDATES.srs);
          var mistakeStore = findStore(stores.mistakes, Data.HOST_STORE_CANDIDATES.mistakes);
          if (!wordStore && !srsStore && !mistakeStore) {
            try { db.close(); } catch (err) {}
            finish(null);
            return;
          }
          finish({
            db: db,
            name: dbName,
            wordStore: wordStore,
            srsStore: srsStore,
            mistakeStore: mistakeStore
          });
        };
        req.onerror = function () {
          clearTimeout(timer);
          finish(null);
        };
      });
    }

    function readAllFromStore(db, storeName) {
      if (!db || !storeName) return Promise.resolve([]);
      try {
        var tx = db.transaction(storeName, 'readonly');
        var store = tx.objectStore(storeName);
        if (typeof store.getAll === 'function') {
          return reqToPromise(store.getAll()).catch(function () {
            return [];
          });
        }
        return new Promise(function (resolve) {
          var out = [];
          var cursorReq = store.openCursor();
          cursorReq.onsuccess = function () {
            var cursor = cursorReq.result;
            if (cursor) {
              out.push(cursor.value);
              cursor.continue();
            } else {
              resolve(out);
            }
          };
          cursorReq.onerror = function () {
            resolve(out);
          };
        });
      } catch (err) {
        return Promise.resolve([]);
      }
    }

    function detectAndLoadHostDb() {
      var explicitCfg = root.__IELTS_APP_DB_CONFIG__;
      var queue = [];
      if (explicitCfg && explicitCfg.dbName) {
        queue.push({ name: explicitCfg.dbName, stores: explicitCfg.stores || {} });
      }
      var addCandidate = function (name) {
        if (!name || name === Data.LOCAL_DB_NAME) return;
        for (var i = 0; i < queue.length; i += 1) {
          if (queue[i].name === name) return;
        }
        queue.push({ name: name, stores: {} });
      };

      var listPromise;
      if (root.indexedDB && typeof root.indexedDB.databases === 'function') {
        try {
          listPromise = root.indexedDB.databases().catch(function () {
            return [];
          });
        } catch (err) {
          listPromise = Promise.resolve([]);
        }
      } else {
        listPromise = Promise.resolve([]);
      }

      return listPromise.then(function (dbs) {
        for (var i = 0; i < dbs.length; i += 1) {
          if (dbs[i] && dbs[i].name) addCandidate(dbs[i].name);
        }
        for (var j = 0; j < Data.HOST_DB_CANDIDATES.length; j += 1) {
          addCandidate(Data.HOST_DB_CANDIDATES[j]);
        }

        var idx = 0;
        function tryNext() {
          if (idx >= queue.length) return Promise.resolve(null);
          var cand = queue[idx];
          idx += 1;
          return probeHostDbByName(cand.name, cand.stores).then(function (found) {
            if (found) return found;
            return tryNext();
          });
        }

        return tryNext().then(function (found) {
          if (!found) return;
          hostDbInfo = found;
          return Promise.all([
            readAllFromStore(found.db, found.wordStore),
            readAllFromStore(found.db, found.srsStore),
            readAllFromStore(found.db, found.mistakeStore)
          ]).then(function (res) {
            var rawWords = res[0] || [];
            var rawSrs = res[1] || [];
            var rawMistakes = res[2] || [];
            var normalized = [];
            var i;

            for (i = 0; i < rawWords.length; i += 1) {
              var nw = Data.normalizeHostWordRecord(rawWords[i], i);
              if (nw) {
                normalized.push(nw);
                var wordKey = nw.word.toLowerCase();
                hostRecordMap[wordKey] = {
                  storeName: found.wordStore,
                  raw: rawWords[i]
                };
                if (nw._hostMeta && (nw._hostMeta.repetitions > 0 || nw._hostMeta.wrongCount > 0 || nw._hostMeta.learnedToday)) {
                  mergeIntoProgress(nw.id, nw._hostMeta);
                }
              }
            }

            for (i = 0; i < rawSrs.length; i += 1) {
              var sr = rawSrs[i];
              if (!sr || typeof sr !== 'object') continue;
              var sKey = String(sr.wordId || sr.word || sr.term || sr.id || '').toLowerCase().trim();
              if (sKey) {
                hostRecordMap[sKey] = { storeName: found.srsStore, raw: sr, isSrsStore: true };
                var normSr = Data.normalizeHostWordRecord({
                  id: sr.wordId || sr.id || sKey,
                  word: sr.wordId || sr.word || sr.term || sKey,
                  zh: sr.zh || sr.meaning || '(宿主SRS)',
                  nextReview: sr.dueAt || sr.nextReview || sr.next_review,
                  easeFactor: sr.ease || sr.easeFactor || sr.ef,
                  interval: sr.intervalDays || sr.interval,
                  repetitions: sr.reps || sr.repetitions,
                  wrongCount: sr.lapses || sr.wrongCount || sr.mistakes || sr.errors,
                  learnedToday: sr.learnedToday,
                  lastStudiedAt: sr.lastReviewedAt || sr.lastStudiedAt || sr.lastReview || sr.updatedAt
                }, i);
                if (normSr && normSr._hostMeta) {
                  mergeIntoProgress('word:' + sKey, normSr._hostMeta);
                }
              }
            }

            for (i = 0; i < rawMistakes.length; i += 1) {
              var mr = rawMistakes[i];
              if (!mr || typeof mr !== 'object' || mr.resolved) continue;
              var mKey = String(mr.refId || mr.word || mr.term || mr.id || '').toLowerCase().trim();
              if (mKey) {
                var prev = memorySnapshot.progress['word:' + mKey] || {};
                memorySnapshot.progress['word:' + mKey] = {
                  id: 'word:' + mKey,
                  wrongCount: Math.max(prev.wrongCount || 0, Number(mr.wrongCount || mr.count || 1) || 1),
                  nextReview: prev.nextReview || Number(mr.nextReviewAt) || Date.now(),
                  easeFactor: prev.easeFactor || 2.3,
                  interval: prev.interval || 0,
                  repetitions: prev.repetitions || 0,
                  lastStudiedAt: prev.lastStudiedAt || Number(mr.updatedAt) || Date.now(),
                  learnedToday: Boolean(prev.learnedToday)
                };
              }
            }

            hostWords = normalized;
          });
        });
      });
    }

    function mergeIntoProgress(id, meta) {
      if (!id || !meta) return;
      var cur = memorySnapshot.progress[id] || { id: id };
      memorySnapshot.progress[id] = {
        id: id,
        easeFactor: meta.easeFactor || cur.easeFactor || 2.5,
        repetitions: Math.max(cur.repetitions || 0, meta.repetitions || 0),
        interval: Math.max(cur.interval || 0, meta.interval || 0),
        nextReview: Math.max(cur.nextReview || 0, meta.nextReview || 0),
        wrongCount: Math.max(cur.wrongCount || 0, meta.wrongCount || 0),
        hitCount: cur.hitCount || 0,
        lastStudiedAt: Math.max(cur.lastStudiedAt || 0, meta.lastStudiedAt || 0),
        learnedToday: Boolean(cur.learnedToday || meta.learnedToday),
        mastered: Boolean(cur.mastered || (meta.repetitions >= 2))
      };
    }

    function loadLocalStorageFallback() {
      try {
        var raw = root.localStorage.getItem(LOCAL_STORAGE_KEY);
        if (!raw) return false;
        var parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return false;
        if (parsed.progress && typeof parsed.progress === 'object') {
          memorySnapshot.progress = parsed.progress;
        }
        if (parsed.scores && typeof parsed.scores === 'object') {
          memorySnapshot.scores = parsed.scores;
          if (!memorySnapshot.scores.bestByMode) memorySnapshot.scores.bestByMode = {};
          if (!memorySnapshot.scores.litRoots) memorySnapshot.scores.litRoots = {};
        }
        if (parsed.settings && typeof parsed.settings === 'object') {
          var s = cloneShallow(DEFAULT_SETTINGS);
          for (var k in parsed.settings) {
            if (hasOwn(parsed.settings, k)) s[k] = parsed.settings[k];
          }
          memorySnapshot.settings = s;
        }
        if (parsed.customBank && typeof parsed.customBank === 'object') {
          memorySnapshot.customBank = {
            words: Array.isArray(parsed.customBank.words) ? parsed.customBank.words : [],
            roots: Array.isArray(parsed.customBank.roots) ? parsed.customBank.roots : [],
            phonics: Array.isArray(parsed.customBank.phonics) ? parsed.customBank.phonics : [],
            syntax: Array.isArray(parsed.customBank.syntax) ? parsed.customBank.syntax : []
          };
        }
        return true;
      } catch (err) {
        return false;
      }
    }

    function saveToLocalStorage() {
      try {
        root.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(memorySnapshot));
        return true;
      } catch (err) {
        return false;
      }
    }

    function loadFromLocalIdb(db) {
      return Promise.all([
        readAllFromStore(db, 'progress'),
        readAllFromStore(db, 'scores'),
        readAllFromStore(db, 'settings'),
        readAllFromStore(db, 'custom_bank')
      ]).then(function (res) {
        var progArr = res[0] || [];
        var scoresArr = res[1] || [];
        var settingsArr = res[2] || [];
        var customArr = res[3] || [];
        var i;

        for (i = 0; i < progArr.length; i += 1) {
          if (progArr[i] && progArr[i].id) {
            memorySnapshot.progress[progArr[i].id] = progArr[i];
          }
        }
        for (i = 0; i < scoresArr.length; i += 1) {
          if (scoresArr[i] && scoresArr[i].key === 'main' && scoresArr[i].value) {
            memorySnapshot.scores = scoresArr[i].value;
            if (!memorySnapshot.scores.bestByMode) memorySnapshot.scores.bestByMode = {};
            if (!memorySnapshot.scores.litRoots) memorySnapshot.scores.litRoots = {};
          }
        }
        for (i = 0; i < settingsArr.length; i += 1) {
          if (settingsArr[i] && settingsArr[i].key === 'main' && settingsArr[i].value) {
            var merged = cloneShallow(DEFAULT_SETTINGS);
            var v = settingsArr[i].value;
            for (var k in v) {
              if (hasOwn(v, k)) merged[k] = v[k];
            }
            memorySnapshot.settings = merged;
          }
        }
        for (i = 0; i < customArr.length; i += 1) {
          if (customArr[i] && customArr[i].key === 'main' && customArr[i].value) {
            memorySnapshot.customBank = customArr[i].value;
          }
        }
      });
    }

    function putLocalIdb(storeName, value) {
      if (!localDb) return Promise.resolve(false);
      return new Promise(function (resolve) {
        try {
          var tx = localDb.transaction(storeName, 'readwrite');
          var req = tx.objectStore(storeName).put(value);
          req.onsuccess = function () {
            resolve(true);
          };
          req.onerror = function () {
            resolve(false);
          };
        } catch (err) {
          resolve(false);
        }
      });
    }

    function init() {
      loadLocalStorageFallback();
      return openLocalDb()
        .then(function (db) {
          localDb = db;
          mode = 'local_idb';
          return loadFromLocalIdb(db);
        })
        .catch(function () {
          localDb = null;
          try {
            var probeKey = '__ielts_probe__';
            root.localStorage.setItem(probeKey, '1');
            root.localStorage.removeItem(probeKey);
            mode = 'localStorage';
          } catch (err) {
            mode = 'memory';
          }
        })
        .then(function () {
          return detectAndLoadHostDb().catch(function () {});
        })
        .then(function () {
          if (hostDbInfo) {
            mode = 'host_idb';
          }
          return getStatus();
        });
    }

    function getStatus() {
      var bank = getMergedBank();
      var label = '';
      if (mode === 'host_idb') {
        label = '已连接主 App IndexedDB（' + hostDbInfo.name + '）';
      } else if (mode === 'local_idb') {
        label = '离线本地 IndexedDB 就绪';
      } else if (mode === 'localStorage') {
        label = '已降级为 localStorage 离线存储';
      } else {
        label = '隐私/受限模式：当前为内存临时态';
      }
      return {
        mode: mode,
        hostName: hostDbInfo ? hostDbInfo.name : null,
        hostWordCount: hostWords.length,
        label: label,
        counts: {
          words: bank.words.length,
          roots: bank.roots.length,
          phonics: bank.phonics.length,
          syntax: bank.syntax.length
        }
      };
    }

    function dedupeByKey(lists, keyFn) {
      var seen = {};
      var out = [];
      for (var li = 0; li < lists.length; li += 1) {
        var list = lists[li];
        if (!Array.isArray(list)) continue;
        for (var i = 0; i < list.length; i += 1) {
          var item = list[i];
          if (!item) continue;
          var key = keyFn(item);
          if (!key) continue;
          if (!hasOwn(seen, key)) {
            seen[key] = true;
            out.push(item);
          }
        }
      }
      return out;
    }

    function getMergedBank() {
      var cb = memorySnapshot.customBank || { words: [], roots: [], phonics: [], syntax: [] };
      var words = dedupeByKey(
        [cb.words, hostWords, Data.SEED_WORDS],
        function (w) {
          return String(w.word || '').toLowerCase().trim();
        }
      );
      var roots = dedupeByKey(
        [cb.roots, Data.SEED_ROOTS],
        function (r) {
          return String(r.targetWord || r.id || '').toLowerCase().trim();
        }
      );
      var phonics = dedupeByKey(
        [cb.phonics, Data.SEED_PHONICS],
        function (p) {
          return String(p.id || (p.phoneme + ':' + (p.wordA ? p.wordA.word : ''))).toLowerCase();
        }
      );
      var syntax = dedupeByKey(
        [cb.syntax, Data.SEED_SYNTAX],
        function (s) {
          return String(s.fullSentence || s.id || '').toLowerCase().trim();
        }
      );
      return { words: words, roots: roots, phonics: phonics, syntax: syntax };
    }

    function getProgress(itemId) {
      return memorySnapshot.progress[itemId] || null;
    }

    function getAllProgress() {
      return memorySnapshot.progress;
    }

    function saveProgressItem(itemId, rec) {
      var copy = cloneShallow(rec);
      copy.id = itemId;
      memorySnapshot.progress[itemId] = copy;
      saveToLocalStorage();
      return putLocalIdb('progress', copy);
    }

    function getSettings() {
      return cloneShallow(memorySnapshot.settings);
    }

    function saveSettings(patch) {
      var cur = cloneShallow(memorySnapshot.settings);
      for (var k in patch) {
        if (hasOwn(patch, k)) cur[k] = patch[k];
      }
      memorySnapshot.settings = cur;
      saveToLocalStorage();
      return putLocalIdb('settings', { key: 'main', value: cur });
    }

    function getScores() {
      return cloneShallow(memorySnapshot.scores);
    }

    function recordScore(scoreKey, scoreVal, maxCombo) {
      var sc = memorySnapshot.scores;
      if (!sc.bestByMode) sc.bestByMode = {};
      var prevBest = sc.bestByMode[scoreKey] || 0;
      var isNewRecord = scoreVal > prevBest;
      if (isNewRecord) sc.bestByMode[scoreKey] = scoreVal;
      if (maxCombo > (sc.bestStreak || 0)) sc.bestStreak = maxCombo;
      sc.totalSessions = (sc.totalSessions || 0) + 1;
      saveToLocalStorage();
      putLocalIdb('scores', { key: 'main', value: sc });
      return { isNewRecord: isNewRecord, best: sc.bestByMode[scoreKey] };
    }

    function lightRootCodex(rootId) {
      if (!memorySnapshot.scores.litRoots) memorySnapshot.scores.litRoots = {};
      memorySnapshot.scores.litRoots[rootId] = true;
      saveToLocalStorage();
      putLocalIdb('scores', { key: 'main', value: memorySnapshot.scores });
    }

    function isRootLit(rootId) {
      return Boolean(memorySnapshot.scores.litRoots && memorySnapshot.scores.litRoots[rootId]);
    }

    function saveCustomBank(data) {
      var cur = memorySnapshot.customBank || { words: [], roots: [], phonics: [], syntax: [] };
      memorySnapshot.customBank = {
        words: (data.words || []).concat(cur.words || []),
        roots: (data.roots || []).concat(cur.roots || []),
        phonics: (data.phonics || []).concat(cur.phonics || []),
        syntax: (data.syntax || []).concat(cur.syntax || [])
      };
      saveToLocalStorage();
      return putLocalIdb('custom_bank', { key: 'main', value: memorySnapshot.customBank });
    }

    function clearCustomBank() {
      memorySnapshot.customBank = { words: [], roots: [], phonics: [], syntax: [] };
      saveToLocalStorage();
      return putLocalIdb('custom_bank', { key: 'main', value: memorySnapshot.customBank });
    }

    function applySrsWriteback(outcomes) {
      var list = Array.isArray(outcomes) ? outcomes : [];
      var now = Date.now();
      var localWritten = 0;
      var hostWritten = 0;
      var tasks = [];

      for (var i = 0; i < list.length; i += 1) {
        var o = list[i];
        if (!o || !o.progressId) continue;
        var prev = memorySnapshot.progress[o.progressId] || null;
        var q = o.wrongCount > 0 ? (o.mastered ? 3 : 1) : (o.hintUsed ? 3 : 5);
        var updated = computeSm2(prev, q, now);
        updated.id = o.progressId;
        updated.label = o.label || '';
        updated.ipa = o.ipa || '';
        updated.mnemonic = o.mnemonic || '';
        updated.dim = o.dim || '';
        localWritten += 1;
        tasks.push(saveProgressItem(o.progressId, updated));

        if (hostDbInfo && o.wordKey) {
          if (hostDbInfo.name === 'ielts_offline_pwa_db' && hostDbInfo.srsStore) {
            (function (outcome, patch) {
              tasks.push(
                new Promise(function (resolve) {
                  try {
                    var tx = hostDbInfo.db.transaction(hostDbInfo.srsStore, 'readwrite');
                    var st = tx.objectStore(hostDbInfo.srsStore);
                    var existing = hasOwn(hostRecordMap, outcome.wordKey) && hostRecordMap[outcome.wordKey].isSrsStore
                      ? hostRecordMap[outcome.wordKey].raw
                      : {
                          wordId: outcome.wordKey,
                          reps: 0,
                          intervalDays: 0,
                          ease: 2.5,
                          lapses: 0,
                          dueAt: now,
                          status: 'learning',
                          lastReviewedAt: now
                        };
                    var merged = Data.mergeSrsIntoHostRecord(existing, patch);
                    merged.wordId = outcome.wordKey;
                    merged.status = merged.intervalDays >= 21 ? 'mastered' : (merged.reps > 0 ? 'review' : 'learning');
                    var req = st.put(merged);
                    req.onsuccess = function () {
                      hostRecordMap[outcome.wordKey] = { storeName: hostDbInfo.srsStore, raw: merged, isSrsStore: true };
                      hostWritten += 1;
                      resolve(true);
                    };
                    req.onerror = function () { resolve(false); };
                  } catch (err) {
                    resolve(false);
                  }
                })
              );
              if (outcome.wrongCount > 0 && hostDbInfo.mistakeStore) {
                tasks.push(
                  new Promise(function (resolve) {
                    try {
                      var mtx = hostDbInfo.db.transaction(hostDbInfo.mistakeStore, 'readwrite');
                      var mst = mtx.objectStore(hostDbInfo.mistakeStore);
                      var mKey = 'word:' + outcome.wordKey;
                      var gReq = mst.get(mKey);
                      gReq.onsuccess = function () {
                        var ex = gReq.result;
                        var rec = {
                          key: mKey,
                          module: 'word',
                          refId: outcome.wordKey,
                          prompt: outcome.wordKey + (outcome.ipa ? ' ' + outcome.ipa : ''),
                          answer: outcome.label || outcome.wordKey,
                          note: outcome.mnemonic || '',
                          wrongCount: (ex && Number(ex.wrongCount) ? Number(ex.wrongCount) : 0) + outcome.wrongCount,
                          ebbinghausStep: 0,
                          nextReviewAt: now + 12 * 3600000,
                          resolved: false,
                          updatedAt: now
                        };
                        var pReq = mst.put(rec);
                        pReq.onsuccess = function () { resolve(true); };
                        pReq.onerror = function () { resolve(false); };
                      };
                      gReq.onerror = function () { resolve(false); };
                    } catch (err) {
                      resolve(false);
                    }
                  })
                );
              }
            })(o, updated);
          } else if (hasOwn(hostRecordMap, o.wordKey)) {
            (function (entry, patch) {
              tasks.push(
                new Promise(function (resolve) {
                  try {
                    var tx = hostDbInfo.db.transaction(entry.storeName, 'readwrite');
                    var merged = Data.mergeSrsIntoHostRecord(entry.raw, patch);
                    var req = tx.objectStore(entry.storeName).put(merged);
                    req.onsuccess = function () {
                      entry.raw = merged;
                      hostWritten += 1;
                      resolve(true);
                    };
                    req.onerror = function () {
                      resolve(false);
                    };
                  } catch (err) {
                    resolve(false);
                  }
                })
              );
            })(hostRecordMap[o.wordKey], updated);
          }
        }
      }

      return Promise.all(tasks).then(function () {
        return {
          localWritten: localWritten,
          hostWritten: hostWritten,
          mode: mode
        };
      });
    }

    function exportSnapshot() {
      return {
        schemaVersion: Data.SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        progress: memorySnapshot.progress,
        scores: memorySnapshot.scores,
        settings: memorySnapshot.settings,
        customBank: memorySnapshot.customBank
      };
    }

    function countStats() {
      var prog = memorySnapshot.progress;
      var now = Date.now();
      var today = 0;
      var weak = 0;
      for (var id in prog) {
        if (!hasOwn(prog, id)) continue;
        var p = prog[id];
        if (!p) continue;
        if (p.learnedToday || isSameLocalDay(p.lastStudiedAt, now)) {
          today += 1;
        }
        var isDue = p.nextReview > 0 && p.nextReview <= now;
        var isWrong = (p.wrongCount || 0) > 0 && !p.mastered;
        if (isWrong || isDue) {
          weak += 1;
        }
      }
      var litObj = memorySnapshot.scores.litRoots || {};
      var litCount = 0;
      for (var rid in litObj) {
        if (hasOwn(litObj, rid) && litObj[rid]) litCount += 1;
      }
      var bestSum = 0;
      var bm = memorySnapshot.scores.bestByMode || {};
      for (var bk in bm) {
        if (hasOwn(bm, bk) && bm[bk] > bestSum) bestSum = bm[bk];
      }
      return {
        today: today,
        weak: weak,
        litRoots: litCount,
        bestScore: bestSum,
        bestStreak: memorySnapshot.scores.bestStreak || 0
      };
    }

    return {
      init: init,
      getStatus: getStatus,
      getMergedBank: getMergedBank,
      getProgress: getProgress,
      getAllProgress: getAllProgress,
      saveProgressItem: saveProgressItem,
      getSettings: getSettings,
      saveSettings: saveSettings,
      getScores: getScores,
      recordScore: recordScore,
      lightRootCodex: lightRootCodex,
      isRootLit: isRootLit,
      saveCustomBank: saveCustomBank,
      clearCustomBank: clearCustomBank,
      applySrsWriteback: applySrsWriteback,
      exportSnapshot: exportSnapshot,
      countStats: countStats
    };
  })();

  /* ------------------------------------------------------------------------
   * 模块 3：QuestionScheduler（权重：今日已学 > 到期SRS > 错题池 > 种子库）
   * ------------------------------------------------------------------------ */
  var QuestionScheduler = (function () {
    function computeWeight(progress, nowMs, isSeedOnly) {
      var now = typeof nowMs === 'number' ? nowMs : Date.now();
      if (!progress) return isSeedOnly ? 30 : 35;
      var learnedToday = Boolean(progress.learnedToday || isSameLocalDay(progress.lastStudiedAt, now));
      var isDue = progress.nextReview > 0 && progress.nextReview <= now;
      var hasMistake = (progress.wrongCount || 0) > 0;
      if (learnedToday) return 100;
      if (isDue) return 80;
      if (hasMistake) return 60;
      return 12;
    }

    function selectItems(items, getProgressId, progressMap, mode, count, onlyIds, nowMs) {
      var now = typeof nowMs === 'number' ? nowMs : Date.now();
      var candidates = [];
      var i;

      for (i = 0; i < items.length; i += 1) {
        var it = items[i];
        var pid = getProgressId(it);
        if (onlyIds && onlyIds.length > 0 && onlyIds.indexOf(pid) === -1) {
          continue;
        }
        var p = progressMap ? progressMap[pid] : null;
        var w = computeWeight(p, now, !p);
        candidates.push({
          item: it,
          pid: pid,
          weight: w,
          isWeakOrDue: w === 80 || w === 60 || (p && p.wrongCount > 0),
          rand: Math.random()
        });
      }

      if (mode === 'weakness' && !(onlyIds && onlyIds.length > 0)) {
        var weakPool = candidates.filter(function (c) {
          return c.isWeakOrDue;
        });
        if (weakPool.length >= Math.min(3, candidates.length)) {
          candidates = weakPool;
        }
      }

      candidates.sort(function (a, b) {
        if (b.weight !== a.weight) return b.weight - a.weight;
        return b.rand - a.rand;
      });

      var limit = typeof count === 'number' && count > 0 ? Math.min(count, candidates.length) : candidates.length;
      return candidates.slice(0, limit).map(function (c) {
        return c.item;
      });
    }

    return {
      computeWeight: computeWeight,
      selectItems: selectItems
    };
  })();

  /* ------------------------------------------------------------------------
   * 回马枪追踪器（答错后隔 2 题重出，需连续独立答对 2 次才算吃透）
   * ------------------------------------------------------------------------ */
  function MasterySessionTracker() {
    this.map = {};
    this.requeue = [];
    this.seenCount = 0;
  }

  MasterySessionTracker.prototype.ensure = function (id, meta) {
    if (!this.map[id]) {
      this.map[id] = {
        progressId: id,
        label: (meta && meta.label) || id,
        ipa: (meta && meta.ipa) || '',
        mnemonic: (meta && meta.mnemonic) || '',
        dim: (meta && meta.dim) || '',
        wordKey: (meta && meta.wordKey) || '',
        wrongCount: 0,
        streak: 0,
        firstAttemptDone: false,
        firstAttemptCorrect: false,
        hintUsed: false,
        mastered: false
      };
    } else if (meta) {
      if (meta.label) this.map[id].label = meta.label;
      if (meta.ipa) this.map[id].ipa = meta.ipa;
      if (meta.mnemonic) this.map[id].mnemonic = meta.mnemonic;
      if (meta.dim) this.map[id].dim = meta.dim;
      if (meta.wordKey) this.map[id].wordKey = meta.wordKey;
    }
    return this.map[id];
  };

  MasterySessionTracker.prototype.recordMiss = function (id, meta, itemRef) {
    var rec = this.ensure(id, meta);
    rec.wrongCount += 1;
    rec.streak = 0;
    rec.mastered = false;
    if (!rec.firstAttemptDone) {
      rec.firstAttemptDone = true;
      rec.firstAttemptCorrect = false;
    }
    if (itemRef) {
      var exists = false;
      for (var i = 0; i < this.requeue.length; i += 1) {
        if (this.requeue[i].id === id) {
          exists = true;
          this.requeue[i].dueAt = this.seenCount + 2;
          break;
        }
      }
      if (!exists) {
        this.requeue.push({ id: id, dueAt: this.seenCount + 2, item: itemRef });
      }
    }
    return rec;
  };

  MasterySessionTracker.prototype.recordHit = function (id, meta, usedHint) {
    var rec = this.ensure(id, meta);
    if (usedHint) rec.hintUsed = true;
    if (!rec.firstAttemptDone) {
      rec.firstAttemptDone = true;
      rec.firstAttemptCorrect = !usedHint;
    }
    if (usedHint && rec.wrongCount > 0) {
      rec.streak = Math.max(rec.streak, 1);
      rec.mastered = false;
    } else if (rec.wrongCount > 0) {
      rec.streak += 1;
      if (rec.streak >= 2) {
        rec.mastered = true;
      }
    } else {
      rec.streak += 1;
      rec.mastered = true;
    }
    return rec;
  };

  MasterySessionTracker.prototype.popDueRequeue = function (forceAny) {
    this.seenCount += 1;
    for (var i = 0; i < this.requeue.length; i += 1) {
      if (forceAny || this.requeue[i].dueAt <= this.seenCount) {
        var entry = this.requeue.splice(i, 1)[0];
        return entry;
      }
    }
    return null;
  };

  MasterySessionTracker.prototype.getOutcomes = function () {
    var out = [];
    for (var k in this.map) {
      if (hasOwn(this.map, k)) out.push(this.map[k]);
    }
    return out;
  };

  MasterySessionTracker.prototype.getWeakList = function () {
    return this.getOutcomes().filter(function (o) {
      return o.wrongCount > 0;
    });
  };

  MasterySessionTracker.prototype.getSummary = function () {
    var all = this.getOutcomes();
    var mastered = 0;
    var firstDone = 0;
    var firstOk = 0;
    for (var i = 0; i < all.length; i += 1) {
      if (all[i].mastered) mastered += 1;
      if (all[i].firstAttemptDone) {
        firstDone += 1;
        if (all[i].firstAttemptCorrect) firstOk += 1;
      }
    }
    var acc = firstDone > 0 ? Math.round((firstOk / firstDone) * 100) : 100;
    return {
      total: all.length,
      mastered: mastered,
      accuracy: acc,
      weakCount: this.getWeakList().length
    };
  };

  /* ------------------------------------------------------------------------
   * 模块 4：PointerDragHelper（统一 Pointer Events 拖拽，零 HTML5 Drag API）
   * ------------------------------------------------------------------------ */
  var PointerDragHelper = (function () {
    function makeDraggable(el, opts) {
      if (!el) return function () {};
      el.classList.add('drag-tile');

      var activeId = null;
      var startX = 0;
      var startY = 0;
      var offsetX = 0;
      var offsetY = 0;
      var dragging = false;
      var ghost = null;
      var currentZone = null;

      function clearZoneHighlight() {
        if (currentZone) {
          currentZone.classList.remove('is-drop-over');
          currentZone = null;
        }
      }

      function cleanup() {
        if (ghost && ghost.parentNode) {
          ghost.parentNode.removeChild(ghost);
        }
        ghost = null;
        el.classList.remove('is-dragging-src');
        clearZoneHighlight();
        activeId = null;
        dragging = false;
        root.removeEventListener('pointermove', onMove);
        root.removeEventListener('pointerup', onUp);
        root.removeEventListener('pointercancel', onCancel);
        root.removeEventListener('blur', onCancel);
      }

      function hitTestZone(x, y) {
        if (typeof opts.getDropZones !== 'function') return null;
        var zones = opts.getDropZones() || [];
        for (var i = 0; i < zones.length; i += 1) {
          var z = zones[i];
          if (!z) continue;
          var r = z.getBoundingClientRect();
          if (x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8) {
            return z;
          }
        }
        return null;
      }

      function onDown(ev) {
        if (opts.isDisabled && opts.isDisabled()) return;
        if (ev.button !== undefined && ev.button !== 0) return;
        if (activeId !== null) return;
        activeId = ev.pointerId;
        startX = ev.clientX;
        startY = ev.clientY;
        var rect = el.getBoundingClientRect();
        offsetX = ev.clientX - rect.left;
        offsetY = ev.clientY - rect.top;
        dragging = false;
        root.addEventListener('pointermove', onMove);
        root.addEventListener('pointerup', onUp);
        root.addEventListener('pointercancel', onCancel);
        root.addEventListener('blur', onCancel);
      }

      function onMove(ev) {
        if (ev.pointerId !== activeId) return;
        var dx = ev.clientX - startX;
        var dy = ev.clientY - startY;
        if (!dragging && dx * dx + dy * dy > 36) {
          dragging = true;
          var rect = el.getBoundingClientRect();
          ghost = el.cloneNode(true);
          ghost.classList.add('drag-ghost');
          ghost.style.width = Math.max(48, Math.round(rect.width)) + 'px';
          document.body.appendChild(ghost);
          el.classList.add('is-dragging-src');
        }
        if (dragging && ghost) {
          var tx = Math.round(ev.clientX - offsetX);
          var ty = Math.round(ev.clientY - offsetY);
          ghost.style.transform = 'translate3d(' + tx + 'px, ' + ty + 'px, 0)';
          var hit = hitTestZone(ev.clientX, ev.clientY);
          if (hit !== currentZone) {
            clearZoneHighlight();
            currentZone = hit;
            if (currentZone) currentZone.classList.add('is-drop-over');
          }
        }
      }

      function onUp(ev) {
        if (ev.pointerId !== activeId) return;
        var wasDragging = dragging;
        var dropZone = wasDragging ? hitTestZone(ev.clientX, ev.clientY) : null;
        cleanup();
        if (wasDragging) {
          if (dropZone && typeof opts.onDrop === 'function') {
            opts.onDrop(dropZone, opts.data);
          }
        } else if (typeof opts.onTap === 'function') {
          opts.onTap(opts.data, el);
        }
      }

      function onCancel() {
        cleanup();
      }

      el.addEventListener('pointerdown', onDown);
      return function destroy() {
        cleanup();
        el.removeEventListener('pointerdown', onDown);
      };
    }

    return { makeDraggable: makeDraggable };
  })();

  /* ------------------------------------------------------------------------
   * 模块 5：GameRegistry（四大核心玩法统一注册接口）
   * ------------------------------------------------------------------------ */
  var GameRegistry = (function () {
    var registry = {};
    var order = [];

    function register(def) {
      if (!def || !def.id || typeof def.mount !== 'function') {
        throw new Error('Invalid game definition');
      }
      if (!hasOwn(registry, def.id)) order.push(def.id);
      registry[def.id] = def;
    }

    function get(id) {
      return hasOwn(registry, id) ? registry[id] : null;
    }

    function list() {
      return order.map(function (id) {
        return registry[id];
      });
    }

    return {
      register: register,
      get: get,
      list: list
    };
  })();

  /* ------------------------------------------------------------------------
   * 公共 UI 工具：闪记口诀条 & 微震
   * ------------------------------------------------------------------------ */
  var currentRibbonSpeech = '';

  function setRibbon(kind, tag, text, sub, speakText) {
    var ribbon = document.getElementById('mnemonic-ribbon');
    var tagEl = document.getElementById('mnemonic-tag');
    var textEl = document.getElementById('mnemonic-text');
    var subEl = document.getElementById('mnemonic-sub');
    if (!ribbon || !tagEl || !textEl || !subEl) return;

    ribbon.classList.remove('is-ok', 'is-err', 'is-bonus');
    if (kind === 'ok') ribbon.classList.add('is-ok');
    if (kind === 'err') ribbon.classList.add('is-err');
    if (kind === 'bonus') ribbon.classList.add('is-bonus');

    tagEl.textContent = tag || '提示';
    textEl.textContent = text || '';
    subEl.textContent = sub || '';
    if (speakText !== undefined) {
      currentRibbonSpeech = speakText;
    }
    announce(tag + '：' + text);
  }

  function shakeEl(el) {
    if (!el) return;
    el.classList.remove('is-shaking');
    void el.offsetWidth;
    el.classList.add('is-shaking');
    setTimeout(function () {
      el.classList.remove('is-shaking');
    }, 340);
  }

  function uniqueMorphemes(arr) {
    var out = [];
    var seen = {};
    for (var i = 0; i < arr.length; i += 1) {
      var v = String(arr[i] || '').trim();
      if (v && !hasOwn(seen, v)) {
        seen[v] = true;
        out.push(v);
      }
    }
    return out;
  }

  function getPrefixMeaning(p) {
    var map = {
      'in-': '向内/不',
      'ex-': '向外',
      're-': '回/再',
      'per-': '穿透',
      'sub-': '在下方',
      'pro-': '向前',
      'dis-': '分开',
      'con-': '共同/全',
      'de-': '向下',
      'pre-': '预先',
      'trans-': '跨越',
      'e-': '向外',
      'im-': '向内',
      'un-': '否定',
      'inter-': '在中间'
    };
    return map[p] || '前缀';
  }

  function getRootMeaning(r) {
    var map = {
      spect: '看',
      rupt: '破/断',
      tract: '拉/抽',
      duct: '引导',
      miss: '送/放',
      mit: '送',
      struct: '建造',
      script: '写',
      cred: '相信',
      gress: '走/步',
      ject: '扔/投',
      port: '搬运',
      vis: '看',
      dict: '说/言',
      puls: '推/击',
      pend: '悬挂',
      vert: '转',
      fer: '带来'
    };
    return map[r] || '词根';
  }

  function getSuffixMeaning(s) {
    var map = {
      '-ion': '名词',
      '-ive': '形容词',
      '-able': '能…的',
      '-ible': '能…的',
      '-ment': '名词',
      '-er': '人/物',
      '-ent': '形容词',
      '-ence': '名词状态'
    };
    return map[s] || '后缀';
  }

  /* ------------------------------------------------------------------------
   * 玩法 1：词根炼金工坊 (roots)
   * ------------------------------------------------------------------------ */
  GameRegistry.register({
    id: 'roots',
    title: '词根炼金工坊',
    dim: '词根',
    icon: '🧪',
    desc: '点选或拖入「前缀 + 词根 + 后缀」合成目标雅思词，点亮图鉴。',
    mount: function (container, api) {
      var bank = api.bank.roots;
      var roundCount = api.isMixSlice ? 1 : (api.mode === 'rush' ? 8 : 5);
      var queue = QuestionScheduler.selectItems(
        bank,
        function (r) { return 'root:' + r.targetWord.toLowerCase(); },
        api.progressMap,
        api.mode,
        roundCount,
        api.onlyIds
      );
      if (queue.length === 0) queue = bank.slice(0, roundCount);

      var idx = 0;
      var currentItem = null;
      var isRequeueTurn = false;
      var slots = { prefix: '', root: '', suffix: '' };
      var wrongTries = 0;
      var hintUsed = false;
      var solved = false;
      var cleanups = [];
      var autoTimer = null;
      var activeCheckFormula = null;
      var activeUpdateCrucible = null;

      function disposeDrags() {
        for (var i = 0; i < cleanups.length; i += 1) {
          cleanups[i]();
        }
        cleanups = [];
      }

      function slotLabel(key) {
        if (key === 'prefix') return '前缀';
        if (key === 'root') return '词根';
        return '后缀';
      }

      function renderQuestion() {
        disposeDrags();
        if (autoTimer) {
          clearTimeout(autoTimer);
          autoTimer = null;
        }
        clearEl(container);
        solved = false;
        wrongTries = 0;
        hintUsed = false;
        slots = { prefix: '', root: '', suffix: '' };

        var meta = {
          label: currentItem.targetWord,
          ipa: currentItem.ipa,
          mnemonic: currentItem.mnemonic,
          dim: '词根',
          wordKey: currentItem.targetWord.toLowerCase()
        };
        api.tracker.ensure('root:' + currentItem.targetWord.toLowerCase(), meta);
        api.setRequeueBadge(isRequeueTurn);
        api.setProgress(idx + 1, queue.length);
        setRibbon(
          'neutral',
          isRequeueTurn ? '回马枪' : '炼金目标',
          '拼出「' + currentItem.zh + '」',
          '单击词素或拖拽进三槽熔炉，凑满自动校验',
          currentItem.targetWord
        );

        var prompt = makeEl('div', 'stage-prompt-box');
        var badges = makeEl('div', 'stage-badge-row');
        badges.appendChild(makeEl('span', 'tag-chip is-roots', currentItem.pos || '词根构词'));
        badges.appendChild(makeEl('span', 'tag-chip', '图鉴 ' + (StorageHub.isRootLit(currentItem.id) ? '已点亮' : '未点亮')));
        if (isRequeueTurn) badges.appendChild(makeEl('span', 'tag-chip is-requeue', '🔥 回马枪'));
        prompt.appendChild(badges);
        prompt.appendChild(makeEl('h3', 'stage-title', currentItem.zh));
        prompt.appendChild(makeEl('p', 'stage-clue', '语境：' + currentItem.contextClue));
        container.appendChild(prompt);

        var crucible = makeEl('div', 'crucible-wrap');
        var slotRow = makeEl('div', 'crucible-slots');
        var slotEls = {};
        var keys = ['prefix', 'root', 'suffix'];
        for (var k = 0; k < keys.length; k += 1) {
          (function (key) {
            var sBtn = makeEl('button', 'alchemy-slot');
            sBtn.type = 'button';
            sBtn.setAttribute('data-slot', key);
            sBtn.setAttribute('aria-label', slotLabel(key) + '槽位，点击清空');
            sBtn.appendChild(makeEl('span', 'alchemy-slot-role', slotLabel(key)));
            sBtn.appendChild(makeEl('span', 'alchemy-slot-text', '？'));
            sBtn.appendChild(makeEl('span', 'alchemy-slot-meaning', '点选或拖入'));
            sBtn.addEventListener('click', function () {
              if (solved || !slots[key]) return;
              AudioEngine.playSfx('tap');
              slots[key] = '';
              updateCrucible();
            });
            slotEls[key] = sBtn;
            slotRow.appendChild(sBtn);
          })(keys[k]);
          if (k < 2) {
            slotRow.appendChild(makeEl('span', 'crucible-plus', '+'));
          }
        }
        crucible.appendChild(slotRow);

        var preview = makeEl('div', 'crucible-preview', '语义预览：等待投入词素…');
        crucible.appendChild(preview);
        container.appendChild(crucible);

        var tray = makeEl('div', 'morpheme-tray');
        var groups = [
          {
            key: 'prefix',
            label: '前缀（方向 / 否定）',
            opts: shuffle(uniqueMorphemes([currentItem.prefix].concat(currentItem.distractorPrefixes || [])).slice(0, 3)),
            meanFn: function (v) { return v === currentItem.prefix ? currentItem.prefixMeaning : getPrefixMeaning(v); }
          },
          {
            key: 'root',
            label: '词根（核心含义）',
            opts: shuffle(uniqueMorphemes([currentItem.root].concat(currentItem.distractorRoots || [])).slice(0, 3)),
            meanFn: function (v) { return v === currentItem.root ? currentItem.rootMeaning : getRootMeaning(v); }
          },
          {
            key: 'suffix',
            label: '后缀（词性转换）',
            opts: shuffle(uniqueMorphemes([currentItem.suffix].concat(currentItem.distractorSuffixes || [])).slice(0, 3)),
            meanFn: function (v) { return v === currentItem.suffix ? currentItem.suffixMeaning : getSuffixMeaning(v); }
          }
        ];

        var chipRefs = [];

        function updateCrucible() {
          for (var ki = 0; ki < keys.length; ki += 1) {
            var key = keys[ki];
            var val = slots[key];
            var el = slotEls[key];
            el.classList.toggle('is-filled', Boolean(val));
            var txtEl = el.querySelector('.alchemy-slot-text');
            var mEl = el.querySelector('.alchemy-slot-meaning');
            txtEl.textContent = val || '？';
            if (val) {
              var g = groups[ki];
              mEl.textContent = g.meanFn(val);
            } else {
              mEl.textContent = '点选或拖入';
            }
          }

          for (var ci = 0; ci < chipRefs.length; ci += 1) {
            var ref = chipRefs[ci];
            var isAct = slots[ref.groupKey] === ref.val;
            ref.el.classList.toggle('is-active', isAct);
            ref.el.classList.toggle('is-used', Boolean(slots[ref.groupKey]) && !isAct);
          }

          var pieces = [];
          if (slots.prefix) pieces.push(slots.prefix + '(' + groups[0].meanFn(slots.prefix) + ')');
          if (slots.root) pieces.push(slots.root + '(' + groups[1].meanFn(slots.root) + ')');
          if (slots.suffix) pieces.push(slots.suffix + '(' + groups[2].meanFn(slots.suffix) + ')');
          if (pieces.length === 0) {
            preview.textContent = '语义预览：等待投入词素…';
          } else {
            clearEl(preview);
            preview.appendChild(document.createTextNode('拼合：'));
            preview.appendChild(makeEl('strong', '', pieces.join(' + ')));
          }
        }

        function checkFormula() {
          if (solved || !slots.prefix || !slots.root || !slots.suffix) return;
          var pid = 'root:' + currentItem.targetWord.toLowerCase();
          var metaInfo = {
            label: currentItem.targetWord,
            ipa: currentItem.ipa,
            mnemonic: currentItem.mnemonic,
            dim: '词根',
            wordKey: currentItem.targetWord.toLowerCase()
          };

          if (
            slots.prefix === currentItem.prefix &&
            slots.root === currentItem.root &&
            slots.suffix === currentItem.suffix
          ) {
            solved = true;
            var hitRec = api.tracker.recordHit(pid, metaInfo, hintUsed);
            StorageHub.lightRootCodex(currentItem.id);
            api.addScore(hintUsed ? 80 : 120, true);
            AudioEngine.playSfx('correct', api.getCombo());
            AudioEngine.speak(currentItem.targetWord);

            var statusTag = hitRec.mastered ? '炼成！' : '答对 1/2';
            setRibbon('ok', statusTag, currentItem.mnemonic, currentItem.targetWord + ' ' + currentItem.ipa, currentItem.targetWord);
            showFamilyPanel();
            return;
          }

          // 检查隐藏同源彩蛋词
          var bonusList = currentItem.bonusCompounds || [];
          for (var bi = 0; bi < bonusList.length; bi += 1) {
            var bc = bonusList[bi];
            if (bc.parts && bc.parts[0] === slots.prefix && bc.parts[1] === slots.root && bc.parts[2] === slots.suffix) {
              api.addScore(40, false);
              AudioEngine.playSfx('bonus');
              AudioEngine.speak(bc.word);
              setRibbon('bonus', '发现彩蛋词 +40', bc.word + ' — ' + bc.zh, '目标释义是「' + currentItem.zh + '」，再调一下！', bc.word);
              slots.prefix = '';
              slots.suffix = '';
              updateCrucible();
              return;
            }
          }

          wrongTries += 1;
          api.tracker.recordMiss(pid, metaInfo, currentItem);
          api.breakCombo();
          AudioEngine.playSfx('error');
          shakeEl(crucible);

          var wrongKey = slots.root !== currentItem.root ? 'root' : (slots.prefix !== currentItem.prefix ? 'prefix' : 'suffix');
          setRibbon(
            'err',
            '配方不对',
            currentItem.mnemonic,
            '提示：请检查「' + slotLabel(wrongKey) + '」槽位，已自动加入回马枪',
            currentItem.targetWord
          );
          if (wrongTries >= 2) {
            slotEls[wrongKey].classList.remove('is-hint-pulse');
            void slotEls[wrongKey].offsetWidth;
            slotEls[wrongKey].classList.add('is-hint-pulse');
          }
          slots[wrongKey] = '';
          updateCrucible();
        }

        activeUpdateCrucible = updateCrucible;
        activeCheckFormula = checkFormula;

        function assignSlot(key, val) {
          if (solved) return;
          AudioEngine.playSfx('tap');
          slots[key] = val;
          updateCrucible();
          if (slots.prefix && slots.root && slots.suffix) {
            setTimeout(checkFormula, 120);
          }
        }

        for (var gi = 0; gi < groups.length; gi += 1) {
          (function (g) {
            var wrap = makeEl('div', 'morpheme-group');
            wrap.appendChild(makeEl('div', 'morpheme-group-label', g.label));
            var row = makeEl('div', 'morpheme-row');
            for (var oi = 0; oi < g.opts.length; oi += 1) {
              (function (val) {
                var chip = makeEl('button', 'morpheme-chip');
                chip.type = 'button';
                chip.appendChild(makeEl('span', 'morpheme-chip-text', val));
                chip.appendChild(makeEl('span', 'morpheme-chip-sub', g.meanFn(val)));
                var d = PointerDragHelper.makeDraggable(chip, {
                  data: { key: g.key, val: val },
                  isDisabled: function () { return solved; },
                  getDropZones: function () { return [slotEls[g.key]]; },
                  onTap: function (data) { assignSlot(data.key, data.val); },
                  onDrop: function (zone, data) {
                    if (zone && zone.getAttribute('data-slot') === data.key) {
                      assignSlot(data.key, data.val);
                    }
                  }
                });
                cleanups.push(d);
                chipRefs.push({ el: chip, groupKey: g.key, val: val });
                row.appendChild(chip);
              })(g.opts[oi]);
            }
            wrap.appendChild(row);
            tray.appendChild(wrap);
          })(groups[gi]);
        }
        container.appendChild(tray);

        var footer = makeEl('div', 'stage-footer-bar');
        var listenBtn = makeEl('button', 'secondary-btn', '🔊 听读目标词');
        listenBtn.type = 'button';
        listenBtn.addEventListener('click', function () {
          AudioEngine.speak(currentItem.targetWord);
        });
        footer.appendChild(listenBtn);

        var clearBtn = makeEl('button', 'secondary-btn', '清空熔炉');
        clearBtn.type = 'button';
        clearBtn.addEventListener('click', function () {
          if (solved) return;
          slots = { prefix: '', root: '', suffix: '' };
          updateCrucible();
        });
        footer.appendChild(clearBtn);
        container.appendChild(footer);

        function showFamilyPanel() {
          var fam = makeEl('div', 'family-panel');
          fam.appendChild(makeEl('div', 'family-word', currentItem.targetWord + '  ' + currentItem.ipa));
          fam.appendChild(makeEl('div', 'family-rule', currentItem.spellingRule));
          var chips = makeEl('div', 'family-chips');
          var fl = currentItem.family || [];
          for (var fi = 0; fi < fl.length; fi += 1) {
            chips.appendChild(makeEl('span', 'family-chip', fl[fi]));
          }
          fam.appendChild(chips);

          var nextBtn = makeEl('button', 'primary-btn is-roots', api.isMixSlice ? '进入下一维度 →' : '下一配方 →');
          nextBtn.type = 'button';
          nextBtn.style.marginTop = '12px';
          nextBtn.addEventListener('click', goNext);
          fam.appendChild(nextBtn);
          container.appendChild(fam);
        }
      }

      function goNext() {
        if (api.isMixSlice) {
          api.onSliceDone();
          return;
        }
        var due = api.tracker.popDueRequeue(idx + 1 >= queue.length);
        if (due && due.item) {
          currentItem = due.item;
          isRequeueTurn = true;
          renderQuestion();
          return;
        }
        idx += 1;
        if (idx >= queue.length) {
          api.onComplete();
          return;
        }
        currentItem = queue[idx];
        isRequeueTurn = false;
        renderQuestion();
      }

      currentItem = queue[0];
      isRequeueTurn = false;
      renderQuestion();

      return {
        hint: function () {
          if (solved || !currentItem) return;
          hintUsed = true;
          var key = slots.root !== currentItem.root ? 'root' : (slots.prefix !== currentItem.prefix ? 'prefix' : 'suffix');
          slots[key] = currentItem[key];
          AudioEngine.playSfx('tap');
          setRibbon('neutral', '已填提示', '已填入' + slotLabel(key) + '「' + currentItem[key] + '」', currentItem.mnemonic, currentItem.targetWord);
          if (typeof activeUpdateCrucible === 'function') activeUpdateCrucible();
          if (slots.prefix && slots.root && slots.suffix && typeof activeCheckFormula === 'function') {
            setTimeout(activeCheckFormula, 120);
          }
        },
        unmount: function () {
          disposeDrags();
          if (autoTimer) clearTimeout(autoTimer);
        }
      };
    }
  });

  /* ------------------------------------------------------------------------
   * 玩法 2：声波记忆翻牌 (phonics)
   * ------------------------------------------------------------------------ */
  GameRegistry.register({
    id: 'phonics',
    title: '声波记忆翻牌',
    dim: '音标',
    icon: '🎧',
    desc: '无文字盲听翻牌，配对同音标/同韵词；支持音标提示静音降级。',
    supportsIpaFallback: true,
    mount: function (container, api) {
      var pairCount = api.isMixSlice ? 4 : (api.mode === 'rush' ? 4 : 6);
      var pool = api.bank.phonics;
      var selectedPairs = QuestionScheduler.selectItems(
        pool,
        function (p) { return 'phon:' + p.id; },
        api.progressMap,
        api.mode,
        pairCount,
        api.onlyIds
      );
      if (selectedPairs.length < 3) selectedPairs = pool.slice(0, pairCount);

      var cards = [];
      for (var pi = 0; pi < selectedPairs.length; pi += 1) {
        var pair = selectedPairs[pi];
        var pid = 'phon:' + pair.id;
        api.tracker.ensure(pid, {
          label: pair.wordA.word + ' / ' + pair.wordB.word,
          ipa: pair.phoneme,
          mnemonic: pair.mnemonic,
          dim: '音标',
          wordKey: pair.wordA.word.toLowerCase()
        });
        cards.push({
          uid: pair.id + '-a',
          pairId: pair.id,
          progressId: pid,
          phoneme: pair.phoneme,
          mnemonic: pair.mnemonic,
          word: pair.wordA.word,
          ipa: pair.wordA.ipa,
          zh: pair.wordA.zh,
          highlight: pair.wordA.highlight
        });
        cards.push({
          uid: pair.id + '-b',
          pairId: pair.id,
          progressId: pid,
          phoneme: pair.phoneme,
          mnemonic: pair.mnemonic,
          word: pair.wordB.word,
          ipa: pair.wordB.ipa,
          zh: pair.wordB.zh,
          highlight: pair.wordB.highlight
        });
      }
      cards = shuffle(cards);

      var matchedPairs = 0;
      var flipped = [];
      var lockBoard = false;
      var wrongByPair = {};
      var cardEls = {};
      var ipaFallback = api.getIpaFallback();
      var flipTimer = null;

      api.setRequeueBadge(false);
      api.setProgress(0, selectedPairs.length);
      clearEl(container);
      setRibbon(
        'neutral',
        '盲听配对',
        '点击声波牌听音，找出同音标两张',
        ipaFallback ? '已开启静音音标降级显示' : '静音环境可点右上「音标提示」',
        ''
      );

      var prompt = makeEl('div', 'stage-prompt-box');
      var badges = makeEl('div', 'stage-badge-row');
      badges.appendChild(makeEl('span', 'tag-chip is-phonics', '听力辨音 · ' + selectedPairs.length + ' 组'));
      if (ipaFallback) badges.appendChild(makeEl('span', 'tag-chip', '音标降级已开'));
      prompt.appendChild(badges);
      prompt.appendChild(makeEl('h3', 'stage-title', '听声寻韵 · 配对同音标词'));
      prompt.appendChild(makeEl('p', 'stage-clue', '每翻一张自动朗读，配对后解锁拼写与中文'));
      container.appendChild(prompt);

      var grid = makeEl('div', 'phonics-grid');

      function buildWaveBars() {
        var wrap = makeEl('span', 'wave-bars');
        wrap.setAttribute('aria-hidden', 'true');
        for (var i = 0; i < 5; i += 1) {
          wrap.appendChild(makeEl('span', 'wave-bar'));
        }
        return wrap;
      }

      function renderCardFace(card, el) {
        var front = el.querySelector('.sound-face-front');
        var back = el.querySelector('.sound-face-back');
        if (!front || !back) return;
        clearEl(front);
        clearEl(back);
        var isMatched = el.classList.contains('is-matched');
        var isFlipped = el.classList.contains('is-flipped');

        front.appendChild(makeEl('span', 'sound-num', card.labelIdx));
        front.appendChild(makeEl('span', 'sound-glyph', '🔊'));
        if (ipaFallback) {
          front.appendChild(makeEl('span', 'sound-ipa-hint', card.ipa));
        } else {
          front.appendChild(makeEl('span', 'sound-num', '点击听音'));
        }

        if (isMatched) {
          back.appendChild(makeEl('span', 'sound-phoneme-badge', card.phoneme));
          back.appendChild(makeEl('span', 'sound-word-reveal', card.word));
          back.appendChild(makeEl('span', 'sound-zh-reveal', card.ipa));
          back.appendChild(makeEl('span', 'sound-zh-reveal', card.zh));
        } else if (isFlipped) {
          back.appendChild(buildWaveBars());
          if (ipaFallback) {
            back.appendChild(makeEl('span', 'sound-ipa-hint', card.ipa));
          } else {
            back.appendChild(makeEl('span', 'sound-num', '再点重听'));
          }
        }
      }

      function speakCard(card) {
        var el = cardEls[card.uid];
        if (!el) return;
        el.classList.add('is-speaking');
        var started = AudioEngine.speak(card.word, {
          onEnd: function () {
            el.classList.remove('is-speaking');
          }
        });
        if (!started) {
          setTimeout(function () {
            el.classList.remove('is-speaking');
          }, 550);
        }
      }

      function onCardTap(card) {
        var el = cardEls[card.uid];
        if (!el) return;
        if (el.classList.contains('is-matched')) {
          AudioEngine.speak(card.word);
          return;
        }
        if (flipped.length === 1 && flipped[0].uid === card.uid) {
          speakCard(card);
          return;
        }
        if (lockBoard) return;

        AudioEngine.playSfx('flip');
        el.classList.add('is-flipped');
        renderCardFace(card, el);
        speakCard(card);
        currentRibbonSpeech = card.word;
        flipped.push(card);

        if (flipped.length === 2) {
          var a = flipped[0];
          var b = flipped[1];
          var elA = cardEls[a.uid];
          var elB = cardEls[b.uid];

          if (a.pairId === b.pairId) {
            lockBoard = true;
            flipped = [];
            elA.classList.add('is-matched');
            elB.classList.add('is-matched');
            elA.classList.remove('is-speaking');
            elB.classList.remove('is-speaking');
            renderCardFace(a, elA);
            renderCardFace(b, elB);
            matchedPairs += 1;
            api.setProgress(matchedPairs, selectedPairs.length);
            api.tracker.recordHit(a.progressId, {
              label: a.word + ' / ' + b.word,
              ipa: a.phoneme,
              mnemonic: a.mnemonic,
              dim: '音标'
            }, false);
            api.addScore(ipaFallback ? 85 : 110, true);
            AudioEngine.playSfx('correct', api.getCombo());
            setRibbon('ok', '配对成功 ' + a.phoneme, a.mnemonic, a.word + ' ' + a.ipa + '  ↔  ' + b.word + ' ' + b.ipa, a.word + ', ' + b.word);
            lockBoard = false;

            if (matchedPairs >= selectedPairs.length) {
              AudioEngine.playSfx('clear');
              var finishBtn = makeEl('button', 'primary-btn is-ok', api.isMixSlice ? '进入下一维度 →' : '查看本局结算 →');
              finishBtn.type = 'button';
              finishBtn.addEventListener('click', function () {
                if (api.isMixSlice) api.onSliceDone();
                else api.onComplete();
              });
              var fBar = makeEl('div', 'stage-footer-bar');
              fBar.appendChild(finishBtn);
              container.appendChild(fBar);
            }
          } else {
            lockBoard = true;
            elA.classList.add('is-wrong');
            elB.classList.add('is-wrong');
            wrongByPair[a.pairId] = (wrongByPair[a.pairId] || 0) + 1;
            wrongByPair[b.pairId] = (wrongByPair[b.pairId] || 0) + 1;
            api.tracker.recordMiss(a.progressId, {
              label: a.word + ' (' + a.phoneme + ')',
              ipa: a.ipa,
              mnemonic: a.mnemonic,
              dim: '音标'
            });
            api.breakCombo();
            AudioEngine.playSfx('error');
            shakeEl(grid);
            setRibbon('err', '不同音标', '再听一遍元音/韵尾区别', ipaFallback ? (a.ipa + ' vs ' + b.ipa) : '可点右上「音标提示」辅助辨音', a.word);

            if (wrongByPair[a.pairId] >= 2) {
              for (var ci = 0; ci < cards.length; ci += 1) {
                if (cards[ci].pairId === a.pairId) {
                  var fNode = cardEls[cards[ci].uid].querySelector('.sound-face-front');
                  if (fNode) fNode.classList.add('is-hint-ring');
                }
              }
            }

            flipTimer = setTimeout(function () {
              elA.classList.remove('is-flipped', 'is-wrong');
              elB.classList.remove('is-flipped', 'is-wrong');
              renderCardFace(a, elA);
              renderCardFace(b, elB);
              flipped = [];
              lockBoard = false;
            }, 820);
          }
        }
      }

      for (var i = 0; i < cards.length; i += 1) {
        (function (card, idxNum) {
          card.labelIdx = '#' + (idxNum + 1);
          var btn = makeEl('button', 'sound-card');
          btn.type = 'button';
          btn.setAttribute('aria-label', '声波卡片 ' + (idxNum + 1));
          var inner = makeEl('div', 'sound-card-inner');
          inner.appendChild(makeEl('div', 'sound-face sound-face-front'));
          inner.appendChild(makeEl('div', 'sound-face sound-face-back'));
          btn.appendChild(inner);
          cardEls[card.uid] = btn;
          renderCardFace(card, btn);
          btn.addEventListener('click', function () {
            onCardTap(card);
          });
          grid.appendChild(btn);
        })(cards[i], i);
      }
      container.appendChild(grid);

      return {
        onIpaFallbackChange: function (val) {
          ipaFallback = Boolean(val);
          for (var ci = 0; ci < cards.length; ci += 1) {
            renderCardFace(cards[ci], cardEls[cards[ci].uid]);
          }
          setRibbon('neutral', ipaFallback ? '音标已开' : '盲听模式', ipaFallback ? '已显示音标骨架（静音降级）' : '已隐藏音标，回归纯听辨', '', '');
        },
        hint: function () {
          // 为当前已翻开或未匹配的某一组加上视觉色环
          var targetPairId = flipped.length > 0 ? flipped[0].pairId : null;
          if (!targetPairId) {
            for (var i = 0; i < cards.length; i += 1) {
              if (!cardEls[cards[i].uid].classList.contains('is-matched')) {
                targetPairId = cards[i].pairId;
                break;
              }
            }
          }
          if (!targetPairId) return;
          for (var j = 0; j < cards.length; j += 1) {
            if (cards[j].pairId === targetPairId) {
              var f = cardEls[cards[j].uid].querySelector('.sound-face-front');
              if (f) f.classList.add('is-hint-ring');
              setRibbon('neutral', '视觉提示', '已用金边标出同一组音标牌', cards[j].phoneme + ' · ' + cards[j].mnemonic, cards[j].word);
            }
          }
        },
        unmount: function () {
          if (flipTimer) clearTimeout(flipTimer);
          AudioEngine.stopSpeech();
        }
      };
    }
  });

  /* ------------------------------------------------------------------------
   * 玩法 3：句法铺轨 (syntax)
   * ------------------------------------------------------------------------ */
  function buildTrainSvg() {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 64 40');
    svg.setAttribute('width', '52');
    svg.setAttribute('height', '34');
    svg.setAttribute('aria-hidden', 'true');

    var body = document.createElementNS(ns, 'rect');
    body.setAttribute('x', '6');
    body.setAttribute('y', '14');
    body.setAttribute('width', '46');
    body.setAttribute('height', '17');
    body.setAttribute('rx', '5');
    body.setAttribute('fill', '#27539e');
    svg.appendChild(body);

    var cab = document.createElementNS(ns, 'rect');
    cab.setAttribute('x', '8');
    cab.setAttribute('y', '6');
    cab.setAttribute('width', '18');
    cab.setAttribute('height', '12');
    cab.setAttribute('rx', '3');
    cab.setAttribute('fill', '#c06e0c');
    svg.appendChild(cab);

    var win = document.createElementNS(ns, 'rect');
    win.setAttribute('x', '12');
    win.setAttribute('y', '9');
    win.setAttribute('width', '10');
    win.setAttribute('height', '6');
    win.setAttribute('rx', '1.5');
    win.setAttribute('fill', '#e5f6f7');
    svg.appendChild(win);

    var chimney = document.createElementNS(ns, 'rect');
    chimney.setAttribute('x', '39');
    chimney.setAttribute('y', '6');
    chimney.setAttribute('width', '7');
    chimney.setAttribute('height', '9');
    chimney.setAttribute('rx', '2');
    chimney.setAttribute('fill', '#1b2330');
    svg.appendChild(chimney);

    var nose = document.createElementNS(ns, 'polygon');
    nose.setAttribute('points', '52,20 60,30 52,30');
    nose.setAttribute('fill', '#be4030');
    svg.appendChild(nose);

    var wheels = [16, 30, 44];
    for (var i = 0; i < wheels.length; i += 1) {
      var w = document.createElementNS(ns, 'circle');
      w.setAttribute('cx', String(wheels[i]));
      w.setAttribute('cy', '32');
      w.setAttribute('r', '5');
      w.setAttribute('fill', '#1b2330');
      svg.appendChild(w);
      var hub = document.createElementNS(ns, 'circle');
      hub.setAttribute('cx', String(wheels[i]));
      hub.setAttribute('cy', '32');
      hub.setAttribute('r', '2');
      hub.setAttribute('fill', '#f6f3ec');
      svg.appendChild(hub);
    }
    return svg;
  }

  GameRegistry.register({
    id: 'syntax',
    title: '句法铺轨',
    dim: '语法',
    icon: '🚂',
    desc: '点选或拖拽词块接通断轨，合语法即可触发小车平滑通行。',
    mount: function (container, api) {
      var bank = api.bank.syntax;
      var roundCount = api.isMixSlice ? 1 : (api.mode === 'rush' ? 6 : 4);
      var queue = QuestionScheduler.selectItems(
        bank,
        function (s) { return 'syn:' + s.id; },
        api.progressMap,
        api.mode,
        roundCount,
        api.onlyIds
      );
      if (queue.length === 0) queue = bank.slice(0, roundCount);

      var idx = 0;
      var currentItem = null;
      var isRequeueTurn = false;
      var cleanups = [];
      var placed = [];
      var poolIndices = [];
      var hintUsed = false;
      var passed = false;
      var activeRefreshBoard = null;

      function disposeDrags() {
        for (var i = 0; i < cleanups.length; i += 1) cleanups[i]();
        cleanups = [];
      }

      function ordersMatch(candidate) {
        var accepted = currentItem.acceptedOrders || [];
        for (var i = 0; i < accepted.length; i += 1) {
          var target = accepted[i];
          if (target.length !== candidate.length) continue;
          var ok = true;
          for (var j = 0; j < target.length; j += 1) {
            if (target[j] !== candidate[j]) {
              ok = false;
              break;
            }
          }
          if (ok) return true;
        }
        return false;
      }

      function getFirstWrongSlot() {
        var target = (currentItem.acceptedOrders && currentItem.acceptedOrders[0]) || [];
        for (var i = 0; i < placed.length; i += 1) {
          if (placed[i] !== target[i]) return i;
        }
        return -1;
      }

      function renderSentence() {
        disposeDrags();
        clearEl(container);
        passed = false;
        hintUsed = false;
        var n = currentItem.chunks.length;
        placed = [];
        poolIndices = [];
        var all = [];
        for (var i = 0; i < n; i += 1) {
          placed.push(null);
          all.push(i);
        }
        poolIndices = shuffle(all);
        // 避免一开局就刚好全对
        var guard = 0;
        while (ordersMatch(poolIndices) && guard < 8) {
          poolIndices = shuffle(all);
          guard += 1;
        }

        var pid = 'syn:' + currentItem.id;
        var metaInfo = {
          label: currentItem.grammarTag,
          ipa: 'Band ' + currentItem.band,
          mnemonic: currentItem.mnemonic,
          dim: '语法',
          wordKey: ''
        };
        api.tracker.ensure(pid, metaInfo);
        api.setRequeueBadge(isRequeueTurn);
        api.setProgress(idx + 1, queue.length);
        setRibbon(
          'neutral',
          isRequeueTurn ? '回马枪' : currentItem.grammarTag,
          '按语序接通轨道，让小火车驶向终点',
          '点选词块铺轨，或拖拽直达槽位',
          currentItem.fullSentence
        );

        var prompt = makeEl('div', 'stage-prompt-box');
        var badges = makeEl('div', 'stage-badge-row');
        badges.appendChild(makeEl('span', 'tag-chip is-syntax', currentItem.grammarTag));
        badges.appendChild(makeEl('span', 'tag-chip', 'Band ' + currentItem.band));
        if (isRequeueTurn) badges.appendChild(makeEl('span', 'tag-chip is-requeue', '🔥 回马枪'));
        prompt.appendChild(badges);
        prompt.appendChild(makeEl('h3', 'stage-title', currentItem.zhPrompt));
        container.appendChild(prompt);

        var scene = makeEl('div', 'rail-scene');
        var header = makeEl('div', 'rail-track-header');
        var railLine = makeEl('div', 'rail-line');
        header.appendChild(railLine);
        var train = makeEl('div', 'train-rig');
        train.appendChild(buildTrainSvg());
        header.appendChild(train);
        header.appendChild(makeEl('div', 'rail-flag', '🏁'));
        scene.appendChild(header);

        var slotsWrap = makeEl('div', 'track-slots');
        var slotEls = [];
        for (var si = 0; si < n; si += 1) {
          (function (sIdx) {
            var sBtn = makeEl('button', 'track-slot');
            sBtn.type = 'button';
            sBtn.setAttribute('data-track-slot', String(sIdx));
            sBtn.addEventListener('click', function () {
              if (passed) return;
              if (placed[sIdx] !== null) {
                AudioEngine.playSfx('tap');
                poolIndices.push(placed[sIdx]);
                placed[sIdx] = null;
                refreshBoard();
              }
            });
            slotEls.push(sBtn);
            slotsWrap.appendChild(sBtn);
          })(si);
        }
        scene.appendChild(slotsWrap);
        container.appendChild(scene);

        var poolWrap = makeEl('div', 'chunk-pool');
        container.appendChild(poolWrap);

        var footer = makeEl('div', 'stage-footer-bar');
        var checkBtn = makeEl('button', 'primary-btn is-syntax', '🚂 检轨发车');
        checkBtn.type = 'button';
        checkBtn.disabled = true;
        checkBtn.addEventListener('click', verifyTrack);
        footer.appendChild(checkBtn);

        var resetBtn = makeEl('button', 'secondary-btn', '重铺');
        resetBtn.type = 'button';
        resetBtn.addEventListener('click', function () {
          if (passed) return;
          for (var r = 0; r < n; r += 1) {
            if (placed[r] !== null) {
              poolIndices.push(placed[r]);
              placed[r] = null;
            }
          }
          train.style.transform = 'translate3d(0, 0, 0)';
          refreshBoard();
        });
        footer.appendChild(resetBtn);
        container.appendChild(footer);

        function placeChunkIntoSlot(chunkIdx, slotIdx) {
          if (passed) return;
          var pPos = poolIndices.indexOf(chunkIdx);
          if (pPos !== -1) {
            poolIndices.splice(pPos, 1);
          } else {
            var oldSlot = placed.indexOf(chunkIdx);
            if (oldSlot !== -1) placed[oldSlot] = null;
          }
          if (placed[slotIdx] !== null) {
            poolIndices.push(placed[slotIdx]);
          }
          placed[slotIdx] = chunkIdx;
          AudioEngine.playSfx('tap');
          refreshBoard();
        }

        function placeNextAvailable(chunkIdx) {
          for (var k = 0; k < n; k += 1) {
            if (placed[k] === null) {
              placeChunkIntoSlot(chunkIdx, k);
              return;
            }
          }
        }

        function refreshBoard() {
          disposeDrags();
          var showRoles = api.getSyntaxRoles();
          var filledCount = 0;
          for (var s = 0; s < n; s += 1) {
            var sBtn = slotEls[s];
            clearEl(sBtn);
            sBtn.classList.remove('is-filled', 'is-correct', 'is-wrong');
            if (placed[s] === null) {
              sBtn.appendChild(makeEl('span', 'track-slot-index', '轨 ' + (s + 1)));
            } else {
              filledCount += 1;
              var ch = currentItem.chunks[placed[s]];
              sBtn.classList.add('is-filled');
              if (showRoles && ch.role) {
                sBtn.appendChild(makeEl('span', 'role-pill', ch.role));
              }
              sBtn.appendChild(makeEl('span', '', ch.text));
            }
          }

          clearEl(poolWrap);
          for (var p = 0; p < poolIndices.length; p += 1) {
            (function (chunkIdx) {
              var ch = currentItem.chunks[chunkIdx];
              var cBtn = makeEl('button', 'syntax-chunk');
              cBtn.type = 'button';
              if (showRoles && ch.role) {
                cBtn.appendChild(makeEl('span', 'role-pill', ch.role));
              }
              cBtn.appendChild(makeEl('span', '', ch.text));
              var cleanup = PointerDragHelper.makeDraggable(cBtn, {
                data: chunkIdx,
                isDisabled: function () { return passed; },
                getDropZones: function () { return slotEls; },
                onTap: function (ci) { placeNextAvailable(ci); },
                onDrop: function (zone, ci) {
                  var slotAttr = zone ? Number(zone.getAttribute('data-track-slot')) : -1;
                  if (slotAttr >= 0 && slotAttr < n) {
                    placeChunkIntoSlot(ci, slotAttr);
                  }
                }
              });
              cleanups.push(cleanup);
              poolWrap.appendChild(cBtn);
            })(poolIndices[p]);
          }
          checkBtn.disabled = filledCount < n || passed;
        }

        function verifyTrack() {
          if (passed || placed.indexOf(null) !== -1) return;
          var maxTravel = Math.max(120, header.clientWidth - 68);
          if (ordersMatch(placed)) {
            passed = true;
            railLine.classList.add('is-connected');
            for (var s = 0; s < n; s += 1) {
              slotEls[s].classList.add('is-correct');
            }
            train.style.transform = 'translate3d(' + maxTravel + 'px, 0, 0)';
            var hitRec = api.tracker.recordHit(pid, metaInfo, hintUsed);
            api.addScore(hintUsed ? 90 : 130, true);
            AudioEngine.playSfx('train');
            AudioEngine.speak(currentItem.fullSentence);
            setRibbon(
              'ok',
              hitRec.mastered ? '全线贯通！' : '答对 1/2',
              currentItem.mnemonic,
              currentItem.fullSentence,
              currentItem.fullSentence
            );
            checkBtn.disabled = true;
            var nextBtn = makeEl('button', 'primary-btn is-ok', api.isMixSlice ? '进入下一维度 →' : '下一条铁轨 →');
            nextBtn.type = 'button';
            nextBtn.addEventListener('click', goNext);
            footer.appendChild(nextBtn);
            return;
          }

          var firstBad = getFirstWrongSlot();
          api.tracker.recordMiss(pid, metaInfo, currentItem);
          api.breakCombo();
          AudioEngine.playSfx('error');
          for (var j = 0; j < n; j += 1) {
            slotEls[j].classList.toggle('is-correct', j < firstBad);
            slotEls[j].classList.toggle('is-wrong', j === firstBad);
          }
          var bumpDist = Math.round(((firstBad + 0.5) / n) * maxTravel);
          train.classList.add('is-bumping');
          train.style.transform = 'translate3d(' + bumpDist + 'px, 0, 0)';
          setTimeout(function () {
            train.style.transform = 'translate3d(0, 0, 0)';
            setTimeout(function () {
              train.classList.remove('is-bumping');
            }, 260);
          }, 300);

          setRibbon(
            'err',
            '轨 ' + (firstBad + 1) + ' 断开',
            currentItem.mnemonic,
            '绿色部分位置正确，点击红色词块可撤回重排（已入回马枪）',
            currentItem.fullSentence
          );
        }

        activeRefreshBoard = refreshBoard;
        refreshBoard();
      }

      function goNext() {
        if (api.isMixSlice) {
          api.onSliceDone();
          return;
        }
        var due = api.tracker.popDueRequeue(idx + 1 >= queue.length);
        if (due && due.item) {
          currentItem = due.item;
          isRequeueTurn = true;
          renderSentence();
          return;
        }
        idx += 1;
        if (idx >= queue.length) {
          api.onComplete();
          return;
        }
        currentItem = queue[idx];
        isRequeueTurn = false;
        renderSentence();
      }

      currentItem = queue[0];
      isRequeueTurn = false;
      renderSentence();

      return {
        hint: function () {
          if (passed || !currentItem) return;
          hintUsed = true;
          var targetOrder = (currentItem.acceptedOrders && currentItem.acceptedOrders[0]) || [];
          for (var i = 0; i < targetOrder.length; i += 1) {
            if (placed[i] !== targetOrder[i]) {
              var want = targetOrder[i];
              var oldSlot = placed.indexOf(want);
              if (oldSlot !== -1) placed[oldSlot] = null;
              if (placed[i] !== null) poolIndices.push(placed[i]);
              var pIdx = poolIndices.indexOf(want);
              if (pIdx !== -1) poolIndices.splice(pIdx, 1);
              placed[i] = want;
              AudioEngine.playSfx('tap');
              setRibbon('neutral', '轨 ' + (i + 1) + ' 已锁定', currentItem.mnemonic, '已为你放好：' + currentItem.chunks[want].text, currentItem.fullSentence);
              if (typeof activeRefreshBoard === 'function') activeRefreshBoard();
              return;
            }
          }
        },
        unmount: function () {
          disposeDrags();
          AudioEngine.stopSpeech();
        }
      };
    }
  });

  /* ------------------------------------------------------------------------
   * 玩法 4：同义消消乐 (synonyms)
   * ------------------------------------------------------------------------ */
  GameRegistry.register({
    id: 'synonyms',
    title: '同义消消乐',
    dim: '词汇',
    icon: '✨',
    desc: '网格配对消除「雅思词 ↔ 释义 / 搭配 / 同义替换」，连击清屏。',
    mount: function (container, api) {
      var wide = root.innerWidth >= 560 && !api.isMixSlice;
      var pairCount = api.isMixSlice ? 6 : (wide ? 8 : 6);
      var wave = 1;
      var maxWaves = api.isMixSlice ? 1 : (api.mode === 'rush' ? 99 : 2);
      var usedIds = {};
      var selectedTile = null;
      var lockBoard = false;
      var remainingPairs = 0;
      var pairEls = {};
      var wrongTimer = null;

      function pickPairMode(w, idx) {
        var r = idx % 3;
        if (r === 1 && w.synonym) return { kind: '同义', text: w.synonym, sub: '学术替换' };
        if (r === 2 && w.collocation) return { kind: '搭配', text: w.collocation.replace(new RegExp(w.word, 'gi'), '___'), sub: '高频词组' };
        return { kind: '释义', text: w.zh, sub: w.pos || '' };
      }

      function buildWave() {
        clearEl(container);
        selectedTile = null;
        lockBoard = false;
        pairEls = {};

        var candidates = api.bank.words.filter(function (w) {
          return !hasOwn(usedIds, w.word.toLowerCase());
        });
        if (candidates.length < pairCount) {
          usedIds = {};
          candidates = api.bank.words;
        }
        var chosen = QuestionScheduler.selectItems(
          candidates,
          function (w) { return 'word:' + w.word.toLowerCase(); },
          api.progressMap,
          api.mode,
          pairCount,
          api.onlyIds
        );
        if (chosen.length < 4) chosen = api.bank.words.slice(0, pairCount);

        var tiles = [];
        for (var i = 0; i < chosen.length; i += 1) {
          var w = chosen[i];
          var wKey = w.word.toLowerCase();
          usedIds[wKey] = true;
          var pid = 'word:' + wKey;
          api.tracker.ensure(pid, {
            label: w.word + ' — ' + w.zh,
            ipa: w.ipa,
            mnemonic: w.mnemonic,
            dim: '词汇',
            wordKey: wKey
          });
          var pairRight = pickPairMode(w, i);
          tiles.push({
            uid: wKey + '-en',
            pairId: pid,
            side: 'en',
            word: w.word,
            ipa: w.ipa,
            zh: w.zh,
            mnemonic: w.mnemonic,
            kind: '雅思词',
            main: w.word,
            sub: w.ipa
          });
          tiles.push({
            uid: wKey + '-zh',
            pairId: pid,
            side: 'zh',
            word: w.word,
            ipa: w.ipa,
            zh: w.zh,
            mnemonic: w.mnemonic,
            kind: pairRight.kind,
            main: pairRight.text,
            sub: pairRight.sub
          });
        }
        tiles = shuffle(tiles);
        remainingPairs = chosen.length;

        api.setRequeueBadge(false);
        api.setProgress(0, chosen.length);
        setRibbon(
          'neutral',
          '第 ' + wave + ' 波',
          '点选英文牌即发声，配对释义/同义/搭配',
          api.mode === 'rush' ? '每 3 连击额外 +2 秒！' : '消除后原地淡出，不打乱视线',
          ''
        );

        var prompt = makeEl('div', 'stage-prompt-box');
        var badges = makeEl('div', 'stage-badge-row');
        badges.appendChild(makeEl('span', 'tag-chip is-synonyms', '同义消消乐 · 第 ' + wave + ' 波'));
        badges.appendChild(makeEl('span', 'tag-chip', chosen.length + ' 组配对'));
        prompt.appendChild(badges);
        prompt.appendChild(makeEl('h3', 'stage-title', '极速配对 · 连击清屏'));
        container.appendChild(prompt);

        var grid = makeEl('div', 'match-grid' + (chosen.length >= 8 ? ' is-16' : ''));
        for (var ti = 0; ti < tiles.length; ti += 1) {
          (function (tile) {
            var btn = makeEl('button', 'match-tile' + (tile.side === 'en' ? ' is-word' : ''));
            btn.type = 'button';
            btn.appendChild(makeEl('span', 'match-kind', tile.kind));
            btn.appendChild(makeEl('span', 'match-main', tile.main));
            if (tile.sub) btn.appendChild(makeEl('span', 'match-sub', tile.sub));
            btn.addEventListener('click', function () {
              onTileTap(tile, btn);
            });
            if (!pairEls[tile.pairId]) pairEls[tile.pairId] = [];
            pairEls[tile.pairId].push(btn);
            grid.appendChild(btn);
          })(tiles[ti]);
        }
        container.appendChild(grid);
      }

      function onTileTap(tile, btn) {
        if (lockBoard || btn.classList.contains('is-matched')) return;
        if (tile.side === 'en') {
          AudioEngine.speak(tile.word);
          currentRibbonSpeech = tile.word;
        } else {
          AudioEngine.playSfx('tap');
        }

        if (selectedTile && selectedTile.btn === btn) {
          btn.classList.remove('is-selected');
          selectedTile = null;
          return;
        }

        if (!selectedTile) {
          btn.classList.add('is-selected');
          selectedTile = { tile: tile, btn: btn };
          return;
        }

        var first = selectedTile;
        selectedTile = null;

        if (first.tile.pairId === tile.pairId) {
          first.btn.classList.remove('is-selected');
          first.btn.classList.add('is-matched');
          btn.classList.add('is-matched');
          remainingPairs -= 1;
          var doneNow = (pairEls ? Object.keys(pairEls).length : 0) - remainingPairs;
          api.setProgress(doneNow, Object.keys(pairEls).length);

          api.tracker.recordHit(tile.pairId, {
            label: tile.word + ' — ' + tile.zh,
            ipa: tile.ipa,
            mnemonic: tile.mnemonic,
            dim: '词汇',
            wordKey: tile.word.toLowerCase()
          }, false);
          api.addScore(100, true);
          var combo = api.getCombo();
          if (api.mode === 'rush' && combo > 0 && combo % 3 === 0) {
            api.addTimeBonus(2);
            AudioEngine.playSfx('bonus');
            setRibbon('bonus', '3连击 +2秒!', tile.mnemonic, tile.word + ' ' + tile.ipa + ' · ' + tile.zh, tile.word);
          } else {
            AudioEngine.playSfx('correct', combo);
            setRibbon('ok', '消除成功', tile.mnemonic, tile.word + ' ' + tile.ipa + ' · ' + tile.zh, tile.word);
          }

          if (remainingPairs <= 0) {
            AudioEngine.playSfx('clear');
            if (api.isMixSlice) {
              setTimeout(api.onSliceDone, 420);
            } else if (wave < maxWaves) {
              wave += 1;
              setTimeout(buildWave, 520);
            } else {
              setTimeout(api.onComplete, 480);
            }
          }
        } else {
          lockBoard = true;
          first.btn.classList.remove('is-selected');
          first.btn.classList.add('is-wrong');
          btn.classList.add('is-wrong');
          api.tracker.recordMiss(first.tile.pairId, {
            label: first.tile.word + ' — ' + first.tile.zh,
            ipa: first.tile.ipa,
            mnemonic: first.tile.mnemonic,
            dim: '词汇',
            wordKey: first.tile.word.toLowerCase()
          });
          api.breakCombo();
          AudioEngine.playSfx('error');
          shakeEl(btn);
          setRibbon('err', '不匹配', first.tile.mnemonic, '记住「' + first.tile.word + '」再配对！', first.tile.word);
          wrongTimer = setTimeout(function () {
            first.btn.classList.remove('is-wrong');
            btn.classList.remove('is-wrong');
            lockBoard = false;
          }, 360);
        }
      }

      buildWave();

      return {
        hint: function () {
          var targetPid = selectedTile ? selectedTile.tile.pairId : null;
          if (!targetPid) {
            for (var pid in pairEls) {
              if (!hasOwn(pairEls, pid)) continue;
              if (!pairEls[pid][0].classList.contains('is-matched')) {
                targetPid = pid;
                break;
              }
            }
          }
          if (!targetPid || !pairEls[targetPid]) return;
          var pair = pairEls[targetPid];
          for (var i = 0; i < pair.length; i += 1) {
            pair[i].classList.add('is-selected');
          }
          AudioEngine.playSfx('tap');
          setRibbon('neutral', '已高亮一对', '点击已高亮的两张牌完成消除', '', '');
        },
        unmount: function () {
          if (wrongTimer) clearTimeout(wrongTimer);
        }
      };
    }
  });

  /* ------------------------------------------------------------------------
   * 视图与会话调度控制器
   * ------------------------------------------------------------------------ */
  var state = {
    view: 'hub',
    mode: 'zen',
    settings: cloneShallow(DEFAULT_SETTINGS),
    session: null,
    lastLaunch: null,
    codexTab: 'roots',
    lastOutcomes: []
  };

  function applyTheme(theme) {
    var html = document.documentElement;
    if (theme === 'light' || theme === 'dark') {
      html.setAttribute('data-theme', theme);
    } else {
      html.removeAttribute('data-theme');
    }
  }

  function showView(name) {
    state.view = name;
    var views = ['hub', 'play', 'result'];
    for (var i = 0; i < views.length; i += 1) {
      var el = document.getElementById('view-' + views[i]);
      if (el) el.hidden = views[i] !== name;
    }
    var backBtn = document.getElementById('btn-back');
    var brand = document.getElementById('brand-mark');
    var hostHome = document.getElementById('btn-host-home');
    if (backBtn && brand) {
      backBtn.hidden = name === 'hub';
      brand.hidden = name !== 'hub';
    }
    if (hostHome) {
      var st = StorageHub.getStatus();
      var fromApp = typeof root.location === 'object' && String(root.location.search || '').indexOf('from=app') !== -1;
      hostHome.hidden = name !== 'hub' || !(fromApp || st.hostName === 'ielts_offline_pwa_db');
    }
    if (typeof root.scrollTo === 'function') {
      try { root.scrollTo(0, 0); } catch (err) {}
    }
  }

  function renderHeaderState() {
    var rateBtn = document.getElementById('btn-rate');
    if (rateBtn) {
      rateBtn.textContent = (Number(state.settings.rate) === 0.7 ? '0.7' : '1.0') + 'x';
    }
    var muteBtn = document.getElementById('btn-mute');
    var onIcon = document.getElementById('icon-sound-on');
    var offIcon = document.getElementById('icon-sound-off');
    if (muteBtn && onIcon && offIcon) {
      muteBtn.classList.toggle('is-active', Boolean(state.settings.muted));
      muteBtn.setAttribute('aria-pressed', state.settings.muted ? 'true' : 'false');
      onIcon.hidden = Boolean(state.settings.muted);
      offIcon.hidden = !state.settings.muted;
    }
    var rushLabel = document.getElementById('rush-duration-label');
    if (rushLabel) {
      rushLabel.textContent = state.settings.rushSeconds + 's · 连击冲分';
    }
  }

  function renderHub() {
    var bank = StorageHub.getMergedBank();
    var stats = StorageHub.countStats();
    var status = StorageHub.getStatus();
    var scores = StorageHub.getScores();

    document.getElementById('header-title').textContent = '雅思四维小游戏';
    document.getElementById('header-subtitle').textContent = '离线记忆 · 玩到全会';
    document.getElementById('hub-streak-badge').textContent = '历史连击 ' + stats.bestStreak + 'x';
    document.getElementById('stat-today').textContent = String(stats.today);
    document.getElementById('stat-weak').textContent = String(stats.weak);
    document.getElementById('stat-codex').textContent = stats.litRoots + '/' + bank.roots.length;
    document.getElementById('stat-best').textContent = String(stats.bestScore);

    var modeBtns = document.querySelectorAll('.mode-btn');
    for (var mi = 0; mi < modeBtns.length; mi += 1) {
      var isSel = modeBtns[mi].getAttribute('data-mode') === state.mode;
      modeBtns[mi].classList.toggle('is-selected', isSel);
      modeBtns[mi].setAttribute('aria-pressed', isSel ? 'true' : 'false');
    }

    var grid = document.getElementById('games-grid');
    clearEl(grid);
    var defs = GameRegistry.list();
    var prog = StorageHub.getAllProgress();
    var now = Date.now();

    for (var i = 0; i < defs.length; i += 1) {
      (function (def) {
        var card = makeEl('button', 'game-card');
        card.type = 'button';
        card.setAttribute('data-game', def.id);

        var prefix = def.id === 'roots' ? 'root:' : def.id === 'phonics' ? 'phon:' : def.id === 'syntax' ? 'syn:' : 'word:';
        var poolCount = def.id === 'roots' ? bank.roots.length : def.id === 'phonics' ? bank.phonics.length : def.id === 'syntax' ? bank.syntax.length : bank.words.length;
        var masteredCount = 0;
        var weakCount = 0;
        for (var pk in prog) {
          if (!hasOwn(prog, pk) || pk.indexOf(prefix) !== 0) continue;
          var p = prog[pk];
          if (p.mastered) masteredCount += 1;
          if ((p.wrongCount > 0 && !p.mastered) || (p.nextReview > 0 && p.nextReview <= now)) weakCount += 1;
        }
        var pct = poolCount > 0 ? Math.min(1, masteredCount / poolCount) : 0;
        var best = (scores.bestByMode && scores.bestByMode[def.id + ':' + state.mode]) || 0;

        var head = makeEl('div', 'game-card-head');
        head.appendChild(makeEl('span', 'game-card-icon', def.icon));
        var badgeText = weakCount > 0 ? ('待清 ' + weakCount) : def.dim;
        head.appendChild(makeEl('span', 'dim-badge' + (weakCount > 0 ? ' is-weak' : ''), badgeText));
        card.appendChild(head);

        card.appendChild(makeEl('h3', 'game-card-title', def.title));
        card.appendChild(makeEl('p', 'game-card-desc', def.desc));

        var bar = makeEl('div', 'mini-progress');
        var fill = makeEl('div', 'mini-progress-fill');
        fill.style.transform = 'scaleX(' + Math.max(0.04, pct).toFixed(3) + ')';
        bar.appendChild(fill);
        card.appendChild(bar);

        var meta = makeEl('div', 'game-card-meta');
        meta.appendChild(makeEl('span', '', '题库 ' + poolCount + ' · 已熟 ' + masteredCount));
        meta.appendChild(makeEl('span', '', '最高 ' + best));
        card.appendChild(meta);

        card.addEventListener('click', function () {
          AudioEngine.unlock();
          startSession({ gameId: def.id, mode: state.mode });
        });
        grid.appendChild(card);
      })(defs[i]);
    }

    var dot = document.getElementById('source-dot');
    dot.classList.remove('is-fallback', 'is-mem');
    if (status.mode === 'localStorage') dot.classList.add('is-fallback');
    if (status.mode === 'memory') dot.classList.add('is-mem');
    document.getElementById('source-text').textContent =
      status.label +
      ' ｜ 词 ' + status.counts.words +
      ' · 根 ' + status.counts.roots +
      ' · 音 ' + status.counts.phonics +
      ' · 句 ' + status.counts.syntax;
  }

  function stopCurrentSession() {
    if (!state.session) return;
    if (state.session.timerId) {
      clearInterval(state.session.timerId);
      state.session.timerId = null;
    }
    if (state.session.activeHandle && typeof state.session.activeHandle.unmount === 'function') {
      try {
        state.session.activeHandle.unmount();
      } catch (err) {}
    }
    state.session = null;
  }

  function updatePlayHud() {
    var s = state.session;
    if (!s) return;
    document.getElementById('hud-score').textContent = s.score + ' 分';
    var mult = Math.min(3, 1 + Math.floor(s.combo / 3) * 0.5);
    document.getElementById('hud-combo').textContent = s.combo > 1 ? (s.combo + '连 · ' + mult + 'x') : '1x';
    var timerEl = document.getElementById('hud-timer');
    var trackEl = document.getElementById('timer-track');
    var fillEl = document.getElementById('timer-fill');
    if (s.mode === 'rush') {
      timerEl.hidden = false;
      trackEl.hidden = false;
      timerEl.textContent = Math.max(0, Math.ceil(s.timeLeft)) + 's';
      timerEl.classList.toggle('is-timer-low', s.timeLeft <= 12);
      var ratio = s.totalTime > 0 ? clamp(s.timeLeft / s.totalTime, 0, 1) : 0;
      fillEl.style.transform = 'scaleX(' + ratio.toFixed(4) + ')';
    } else {
      timerEl.hidden = true;
      trackEl.hidden = true;
    }
  }

  function startSession(opts) {
    stopCurrentSession();
    var isMix = Boolean(opts.mix);
    var mode = opts.mode || state.mode;
    var onlyIds = Array.isArray(opts.onlyIds) ? opts.onlyIds : null;
    var gameId = isMix ? 'roots' : opts.gameId;
    var mixOrder = ['roots', 'phonics', 'syntax', 'synonyms'];
    var totalTime = mode === 'rush' ? (Number(state.settings.rushSeconds) || 75) : 0;

    state.lastLaunch = {
      gameId: opts.gameId,
      mix: isMix,
      mode: mode,
      onlyIds: onlyIds
    };

    var session = {
      gameId: gameId,
      isMix: isMix,
      mixOrder: mixOrder,
      mixIndex: 0,
      mode: mode,
      onlyIds: onlyIds,
      score: 0,
      combo: 0,
      maxCombo: 0,
      totalTime: totalTime,
      timeLeft: totalTime,
      timerId: null,
      tracker: new MasterySessionTracker(),
      activeHandle: null
    };
    state.session = session;
    showView('play');

    if (mode === 'rush') {
      session.timerId = setInterval(function () {
        if (!state.session) return;
        state.session.timeLeft -= 0.25;
        updatePlayHud();
        if (state.session.timeLeft <= 0) {
          finishSession();
        }
      }, 250);
    }

    mountActiveGame(gameId);
  }

  function mountActiveGame(gameId) {
    var s = state.session;
    if (!s) return;
    if (s.activeHandle && typeof s.activeHandle.unmount === 'function') {
      try { s.activeHandle.unmount(); } catch (err) {}
    }
    var def = GameRegistry.get(gameId);
    if (!def) return;
    s.gameId = gameId;

    var modeLabel = s.mode === 'zen' ? '禅意' : s.mode === 'rush' ? '竞速' : '弱点';
    document.getElementById('header-title').textContent = s.isMix ? ('无脑混刷 · ' + def.dim) : def.title;
    document.getElementById('header-subtitle').textContent = modeLabel + '模式 · 玩到全会';
    document.getElementById('hud-game-label').textContent = def.icon + ' ' + def.dim + ' · ' + modeLabel;

    var ipaBtn = document.getElementById('btn-ipa-fallback');
    ipaBtn.hidden = !def.supportsIpaFallback;
    ipaBtn.classList.toggle('is-active', Boolean(state.settings.ipaFallback));
    ipaBtn.setAttribute('aria-pressed', state.settings.ipaFallback ? 'true' : 'false');

    var stage = document.getElementById('game-stage');
    clearEl(stage);
    if (typeof root.scrollTo === 'function') {
      try { root.scrollTo(0, 0); } catch (err) {}
    }
    var api = {
      bank: StorageHub.getMergedBank(),
      progressMap: StorageHub.getAllProgress(),
      mode: s.mode,
      isMixSlice: s.isMix,
      onlyIds: s.onlyIds,
      tracker: s.tracker,
      addScore: function (pts, bumpCombo) {
        if (bumpCombo) {
          s.combo += 1;
          if (s.combo > s.maxCombo) s.maxCombo = s.combo;
        }
        var mult = Math.min(3, 1 + Math.floor(s.combo / 3) * 0.5);
        s.score += Math.round(pts * mult);
        updatePlayHud();
      },
      breakCombo: function () {
        s.combo = 0;
        updatePlayHud();
      },
      getCombo: function () {
        return s.combo;
      },
      addTimeBonus: function (sec) {
        if (s.mode === 'rush') {
          s.timeLeft = Math.min(s.totalTime + 15, s.timeLeft + sec);
          updatePlayHud();
        }
      },
      setProgress: function (cur, total) {
        document.getElementById('hud-progress').textContent = cur + '/' + total;
      },
      setRequeueBadge: function (show) {
        document.getElementById('hud-requeue').hidden = !show;
      },
      getIpaFallback: function () {
        return Boolean(state.settings.ipaFallback);
      },
      getSyntaxRoles: function () {
        return state.settings.syntaxRoles !== false;
      },
      onSliceDone: function () {
        s.mixIndex += 1;
        if (s.mixIndex >= s.mixOrder.length) {
          if (s.mode === 'rush' && s.timeLeft > 0) {
            s.mixIndex = 0;
            mountActiveGame(s.mixOrder[0]);
          } else {
            finishSession();
          }
        } else {
          mountActiveGame(s.mixOrder[s.mixIndex]);
        }
      },
      onComplete: function () {
        finishSession();
      }
    };

    updatePlayHud();
    s.activeHandle = def.mount(stage, api);
  }

  function finishSession() {
    var s = state.session;
    if (!s) return;
    var summary = s.tracker.getSummary();
    var outcomes = s.tracker.getOutcomes();
    var weakList = s.tracker.getWeakList();
    var scoreKey = (s.isMix ? 'mix' : s.gameId) + ':' + s.mode;
    var scoreRes = StorageHub.recordScore(scoreKey, s.score, s.maxCombo);
    state.lastOutcomes = outcomes;

    stopCurrentSession();
    AudioEngine.playSfx('clear');
    showView('result');

    document.getElementById('header-title').textContent = '本局结算';
    document.getElementById('header-subtitle').textContent = '复盘薄弱项 · 一键闭环';

    var grade = 'B';
    if (summary.accuracy >= 95 && s.maxCombo >= 5) grade = 'S+';
    else if (summary.accuracy >= 85) grade = 'S';
    else if (summary.accuracy >= 70) grade = 'A';

    document.getElementById('res-grade').textContent = grade;
    document.getElementById('res-title').textContent = weakList.length === 0 ? '全部一次拿下！太稳了' : '薄弱项已锁定，再刷一轮彻底焊死';
    document.getElementById('res-record').hidden = !scoreRes.isNewRecord;
    document.getElementById('res-score').textContent = String(s.score);
    document.getElementById('res-combo').textContent = s.maxCombo + 'x';
    document.getElementById('res-mastered').textContent = summary.mastered + '/' + summary.total;
    document.getElementById('res-acc').textContent = summary.accuracy + '%';

    var weakEl = document.getElementById('res-weak-list');
    clearEl(weakEl);
    document.getElementById('res-weak-count').textContent = weakList.length + ' 项待巩固';
    if (weakList.length === 0) {
      weakEl.appendChild(makeEl('li', 'weak-item', '🎉 本局零错题，可直接切换竞速模式或进入下一维度！'));
    } else {
      for (var i = 0; i < weakList.length; i += 1) {
        (function (item) {
          var li = makeEl('li', 'weak-item');
          var body = makeEl('div', 'weak-item-body');
          var titleRow = makeEl('div', 'weak-item-word', item.label);
          if (item.ipa) titleRow.appendChild(makeEl('span', 'weak-item-ipa', item.ipa));
          body.appendChild(titleRow);
          body.appendChild(makeEl('div', 'weak-item-tip', '口诀：' + (item.mnemonic || '多听多练')));
          li.appendChild(body);
          li.appendChild(makeEl('span', 'weak-count-pill', '错 ' + item.wrongCount + ' 次'));
          var spBtn = makeEl('button', 'icon-btn', '🔊');
          spBtn.type = 'button';
          spBtn.setAttribute('aria-label', '朗读 ' + item.label);
          spBtn.addEventListener('click', function () {
            AudioEngine.speak(item.wordKey || item.label.split('—')[0]);
          });
          li.appendChild(spBtn);
          weakEl.appendChild(li);
        })(weakList[i]);
      }
    }

    var retryBtn = document.getElementById('btn-retry-weak');
    retryBtn.hidden = weakList.length === 0;

    var writeBtn = document.getElementById('btn-write-srs');
    var srsDesc = document.getElementById('res-srs-desc');
    writeBtn.disabled = outcomes.length === 0;
    writeBtn.textContent = '📥 回写 SRS 评分 (' + outcomes.length + ' 项)';
    var st = StorageHub.getStatus();
    srsDesc.textContent = st.hostName
      ? ('检测到同源主 App 库「' + st.hostName + '」，回写将同步更新本地进度并无损合并宿主 SRS 字段。')
      : ('当前将回写至「' + st.label + '」，按 SM-2 规则刷新下次复习间隔。');

    if (state.settings.autoWriteSrs && outcomes.length > 0) {
      handleWriteSrs();
    }
  }

  function handleWriteSrs() {
    var writeBtn = document.getElementById('btn-write-srs');
    var srsDesc = document.getElementById('res-srs-desc');
    writeBtn.disabled = true;
    StorageHub.applySrsWriteback(state.lastOutcomes).then(function (res) {
      AudioEngine.playSfx('bonus');
      writeBtn.textContent = '✓ 已回写 SRS';
      srsDesc.textContent = '已回写本地 ' + res.localWritten + ' 条记录' + (res.hostWritten > 0 ? ('，并同步更新宿主主 App ' + res.hostWritten + ' 条。') : '。');
    });
  }

  /* ------------------------------------------------------------------------
   * 原生 <dialog> 管理 + iOS 16 closedby="any" 轻点外部关闭降级
   * ------------------------------------------------------------------------ */
  function openDialog(id) {
    var dlg = document.getElementById(id);
    if (!dlg) return;
    if (typeof dlg.showModal === 'function') {
      if (!dlg.open) dlg.showModal();
    } else {
      dlg.setAttribute('open', 'open');
    }
  }

  function closeDialog(id) {
    var dlg = document.getElementById(id);
    if (!dlg) return;
    if (typeof dlg.close === 'function') {
      if (dlg.open) dlg.close();
    } else {
      dlg.removeAttribute('open');
    }
  }

  function setupDialogFallbacks() {
    if (!('closedBy' in root.HTMLDialogElement.prototype)) {
      var outside = function (ev, dialog) {
        var r = dialog.getBoundingClientRect();
        return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
      };
      var dialogs = document.querySelectorAll('dialog[closedby="any"]');
      for (var i = 0; i < dialogs.length; i += 1) {
        (function (dialog) {
          var pressedOutside = false;
          dialog.addEventListener('pointerdown', function (ev) {
            pressedOutside = outside(ev, dialog);
          });
          dialog.addEventListener('pointerup', function (ev) {
            if (pressedOutside && outside(ev, dialog)) dialog.close();
            pressedOutside = false;
          });
        })(dialogs[i]);
      }
    }
  }

  function renderCodex(tab) {
    state.codexTab = tab || state.codexTab || 'roots';
    var btns = document.querySelectorAll('[data-codex-tab]');
    for (var i = 0; i < btns.length; i += 1) {
      btns[i].classList.toggle('is-active', btns[i].getAttribute('data-codex-tab') === state.codexTab);
    }
    var list = document.getElementById('codex-list');
    clearEl(list);
    var bank = StorageHub.getMergedBank();
    var prog = StorageHub.getAllProgress();

    if (state.codexTab === 'roots') {
      for (var r = 0; r < bank.roots.length; r += 1) {
        (function (item) {
          var lit = StorageHub.isRootLit(item.id);
          var row = makeEl('div', 'codex-item' + (lit ? ' is-lit' : ''));
          var body = makeEl('div', 'weak-item-body');
          body.appendChild(makeEl('div', 'weak-item-word', (lit ? '✨ ' : '🔒 ') + item.targetWord + '  ' + item.ipa));
          body.appendChild(makeEl('div', 'weak-item-tip', item.prefix + ' + ' + item.root + ' + ' + item.suffix + ' ｜ ' + item.zh));
          body.appendChild(makeEl('div', 'weak-item-tip', '口诀：' + item.mnemonic));
          row.appendChild(body);
          var sp = makeEl('button', 'icon-btn', '🔊');
          sp.type = 'button';
          sp.setAttribute('aria-label', '朗读 ' + item.targetWord);
          sp.addEventListener('click', function () { AudioEngine.speak(item.targetWord); });
          row.appendChild(sp);
          list.appendChild(row);
        })(bank.roots[r]);
      }
    } else if (state.codexTab === 'words') {
      for (var w = 0; w < bank.words.length; w += 1) {
        (function (item) {
          var p = prog['word:' + item.word.toLowerCase()];
          var row = makeEl('div', 'codex-item' + (p && p.mastered ? ' is-lit' : ''));
          var body = makeEl('div', 'weak-item-body');
          body.appendChild(makeEl('div', 'weak-item-word', item.word + '  ' + item.ipa + '  (' + item.zh + ')'));
          body.appendChild(makeEl('div', 'weak-item-tip', '同义：' + (item.synonym || '-') + ' ｜ 口诀：' + item.mnemonic));
          row.appendChild(body);
          var sp = makeEl('button', 'icon-btn', '🔊');
          sp.type = 'button';
          sp.setAttribute('aria-label', '朗读 ' + item.word);
          sp.addEventListener('click', function () { AudioEngine.speak(item.word); });
          row.appendChild(sp);
          list.appendChild(row);
        })(bank.words[w]);
      }
    } else if (state.codexTab === 'phonics') {
      for (var ph = 0; ph < bank.phonics.length; ph += 1) {
        (function (item) {
          var row = makeEl('div', 'codex-item');
          var body = makeEl('div', 'weak-item-body');
          body.appendChild(makeEl('div', 'weak-item-word', item.phonemeLabel + '：' + item.wordA.word + ' / ' + item.wordB.word));
          body.appendChild(makeEl('div', 'weak-item-tip', item.wordA.ipa + ' · ' + item.wordB.ipa + ' ｜ ' + item.mnemonic));
          row.appendChild(body);
          var sp = makeEl('button', 'icon-btn', '🔊');
          sp.type = 'button';
          sp.setAttribute('aria-label', '朗读 ' + item.wordA.word + ' 和 ' + item.wordB.word);
          sp.addEventListener('click', function () { AudioEngine.speak(item.wordA.word + ', ' + item.wordB.word); });
          row.appendChild(sp);
          list.appendChild(row);
        })(bank.phonics[ph]);
      }
    } else {
      for (var s = 0; s < bank.syntax.length; s += 1) {
        (function (item) {
          var row = makeEl('div', 'codex-item');
          var body = makeEl('div', 'weak-item-body');
          body.appendChild(makeEl('div', 'weak-item-word', item.grammarTag + ' · Band ' + item.band));
          body.appendChild(makeEl('div', 'weak-item-tip', item.fullSentence));
          body.appendChild(makeEl('div', 'weak-item-tip', '口诀：' + item.mnemonic));
          row.appendChild(body);
          var sp = makeEl('button', 'icon-btn', '🔊');
          sp.type = 'button';
          sp.setAttribute('aria-label', '朗读例句');
          sp.addEventListener('click', function () { AudioEngine.speak(item.fullSentence); });
          row.appendChild(sp);
          list.appendChild(row);
        })(bank.syntax[s]);
      }
    }
  }

  function syncSettingsUi() {
    var s = state.settings;
    var setToggle = function (id, on) {
      var el = document.getElementById(id);
      if (!el) return;
      el.classList.toggle('is-on', Boolean(on));
      el.textContent = on ? '已开启' : '已关闭';
    };
    setToggle('set-sfx', s.sfxEnabled);
    setToggle('set-tts', s.ttsEnabled);
    setToggle('set-ipa-fallback', s.ipaFallback);
    setToggle('set-syntax-roles', s.syntaxRoles);
    setToggle('set-auto-srs', s.autoWriteSrs);
    document.getElementById('set-rate').value = String(Number(s.rate) === 0.7 ? 0.7 : 1);
    document.getElementById('set-rush-sec').value = String(s.rushSeconds || 75);
    document.getElementById('set-theme').value = s.theme || 'auto';
  }

  function goHome() {
    stopCurrentSession();
    AudioEngine.stopSpeech();
    showView('hub');
    renderHub();
  }

  function bindGlobalEvents() {
    document.addEventListener('pointerdown', function () {
      AudioEngine.unlock();
    }, { once: true });

    document.getElementById('btn-back').addEventListener('click', goHome);
    document.getElementById('btn-result-home').addEventListener('click', goHome);

    document.getElementById('btn-mute').addEventListener('click', function () {
      state.settings.muted = !state.settings.muted;
      AudioEngine.configure(state.settings);
      StorageHub.saveSettings({ muted: state.settings.muted });
      renderHeaderState();
    });

    document.getElementById('btn-rate').addEventListener('click', function () {
      state.settings.rate = Number(state.settings.rate) === 0.7 ? 1.0 : 0.7;
      AudioEngine.configure(state.settings);
      StorageHub.saveSettings({ rate: state.settings.rate });
      renderHeaderState();
      syncSettingsUi();
    });

    document.getElementById('btn-codex').addEventListener('click', function () {
      renderCodex(state.codexTab);
      openDialog('dialog-codex');
    });

    document.getElementById('btn-settings').addEventListener('click', function () {
      syncSettingsUi();
      openDialog('dialog-settings');
    });

    document.getElementById('btn-quick-import').addEventListener('click', function () {
      syncSettingsUi();
      openDialog('dialog-settings');
    });

    document.getElementById('btn-help').addEventListener('click', function () {
      openDialog('dialog-help');
    });

    var closeBtns = document.querySelectorAll('[data-close-dialog]');
    for (var i = 0; i < closeBtns.length; i += 1) {
      (function (btn) {
        btn.addEventListener('click', function () {
          closeDialog(btn.getAttribute('data-close-dialog'));
        });
      })(closeBtns[i]);
    }

    var modeBtns = document.querySelectorAll('.mode-btn');
    for (var mi = 0; mi < modeBtns.length; mi += 1) {
      (function (btn) {
        btn.addEventListener('click', function () {
          state.mode = btn.getAttribute('data-mode');
          AudioEngine.playSfx('tap');
          renderHub();
        });
      })(modeBtns[mi]);
    }

    document.getElementById('btn-start-mix').addEventListener('click', function () {
      AudioEngine.unlock();
      startSession({ mix: true, mode: state.mode });
    });

    document.getElementById('btn-ribbon-speak').addEventListener('click', function () {
      if (currentRibbonSpeech) AudioEngine.speak(currentRibbonSpeech);
    });

    document.getElementById('btn-hint').addEventListener('click', function () {
      if (state.session && state.session.activeHandle && typeof state.session.activeHandle.hint === 'function') {
        state.session.activeHandle.hint();
      }
    });

    document.getElementById('btn-ipa-fallback').addEventListener('click', function () {
      state.settings.ipaFallback = !state.settings.ipaFallback;
      StorageHub.saveSettings({ ipaFallback: state.settings.ipaFallback });
      var btn = document.getElementById('btn-ipa-fallback');
      btn.classList.toggle('is-active', Boolean(state.settings.ipaFallback));
      btn.setAttribute('aria-pressed', state.settings.ipaFallback ? 'true' : 'false');
      syncSettingsUi();
      if (state.session && state.session.activeHandle && typeof state.session.activeHandle.onIpaFallbackChange === 'function') {
        state.session.activeHandle.onIpaFallbackChange(state.settings.ipaFallback);
      }
    });

    document.getElementById('btn-write-srs').addEventListener('click', handleWriteSrs);

    document.getElementById('btn-retry-weak').addEventListener('click', function () {
      var weakIds = state.lastOutcomes
        .filter(function (o) { return o.wrongCount > 0; })
        .map(function (o) { return o.progressId; });
      if (weakIds.length === 0 || !state.lastLaunch) {
        goHome();
        return;
      }
      startSession({
        gameId: state.lastLaunch.gameId,
        mix: state.lastLaunch.mix,
        mode: 'weakness',
        onlyIds: weakIds
      });
    });

    document.getElementById('btn-play-again').addEventListener('click', function () {
      if (!state.lastLaunch) {
        goHome();
        return;
      }
      startSession({
        gameId: state.lastLaunch.gameId,
        mix: state.lastLaunch.mix,
        mode: state.lastLaunch.mode
      });
    });

    var codexTabs = document.querySelectorAll('[data-codex-tab]');
    for (var ct = 0; ct < codexTabs.length; ct += 1) {
      (function (btn) {
        btn.addEventListener('click', function () {
          renderCodex(btn.getAttribute('data-codex-tab'));
        });
      })(codexTabs[ct]);
    }

    var bindToggle = function (id, key) {
      document.getElementById(id).addEventListener('click', function () {
        state.settings[key] = !state.settings[key];
        AudioEngine.configure(state.settings);
        StorageHub.saveSettings(cloneShallow(state.settings));
        syncSettingsUi();
        renderHeaderState();
      });
    };
    bindToggle('set-sfx', 'sfxEnabled');
    bindToggle('set-tts', 'ttsEnabled');
    bindToggle('set-ipa-fallback', 'ipaFallback');
    bindToggle('set-syntax-roles', 'syntaxRoles');
    bindToggle('set-auto-srs', 'autoWriteSrs');

    document.getElementById('set-rate').addEventListener('change', function (ev) {
      state.settings.rate = Number(ev.target.value) === 0.7 ? 0.7 : 1.0;
      AudioEngine.configure(state.settings);
      StorageHub.saveSettings({ rate: state.settings.rate });
      renderHeaderState();
    });

    document.getElementById('set-rush-sec').addEventListener('change', function (ev) {
      var val = Number(ev.target.value);
      state.settings.rushSeconds = val === 60 || val === 90 ? val : 75;
      StorageHub.saveSettings({ rushSeconds: state.settings.rushSeconds });
      renderHeaderState();
    });

    document.getElementById('set-theme').addEventListener('change', function (ev) {
      state.settings.theme = ev.target.value;
      applyTheme(state.settings.theme);
      StorageHub.saveSettings({ theme: state.settings.theme });
    });

    document.getElementById('import-file-input').addEventListener('change', function (ev) {
      var file = ev.target.files && ev.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        document.getElementById('import-textarea').value = String(reader.result || '');
      };
      reader.readAsText(file, 'utf-8');
    });

    document.getElementById('btn-apply-import').addEventListener('click', function () {
      var raw = document.getElementById('import-textarea').value;
      var statusEl = document.getElementById('import-status');
      var res = Data.validateImportJSON(raw);
      statusEl.hidden = false;
      statusEl.classList.remove('is-ok', 'is-err');
      if (!res.ok) {
        statusEl.classList.add('is-err');
        statusEl.textContent = res.error;
        return;
      }
      StorageHub.saveCustomBank(res.data).then(function () {
        statusEl.classList.add('is-ok');
        statusEl.textContent =
          '导入成功：词 ' + res.counts.words +
          ' · 根 ' + res.counts.roots +
          ' · 音 ' + res.counts.phonics +
          ' · 句 ' + res.counts.syntax +
          (res.warnings.length > 0 ? ('（已跳过 ' + res.warnings.length + ' 条异常项）') : '');
        renderHub();
      });
    });

    document.getElementById('btn-clear-import').addEventListener('click', function () {
      StorageHub.clearCustomBank().then(function () {
        var statusEl = document.getElementById('import-status');
        statusEl.hidden = false;
        statusEl.classList.remove('is-err');
        statusEl.classList.add('is-ok');
        statusEl.textContent = '已清空自定义导入题库，恢复内置种子库。';
        renderHub();
      });
    });

    document.getElementById('btn-export-progress').addEventListener('click', function () {
      try {
        var blob = new Blob([JSON.stringify(StorageHub.exportSnapshot(), null, 2)], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'ielts-games-progress.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () {
          URL.revokeObjectURL(url);
        }, 500);
      } catch (err) {
        var statusEl = document.getElementById('import-status');
        statusEl.hidden = false;
        statusEl.classList.add('is-err');
        statusEl.textContent = '当前环境不支持文件下载导出。';
      }
    });
  }

  function bootstrap() {
    setupDialogFallbacks();
    bindGlobalEvents();
    try {
      if (root.navigator && root.navigator.serviceWorker && typeof root.navigator.serviceWorker.getRegistrations === 'function') {
        root.navigator.serviceWorker.getRegistrations().then(function (regs) {
          for (var i = 0; i < regs.length; i += 1) {
            if (regs[i] && typeof regs[i].update === 'function') regs[i].update();
          }
        }).catch(function () {});
      }
    } catch (err) {}
    StorageHub.init().then(function () {
      state.settings = StorageHub.getSettings();
      applyTheme(state.settings.theme);
      AudioEngine.configure(state.settings);
      renderHeaderState();
      syncSettingsUi();
      showView('hub');
      renderHub();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }

  root.IELTSGamesApp = {
    version: '1.0.0',
    GameRegistry: GameRegistry,
    StorageHub: StorageHub,
    AudioEngine: AudioEngine,
    QuestionScheduler: QuestionScheduler,
    PointerDragHelper: PointerDragHelper,
    MasterySessionTracker: MasterySessionTracker,
    computeSm2: computeSm2,
    startSession: startSession,
    goHome: goHome
  };
})(window);
