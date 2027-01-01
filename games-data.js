/* ==========================================================================
 * games-data.js — 雅思四维复习小游戏中心 种子题库与同源数据适配器
 * 约束：严格 ES2020，零外部依赖，所有口诀 <= 15 字符
 * ========================================================================== */
(function (root) {
  'use strict';

  var SCHEMA_VERSION = 1;
  var LOCAL_DB_NAME = 'ielts_four_dim_games_db';
  var LOCAL_DB_VERSION = 1;

  var HOST_DB_CANDIDATES = [
    'ielts_offline_pwa_db',
    'ielts_app_db',
    'IeltsMasterDB',
    'ielts_vocab_db',
    'ielts-vocab-db',
    'IELTS_DB',
    'ielts_study_db'
  ];

  var HOST_STORE_CANDIDATES = {
    words: ['words', 'vocab', 'vocabulary', 'lexicon', 'wordList'],
    srs: ['srs', 'review', 'reviews', 'cards', 'progress', 'study_records'],
    mistakes: ['mistakes', 'wrong_words', 'errors', 'weak_words', 'wrongBook']
  };

  var FIELD_MAPPING = {
    word: ['word', 'term', 'headword', 'en', 'text'],
    zh: ['zh', 'meaning', 'definition', 'cn', 'translation', 'gloss'],
    ipa: ['ipa', 'phonetic', 'pronunciation', 'ukIpa'],
    pos: ['pos', 'partOfSpeech', 'type'],
    synonym: ['synonym', 'syn', 'paraphrase'],
    synonyms: ['synonyms', 'paraphrases', 'syns'],
    collocation: ['collocation', 'phrase', 'col'],
    collocations: ['collocations', 'phrases'],
    mnemonic: ['mnemonic', 'tip', 'note', 'hint'],
    example: ['example', 'sentence', 'ctx'],
    band: ['band', 'level', 'difficulty'],
    nextReview: ['nextReview', 'dueAt', 'next_review', 'nextReviewAt', 'due'],
    easeFactor: ['easeFactor', 'ease', 'ef', 'ease_factor'],
    interval: ['interval', 'intervalDays', 'interval_days'],
    repetitions: ['repetitions', 'reps', 'reviewCount'],
    wrongCount: ['wrongCount', 'mistakes', 'errors', 'wrong_count', 'lapses'],
    learnedToday: ['learnedToday', 'learned_today', 'studiedToday'],
    lastStudiedAt: ['lastStudiedAt', 'last_studied_at', 'lastReviewedAt', 'lastReview', 'updatedAt']
  };

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function pickFirst(obj, keys, fallback) {
    if (!obj || typeof obj !== 'object') return fallback;
    for (var i = 0; i < keys.length; i += 1) {
      var k = keys[i];
      if (hasOwn(obj, k) && obj[k] !== undefined && obj[k] !== null && obj[k] !== '') {
        return obj[k];
      }
    }
    return fallback;
  }

  function clampMnemonic(str, maxLen) {
    var limit = typeof maxLen === 'number' ? maxLen : 15;
    var s = String(str || '').replace(/\s+/g, ' ').trim();
    if (s.length <= limit) return s;
    return s.slice(0, limit);
  }

  function toTimestamp(val) {
    if (typeof val === 'number' && isFinite(val)) return val;
    if (typeof val === 'string') {
      var num = Number(val);
      if (isFinite(num) && val.trim() !== '') return num;
      var parsed = Date.parse(val);
      if (isFinite(parsed)) return parsed;
    }
    return 0;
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

  /* ------------------------------------------------------------------------
   * 1. 48 个高频雅思学术词与同义替换组 (Band 6.5–8.5)
   *    每条 mnemonic 严格 <= 15 字符
   * ------------------------------------------------------------------------ */
  var SEED_WORDS = [
    {
      id: 'w-alleviate',
      word: 'alleviate',
      ipa: '/əˈliːvieɪt/',
      pos: 'v.',
      zh: '缓解，减轻',
      synonym: 'ease / relieve',
      synonyms: ['ease', 'relieve', 'mitigate', 'lessen'],
      collocation: 'alleviate poverty',
      band: 7.5,
      mnemonic: 'a+levi(轻)→变轻→缓解',
      example: 'New transit links can alleviate urban congestion.'
    },
    {
      id: 'w-mitigate',
      word: 'mitigate',
      ipa: '/ˈmɪtɪɡeɪt/',
      pos: 'v.',
      zh: '缓和，减弱危害',
      synonym: 'lessen / soften',
      synonyms: ['lessen', 'soften', 'alleviate', 'reduce'],
      collocation: 'mitigate climate risk',
      band: 8.0,
      mnemonic: 'miti温和→压下灾害势头',
      example: 'Wetlands help mitigate severe coastal flooding.'
    },
    {
      id: 'w-ubiquitous',
      word: 'ubiquitous',
      ipa: '/juːˈbɪkwɪtəs/',
      pos: 'adj.',
      zh: '无处不在的',
      synonym: 'omnipresent',
      synonyms: ['omnipresent', 'pervasive', 'widespread'],
      collocation: 'ubiquitous smartphones',
      band: 8.0,
      mnemonic: 'ubi(到处)→无所不在',
      example: 'Digital payments have become ubiquitous in cities.'
    },
    {
      id: 'w-exacerbate',
      word: 'exacerbate',
      ipa: '/ɪɡˈzæsəbeɪt/',
      pos: 'v.',
      zh: '恶化，加剧',
      synonym: 'worsen / aggravate',
      synonyms: ['worsen', 'aggravate', 'intensify'],
      collocation: 'exacerbate the crisis',
      band: 8.0,
      mnemonic: 'ex+acerb酸→雪上加霜',
      example: 'Short-term cuts may exacerbate inequality.'
    },
    {
      id: 'w-deteriorate',
      word: 'deteriorate',
      ipa: '/dɪˈtɪəriəreɪt/',
      pos: 'v.',
      zh: '变坏，退化',
      synonym: 'decline / worsen',
      synonyms: ['decline', 'worsen', 'degrade'],
      collocation: 'deteriorate rapidly',
      band: 7.5,
      mnemonic: 'de向下→越滑越差',
      example: 'Air quality tends to deteriorate in winter.'
    },
    {
      id: 'w-proliferate',
      word: 'proliferate',
      ipa: '/prəˈlɪfəreɪt/',
      pos: 'v.',
      zh: '激增，迅速扩散',
      synonym: 'multiply / mushroom',
      synonyms: ['multiply', 'mushroom', 'surge'],
      collocation: 'startups proliferate',
      band: 8.0,
      mnemonic: 'pro+lifer生→疯长',
      example: 'Online learning platforms continue to proliferate.'
    },
    {
      id: 'w-fluctuate',
      word: 'fluctuate',
      ipa: '/ˈflʌktʃueɪt/',
      pos: 'v.',
      zh: '波动，起伏不定',
      synonym: 'vary / oscillate',
      synonyms: ['vary', 'oscillate', 'shift'],
      collocation: 'fluctuate sharply',
      band: 7.0,
      mnemonic: 'fluct(波浪)→像海浪起伏',
      example: 'Energy prices fluctuate throughout the year.'
    },
    {
      id: 'w-substantiate',
      word: 'substantiate',
      ipa: '/səbˈstænʃieɪt/',
      pos: 'v.',
      zh: '证实，用证据支持',
      synonym: 'verify / validate',
      synonyms: ['verify', 'validate', 'confirm'],
      collocation: 'substantiate a claim',
      band: 8.0,
      mnemonic: 'sub+stant站→站得住',
      example: 'Data is needed to substantiate this theory.'
    },
    {
      id: 'w-corroborate',
      word: 'corroborate',
      ipa: '/kəˈrɒbəreɪt/',
      pos: 'v.',
      zh: '佐证，相互印证',
      synonym: 'confirm / back up',
      synonyms: ['confirm', 'verify', 'support'],
      collocation: 'corroborate findings',
      band: 8.5,
      mnemonic: 'cor+robor强→交叉证',
      example: 'Independent tests corroborate the lab report.'
    },
    {
      id: 'w-ambiguous',
      word: 'ambiguous',
      ipa: '/æmˈbɪɡjuəs/',
      pos: 'adj.',
      zh: '模棱两可的',
      synonym: 'vague / unclear',
      synonyms: ['vague', 'unclear', 'obscure'],
      collocation: 'ambiguous wording',
      band: 7.5,
      mnemonic: 'ambi(两面)→左右都能解',
      example: 'The policy leaves several ambiguous clauses.'
    },
    {
      id: 'w-pragmatic',
      word: 'pragmatic',
      ipa: '/præɡˈmætɪk/',
      pos: 'adj.',
      zh: '务实的，重实效的',
      synonym: 'practical / realistic',
      synonyms: ['practical', 'realistic', 'sensible'],
      collocation: 'a pragmatic approach',
      band: 7.5,
      mnemonic: 'pragma(实事)→只看实效',
      example: 'Cities need a pragmatic housing strategy.'
    },
    {
      id: 'w-viable',
      word: 'viable',
      ipa: '/ˈvaɪəbl/',
      pos: 'adj.',
      zh: '可行的，能存活的',
      synonym: 'feasible / workable',
      synonyms: ['feasible', 'workable', 'practical'],
      collocation: 'a viable alternative',
      band: 7.5,
      mnemonic: 'vi(生命)→能活下去=可行',
      example: 'Solar storage is now a viable option.'
    },
    {
      id: 'w-resilient',
      word: 'resilient',
      ipa: '/rɪˈzɪliənt/',
      pos: 'adj.',
      zh: '有韧性的，能恢复的',
      synonym: 'adaptable / tough',
      synonyms: ['adaptable', 'tough', 'flexible'],
      collocation: 'resilient supply chain',
      band: 7.5,
      mnemonic: 're回+sil跳→弹回原状',
      example: 'Diverse economies prove more resilient.'
    },
    {
      id: 'w-discrepancy',
      word: 'discrepancy',
      ipa: '/dɪˈskrepənsi/',
      pos: 'n.',
      zh: '差异，不一致',
      synonym: 'gap / mismatch',
      synonyms: ['gap', 'mismatch', 'inconsistency'],
      collocation: 'a wide discrepancy',
      band: 8.0,
      mnemonic: 'dis+crep裂→对不上',
      example: 'Inspectors noted a discrepancy in records.'
    },
    {
      id: 'w-catalyst',
      word: 'catalyst',
      ipa: '/ˈkætəlɪst/',
      pos: 'n.',
      zh: '催化剂，诱因',
      synonym: 'trigger / spark',
      synonyms: ['trigger', 'spark', 'stimulus'],
      collocation: 'a catalyst for change',
      band: 7.5,
      mnemonic: 'cata+lys→加速催化',
      example: 'The grant acted as a catalyst for reform.'
    },
    {
      id: 'w-incentive',
      word: 'incentive',
      ipa: '/ɪnˈsentɪv/',
      pos: 'n.',
      zh: '激励，诱因',
      synonym: 'motivation / stimulus',
      synonyms: ['motivation', 'stimulus', 'spur'],
      collocation: 'financial incentive',
      band: 7.0,
      mnemonic: 'in+cent唱→吹哨鼓劲',
      example: 'Tax breaks provide a strong incentive.'
    },
    {
      id: 'w-prevalent',
      word: 'prevalent',
      ipa: '/ˈprevələnt/',
      pos: 'adj.',
      zh: '普遍的，盛行的',
      synonym: 'widespread / common',
      synonyms: ['widespread', 'common', 'pervasive'],
      collocation: 'increasingly prevalent',
      band: 7.5,
      mnemonic: 'pre前+val强→占主流',
      example: 'Remote work is prevalent in tech firms.'
    },
    {
      id: 'w-detrimental',
      word: 'detrimental',
      ipa: '/ˌdetrɪˈmentl/',
      pos: 'adj.',
      zh: '有害的，不利的',
      synonym: 'harmful / damaging',
      synonyms: ['harmful', 'damaging', 'adverse'],
      collocation: 'detrimental to health',
      band: 7.5,
      mnemonic: 'de+tri磨损→有害',
      example: 'Chronic stress is detrimental to memory.'
    },
    {
      id: 'w-stringent',
      word: 'stringent',
      ipa: '/ˈstrɪndʒənt/',
      pos: 'adj.',
      zh: '严格的，严厉的',
      synonym: 'strict / rigorous',
      synonyms: ['strict', 'rigorous', 'tough'],
      collocation: 'stringent regulations',
      band: 8.0,
      mnemonic: 'string拉紧→勒极严',
      example: 'Factories face stringent emission limits.'
    },
    {
      id: 'w-unprecedented',
      word: 'unprecedented',
      ipa: '/ʌnˈpresɪdentɪd/',
      pos: 'adj.',
      zh: '史无前例的',
      synonym: 'unparalleled / novel',
      synonyms: ['unparalleled', 'unmatched', 'novel'],
      collocation: 'unprecedented growth',
      band: 7.5,
      mnemonic: 'un+precede→无先例',
      example: 'The city recorded unprecedented rainfall.'
    },
    {
      id: 'w-allocate',
      word: 'allocate',
      ipa: '/ˈæləkeɪt/',
      pos: 'v.',
      zh: '分配，拨给',
      synonym: 'assign / distribute',
      synonyms: ['assign', 'distribute', 'allot'],
      collocation: 'allocate resources',
      band: 7.0,
      mnemonic: 'al+loc(位置)→各归其位',
      example: 'Councils must allocate funds fairly.'
    },
    {
      id: 'w-consolidate',
      word: 'consolidate',
      ipa: '/kənˈsɒlɪdeɪt/',
      pos: 'v.',
      zh: '巩固，合并',
      synonym: 'strengthen / merge',
      synonyms: ['strengthen', 'merge', 'reinforce'],
      collocation: 'consolidate knowledge',
      band: 7.5,
      mnemonic: 'con+solid固→变结实',
      example: 'Short games consolidate daily vocabulary.'
    },
    {
      id: 'w-undermine',
      word: 'undermine',
      ipa: '/ˌʌndəˈmaɪn/',
      pos: 'v.',
      zh: '暗中削弱，破坏',
      synonym: 'weaken / erode',
      synonyms: ['weaken', 'erode', 'subvert'],
      collocation: 'undermine public trust',
      band: 7.5,
      mnemonic: 'under+mine→掏空根',
      example: 'False headlines undermine public trust.'
    },
    {
      id: 'w-scrutinize',
      word: 'scrutinize',
      ipa: '/ˈskruːtənaɪz/',
      pos: 'v.',
      zh: '仔细审查，细看',
      synonym: 'examine / inspect',
      synonyms: ['examine', 'inspect', 'audit'],
      collocation: 'scrutinize the data',
      band: 8.0,
      mnemonic: 'scrut(挑拣)→拿放大镜挑',
      example: 'Reviewers scrutinize every statistic.'
    },
    {
      id: 'w-implement',
      word: 'implement',
      ipa: '/ˈɪmplɪment/',
      pos: 'v.',
      zh: '实施，执行',
      synonym: 'execute / enforce',
      synonyms: ['execute', 'enforce', 'apply'],
      collocation: 'implement a policy',
      band: 7.0,
      mnemonic: 'im+ple填满→去落实',
      example: 'Schools will implement the new syllabus.'
    },
    {
      id: 'w-curb',
      word: 'curb',
      ipa: '/kɜːb/',
      pos: 'v.',
      zh: '遏制，控制',
      synonym: 'restrain / limit',
      synonyms: ['restrain', 'limit', 'contain'],
      collocation: 'curb carbon emissions',
      band: 7.5,
      mnemonic: 'curb马勒/路沿→勒住狂奔',
      example: 'Fees help curb excessive plastic waste.'
    },
    {
      id: 'w-bolster',
      word: 'bolster',
      ipa: '/ˈbəʊlstə/',
      pos: 'v.',
      zh: '支撑，加强',
      synonym: 'boost / reinforce',
      synonyms: ['boost', 'reinforce', 'support'],
      collocation: 'bolster confidence',
      band: 8.0,
      mnemonic: 'bolster长枕→背后垫硬撑',
      example: 'Tourism helped bolster local income.'
    },
    {
      id: 'w-culminate',
      word: 'culminate',
      ipa: '/ˈkʌlmɪneɪt/',
      pos: 'v.',
      zh: '达到顶点，最终导致',
      synonym: 'peak / conclude',
      synonyms: ['peak', 'conclude', 'climax'],
      collocation: 'culminate in success',
      band: 8.0,
      mnemonic: 'culmin(山顶)→登顶收官',
      example: 'Years of research culminated in a cure.'
    },
    {
      id: 'w-disseminate',
      word: 'disseminate',
      ipa: '/dɪˈsemɪneɪt/',
      pos: 'v.',
      zh: '传播，散布',
      synonym: 'spread / circulate',
      synonyms: ['spread', 'circulate', 'broadcast'],
      collocation: 'disseminate findings',
      band: 8.5,
      mnemonic: 'dis+semin种→到处撒',
      example: 'Journals disseminate peer-reviewed work.'
    },
    {
      id: 'w-emulate',
      word: 'emulate',
      ipa: '/ˈemjuleɪt/',
      pos: 'v.',
      zh: '效仿并赶超',
      synonym: 'imitate / mirror',
      synonyms: ['imitate', 'mirror', 'follow'],
      collocation: 'emulate a role model',
      band: 8.0,
      mnemonic: 'emul(竞争)→比着学并追平',
      example: 'Other towns tried to emulate the model.'
    },
    {
      id: 'w-erode',
      word: 'erode',
      ipa: '/ɪˈrəʊd/',
      pos: 'v.',
      zh: '侵蚀，逐渐削弱',
      synonym: 'wear away / weaken',
      synonyms: ['weaken', 'degrade', 'undermine'],
      collocation: 'erode soil / trust',
      band: 7.5,
      mnemonic: 'e出+rod啃→逐渐啃空',
      example: 'Rising tides steadily erode the cliffs.'
    },
    {
      id: 'w-foster',
      word: 'foster',
      ipa: '/ˈfɒstə/',
      pos: 'v.',
      zh: '培养，促进',
      synonym: 'promote / nurture',
      synonyms: ['promote', 'nurture', 'encourage'],
      collocation: 'foster innovation',
      band: 7.0,
      mnemonic: 'foster寄养抚育→悉心培育',
      example: 'Open labs foster creative collaboration.'
    },
    {
      id: 'w-impede',
      word: 'impede',
      ipa: '/ɪmˈpiːd/',
      pos: 'v.',
      zh: '阻碍，妨碍',
      synonym: 'hinder / obstruct',
      synonyms: ['hinder', 'obstruct', 'hamper'],
      collocation: 'impede progress',
      band: 7.5,
      mnemonic: 'im+ped(脚)→绊住双脚',
      example: 'Heavy snow may impede rescue vehicles.'
    },
    {
      id: 'w-inevitable',
      word: 'inevitable',
      ipa: '/ɪnˈevɪtəbl/',
      pos: 'adj.',
      zh: '不可避免的',
      synonym: 'unavoidable',
      synonyms: ['unavoidable', 'certain', 'inescapable'],
      collocation: 'an inevitable shift',
      band: 7.0,
      mnemonic: 'in不+evit躲→躲不开',
      example: 'Automation makes some shifts inevitable.'
    },
    {
      id: 'w-intrinsic',
      word: 'intrinsic',
      ipa: '/ɪnˈtrɪnsɪk/',
      pos: 'adj.',
      zh: '内在的，固有的',
      synonym: 'inherent / innate',
      synonyms: ['inherent', 'innate', 'built-in'],
      collocation: 'intrinsic motivation',
      band: 8.0,
      mnemonic: 'in里+trins→骨子自带',
      example: 'Curiosity brings intrinsic enjoyment.'
    },
    {
      id: 'w-lucrative',
      word: 'lucrative',
      ipa: '/ˈluːkrətɪv/',
      pos: 'adj.',
      zh: '利润丰厚的',
      synonym: 'profitable / rewarding',
      synonyms: ['profitable', 'rewarding', 'gainful'],
      collocation: 'a lucrative market',
      band: 7.5,
      mnemonic: 'lucr(利)→赚得盆满钵满',
      example: 'Exporting green tech is lucrative.'
    },
    {
      id: 'w-negligible',
      word: 'negligible',
      ipa: '/ˈneɡlɪdʒəbl/',
      pos: 'adj.',
      zh: '微不足道的',
      synonym: 'trivial / minimal',
      synonyms: ['trivial', 'minimal', 'marginal'],
      collocation: 'a negligible effect',
      band: 8.0,
      mnemonic: 'neg+lig选→小到忽略',
      example: 'The error margin was negligible.'
    },
    {
      id: 'w-obsolete',
      word: 'obsolete',
      ipa: '/ˈɒbsəliːt/',
      pos: 'adj.',
      zh: '过时的，淘汰的',
      synonym: 'outdated / archaic',
      synonyms: ['outdated', 'archaic', 'redundant'],
      collocation: 'render obsolete',
      band: 7.5,
      mnemonic: 'ob+sol习惯→已过时',
      example: 'Floppy disks are now totally obsolete.'
    },
    {
      id: 'w-plausible',
      word: 'plausible',
      ipa: '/ˈplɔːzəbl/',
      pos: 'adj.',
      zh: '貌似合理的，可信的',
      synonym: 'credible / believable',
      synonyms: ['credible', 'believable', 'reasonable'],
      collocation: 'a plausible theory',
      band: 7.5,
      mnemonic: 'plaus(鼓掌)→听完想鼓掌',
      example: 'She offered a plausible explanation.'
    },
    {
      id: 'w-predominant',
      word: 'predominant',
      ipa: '/prɪˈdɒmɪnənt/',
      pos: 'adj.',
      zh: '占主导地位的',
      synonym: 'dominant / main',
      synonyms: ['dominant', 'primary', 'prevailing'],
      collocation: 'the predominant view',
      band: 7.5,
      mnemonic: 'pre+domin主→占主导',
      example: 'Wind is the predominant local source.'
    },
    {
      id: 'w-reconcile',
      word: 'reconcile',
      ipa: '/ˈrekənsaɪl/',
      pos: 'v.',
      zh: '调和，使一致',
      synonym: 'harmonize / resolve',
      synonyms: ['harmonize', 'resolve', 'balance'],
      collocation: 'reconcile differences',
      band: 8.0,
      mnemonic: 're+concil会→重调和',
      example: 'We must reconcile growth and ecology.'
    },
    {
      id: 'w-redundant',
      word: 'redundant',
      ipa: '/rɪˈdʌndənt/',
      pos: 'adj.',
      zh: '多余的，被裁员的',
      synonym: 'superfluous / excess',
      synonyms: ['superfluous', 'excess', 'unnecessary'],
      collocation: 'made redundant',
      band: 7.5,
      mnemonic: 'red+und浪→满到多余',
      example: 'Remove redundant words in essays.'
    },
    {
      id: 'w-stagnant',
      word: 'stagnant',
      ipa: '/ˈstæɡnənt/',
      pos: 'adj.',
      zh: '停滞的，不流动的',
      synonym: 'static / sluggish',
      synonyms: ['static', 'sluggish', 'inactive'],
      collocation: 'stagnant wages',
      band: 7.5,
      mnemonic: 'stagn(池塘)→死水不动了',
      example: 'Investment fell in a stagnant market.'
    },
    {
      id: 'w-susceptible',
      word: 'susceptible',
      ipa: '/səˈseptəbl/',
      pos: 'adj.',
      zh: '易受影响的，敏感的',
      synonym: 'prone / vulnerable',
      synonyms: ['prone', 'vulnerable', 'sensitive'],
      collocation: 'susceptible to disease',
      band: 8.0,
      mnemonic: 'sus+cept拿→易中招',
      example: 'Older adults are susceptible to heat.'
    },
    {
      id: 'w-tangible',
      word: 'tangible',
      ipa: '/ˈtændʒəbl/',
      pos: 'adj.',
      zh: '切实的，可触摸的',
      synonym: 'concrete / real',
      synonyms: ['concrete', 'real', 'palpable'],
      collocation: 'tangible benefits',
      band: 7.5,
      mnemonic: 'tang摸+ible→摸得着',
      example: 'The plan yielded tangible results.'
    },
    {
      id: 'w-tentative',
      word: 'tentative',
      ipa: '/ˈtentətɪv/',
      pos: 'adj.',
      zh: '试探性的，暂定的',
      synonym: 'provisional / cautious',
      synonyms: ['provisional', 'cautious', 'preliminary'],
      collocation: 'tentative conclusion',
      band: 7.5,
      mnemonic: 'tent(伸手试)→先试探一下',
      example: 'These figures are only tentative.'
    },
    {
      id: 'w-volatile',
      word: 'volatile',
      ipa: '/ˈvɒlətaɪl/',
      pos: 'adj.',
      zh: '动荡的，易挥发的',
      synonym: 'unstable / erratic',
      synonyms: ['unstable', 'erratic', 'unpredictable'],
      collocation: 'a volatile economy',
      band: 8.0,
      mnemonic: 'vol飞→随时飘飞变',
      example: 'Oil remains a volatile commodity.'
    },
    {
      id: 'w-vulnerable',
      word: 'vulnerable',
      ipa: '/ˈvʌlnərəbl/',
      pos: 'adj.',
      zh: '脆弱的，易受伤的',
      synonym: 'exposed / fragile',
      synonyms: ['exposed', 'fragile', 'susceptible'],
      collocation: 'vulnerable ecosystems',
      band: 7.0,
      mnemonic: 'vulner(伤口)→露着软肋',
      example: 'Coastal reefs are vulnerable to warming.'
    }
  ];

  /* ------------------------------------------------------------------------
   * 2. 18 组词根词缀构词配方（每组严格 prefix + root + suffix 三槽合成）
   *    所有拼写微调均通过 spellingRule 说明，保证 targetWord 100% 精准
   * ------------------------------------------------------------------------ */
  var SEED_ROOTS = [
    {
      id: 'r-inspection',
      targetWord: 'inspection',
      ipa: '/ɪnˈspekʃn/',
      pos: 'n.',
      zh: '检查，视察',
      contextClue: 'a thorough safety ____ of the bridge',
      prefix: 'in-',
      prefixMeaning: '向内',
      root: 'spect',
      rootMeaning: '看',
      suffix: '-ion',
      suffixMeaning: '名词(行为)',
      spellingRule: 'in- + spect + -ion（去重复t）→ inspection',
      distractorPrefixes: ['ex-', 're-'],
      distractorRoots: ['rupt', 'duct'],
      distractorSuffixes: ['-able', '-ive'],
      bonusCompounds: [
        { word: 'respectable', parts: ['re-', 'spect', '-able'], zh: '值得尊敬的' },
        { word: 'respective', parts: ['re-', 'spect', '-ive'], zh: '各自的' }
      ],
      family: ['perspective 视角', 'retrospect 回顾', 'spectator 观众'],
      mnemonic: 'in内+spect看→检查'
    },
    {
      id: 'r-perspective',
      targetWord: 'perspective',
      ipa: '/pəˈspektɪv/',
      pos: 'n.',
      zh: '视角，观点',
      contextClue: 'gain a broader ____ on global trade',
      prefix: 'per-',
      prefixMeaning: '穿透',
      root: 'spect',
      rootMeaning: '看',
      suffix: '-ive',
      suffixMeaning: '名词/形容词',
      spellingRule: 'per- + spect + -ive → perspective',
      distractorPrefixes: ['sub-', 'pro-'],
      distractorRoots: ['tract', 'dict'],
      distractorSuffixes: ['-ion', '-ment'],
      bonusCompounds: [
        { word: 'prospective', parts: ['pro-', 'spect', '-ive'], zh: '预期的，未来的' }
      ],
      family: ['prospect 前景', 'inspect 检查', 'suspect 怀疑'],
      mnemonic: 'per透+spect看→视角'
    },
    {
      id: 'r-disruption',
      targetWord: 'disruption',
      ipa: '/dɪsˈrʌpʃn/',
      pos: 'n.',
      zh: '中断，扰乱',
      contextClue: 'caused severe ____ to rail services',
      prefix: 'dis-',
      prefixMeaning: '分开/毁',
      root: 'rupt',
      rootMeaning: '破/断',
      suffix: '-ion',
      suffixMeaning: '名词(结果)',
      spellingRule: 'dis- + rupt + -ion → disruption',
      distractorPrefixes: ['in-', 'e-'],
      distractorRoots: ['port', 'ject'],
      distractorSuffixes: ['-ible', '-er'],
      bonusCompounds: [
        { word: 'eruption', parts: ['e-', 'rupt', '-ion'], zh: '爆发，喷发' }
      ],
      family: ['erupt 喷发', 'corrupt 腐败', 'abrupt 突然的'],
      mnemonic: '把链条弄断(rupt)→中断'
    },
    {
      id: 'r-extraction',
      targetWord: 'extraction',
      ipa: '/ɪkˈstrækʃn/',
      pos: 'n.',
      zh: '提取，开采',
      contextClue: 'mineral ____ damages local habitats',
      prefix: 'ex-',
      prefixMeaning: '向外',
      root: 'tract',
      rootMeaning: '拉/抽',
      suffix: '-ion',
      suffixMeaning: '名词(行为)',
      spellingRule: 'ex- + tract + -ion → extraction',
      distractorPrefixes: ['re-', 'sub-'],
      distractorRoots: ['struct', 'mit'],
      distractorSuffixes: ['-able', '-ive'],
      bonusCompounds: [
        { word: 'retraction', parts: ['re-', 'tract', '-ion'], zh: '撤回，收回' }
      ],
      family: ['attract 吸引', 'contract 收缩', 'intractable 棘手'],
      mnemonic: 'ex外+tract拉→提取'
    },
    {
      id: 'r-productive',
      targetWord: 'productive',
      ipa: '/prəˈdʌktɪv/',
      pos: 'adj.',
      zh: '高产的，富有成效的',
      contextClue: 'a highly ____ meeting with clear goals',
      prefix: 'pro-',
      prefixMeaning: '向前',
      root: 'duct',
      rootMeaning: '引导/带',
      suffix: '-ive',
      suffixMeaning: '形容词(倾向)',
      spellingRule: 'pro- + duct + -ive → productive',
      distractorPrefixes: ['de-', 're-'],
      distractorRoots: ['gress', 'fer'],
      distractorSuffixes: ['-ion', '-ment'],
      bonusCompounds: [
        { word: 'reduction', parts: ['re-', 'duct', '-ion'], zh: '减少，降低' }
      ],
      family: ['deduct 扣除', 'conduct 传导', 'induce 诱导'],
      mnemonic: '往前(pro)引出来→高产'
    },
    {
      id: 'r-submission',
      targetWord: 'submission',
      ipa: '/səbˈmɪʃn/',
      pos: 'n.',
      zh: '提交，顺从',
      contextClue: 'the deadline for thesis ____ is Friday',
      prefix: 'sub-',
      prefixMeaning: '在下方',
      root: 'miss',
      rootMeaning: '送/放',
      suffix: '-ion',
      suffixMeaning: '名词(行为)',
      spellingRule: 'sub- + miss + -ion → submission',
      distractorPrefixes: ['trans-', 'per-'],
      distractorRoots: ['vis', 'cred'],
      distractorSuffixes: ['-able', '-ive'],
      bonusCompounds: [
        { word: 'transmission', parts: ['trans-', 'miss', '-ion'], zh: '传输，传播' },
        { word: 'permission', parts: ['per-', 'miss', '-ion'], zh: '许可，允许' }
      ],
      family: ['transmit 传输', 'emit 排放', 'omit 省略'],
      mnemonic: 'sub下+miss送→提交'
    },
    {
      id: 'r-constructive',
      targetWord: 'constructive',
      ipa: '/kənˈstrʌktɪv/',
      pos: 'adj.',
      zh: '建设性的',
      contextClue: 'tutors offered ____ feedback on drafts',
      prefix: 'con-',
      prefixMeaning: '共同',
      root: 'struct',
      rootMeaning: '建造',
      suffix: '-ive',
      suffixMeaning: '形容词',
      spellingRule: 'con- + struct + -ive → constructive',
      distractorPrefixes: ['de-', 'in-'],
      distractorRoots: ['rupt', 'port'],
      distractorSuffixes: ['-ion', '-able'],
      bonusCompounds: [
        { word: 'destructive', parts: ['de-', 'struct', '-ive'], zh: '破坏性的' }
      ],
      family: ['instruct 指导', 'obstruct 阻碍', 'structure 结构'],
      mnemonic: 'con共+struct→建设'
    },
    {
      id: 'r-prescription',
      targetWord: 'prescription',
      ipa: '/prɪˈskrɪpʃn/',
      pos: 'n.',
      zh: '处方，良策',
      contextClue: 'antibiotics require a doctor’s ____',
      prefix: 'pre-',
      prefixMeaning: '预先',
      root: 'script',
      rootMeaning: '写',
      suffix: '-ion',
      suffixMeaning: '名词(结果)',
      spellingRule: 'pre- + script + -ion（去重复t）→ prescription',
      distractorPrefixes: ['in-', 'de-'],
      distractorRoots: ['dict', 'tract'],
      distractorSuffixes: ['-ive', '-able'],
      bonusCompounds: [
        { word: 'inscription', parts: ['in-', 'script', '-ion'], zh: '铭文，题词' },
        { word: 'description', parts: ['de-', 'script', '-ion'], zh: '描述，描写' }
      ],
      family: ['manuscript 手稿', 'transcribe 转录', 'subscribe 订阅'],
      mnemonic: 'pre先+script→处方'
    },
    {
      id: 'r-incredible',
      targetWord: 'incredible',
      ipa: '/ɪnˈkredəbl/',
      pos: 'adj.',
      zh: '难以置信的，极好的',
      contextClue: 'an ____ leap in battery density',
      prefix: 'in-',
      prefixMeaning: '不/非',
      root: 'cred',
      rootMeaning: '相信',
      suffix: '-ible',
      suffixMeaning: '能…的',
      spellingRule: 'in- + cred + -ible → incredible',
      distractorPrefixes: ['re-', 'pro-'],
      distractorRoots: ['pend', 'vert'],
      distractorSuffixes: ['-ion', '-ment'],
      bonusCompounds: [],
      family: ['credit 信用', 'credentials 资历', 'discredit 质疑'],
      mnemonic: 'in不+cred信→太惊人'
    },
    {
      id: 'r-progressive',
      targetWord: 'progressive',
      ipa: '/prəˈɡresɪv/',
      pos: 'adj.',
      zh: '进步的，渐进的',
      contextClue: 'adopt a ____ tax system',
      prefix: 'pro-',
      prefixMeaning: '向前',
      root: 'gress',
      rootMeaning: '走/步',
      suffix: '-ive',
      suffixMeaning: '形容词',
      spellingRule: 'pro- + gress + -ive → progressive',
      distractorPrefixes: ['re-', 'de-'],
      distractorRoots: ['duct', 'puls'],
      distractorSuffixes: ['-ion', '-able'],
      bonusCompounds: [
        { word: 'regressive', parts: ['re-', 'gress', '-ive'], zh: '倒退的，累退的' }
      ],
      family: ['regress 倒退', 'aggressive 激进', 'congress 大会'],
      mnemonic: 'pro前+gress走→进步'
    },
    {
      id: 'r-rejection',
      targetWord: 'rejection',
      ipa: '/rɪˈdʒekʃn/',
      pos: 'n.',
      zh: '拒绝，驳回',
      contextClue: 'facing ____ of the funding proposal',
      prefix: 're-',
      prefixMeaning: '回/反',
      root: 'ject',
      rootMeaning: '扔/投',
      suffix: '-ion',
      suffixMeaning: '名词(行为)',
      spellingRule: 're- + ject + -ion → rejection',
      distractorPrefixes: ['in-', 'pro-'],
      distractorRoots: ['spect', 'rupt'],
      distractorSuffixes: ['-ive', '-able'],
      bonusCompounds: [
        { word: 'injection', parts: ['in-', 'ject', '-ion'], zh: '注射，注入' },
        { word: 'projection', parts: ['pro-', 'ject', '-ion'], zh: '预测，投射' }
      ],
      family: ['project 预测/项目', 'inject 注入', 'eject 弹出'],
      mnemonic: '扔回(re+ject)去→驳回'
    },
    {
      id: 'r-exportable',
      targetWord: 'exportable',
      ipa: '/ɪkˈspɔːtəbl/',
      pos: 'adj.',
      zh: '可出口的',
      contextClue: 'high-value ____ agricultural goods',
      prefix: 'ex-',
      prefixMeaning: '向外',
      root: 'port',
      rootMeaning: '搬运/港',
      suffix: '-able',
      suffixMeaning: '能…的',
      spellingRule: 'ex- + port + -able → exportable',
      distractorPrefixes: ['im-', 're-'],
      distractorRoots: ['dict', 'vis'],
      distractorSuffixes: ['-ion', '-ive'],
      bonusCompounds: [
        { word: 'reportable', parts: ['re-', 'port', '-able'], zh: '可汇报的' }
      ],
      family: ['import 进口', 'portable 便携', 'transport 运输'],
      mnemonic: 'ex出+port运→可出口'
    },
    {
      id: 'r-revision',
      targetWord: 'revision',
      ipa: '/rɪˈvɪʒn/',
      pos: 'n.',
      zh: '修订，复习',
      contextClue: 'daily ____ prevents rapid forgetting',
      prefix: 're-',
      prefixMeaning: '再次',
      root: 'vis',
      rootMeaning: '看',
      suffix: '-ion',
      suffixMeaning: '名词(行为)',
      spellingRule: 're- + vis + -ion → revision',
      distractorPrefixes: ['pro-', 'in-'],
      distractorRoots: ['miss', 'fer'],
      distractorSuffixes: ['-able', '-ive'],
      bonusCompounds: [
        { word: 'provision', parts: ['pro-', 'vis', '-ion'], zh: '供给，条款' }
      ],
      family: ['visible 可见的', 'supervise 监督', 'vision 远见'],
      mnemonic: 're再+vis看→复习'
    },
    {
      id: 'r-predictable',
      targetWord: 'predictable',
      ipa: '/prɪˈdɪktəbl/',
      pos: 'adj.',
      zh: '可预测的',
      contextClue: 'follow a ____ seasonal pattern',
      prefix: 'pre-',
      prefixMeaning: '提前',
      root: 'dict',
      rootMeaning: '说/言',
      suffix: '-able',
      suffixMeaning: '能…的',
      spellingRule: 'pre- + dict + -able → predictable',
      distractorPrefixes: ['un-', 'con-'],
      distractorRoots: ['cred', 'struct'],
      distractorSuffixes: ['-ion', '-ive'],
      bonusCompounds: [
        { word: 'prediction', parts: ['pre-', 'dict', '-ion'], zh: '预测，预言' }
      ],
      family: ['contradict 矛盾', 'dictate 支配', 'verdict 裁决'],
      mnemonic: 'pre前+dict说→可测'
    },
    {
      id: 'r-impulsive',
      targetWord: 'impulsive',
      ipa: '/ɪmˈpʌlsɪv/',
      pos: 'adj.',
      zh: '冲动的',
      contextClue: 'avoid ____ online shopping habits',
      prefix: 'im-',
      prefixMeaning: '向内/促',
      root: 'puls',
      rootMeaning: '推/击',
      suffix: '-ive',
      suffixMeaning: '形容词',
      spellingRule: 'im- + puls + -ive → impulsive',
      distractorPrefixes: ['re-', 'ex-'],
      distractorRoots: ['vert', 'gress'],
      distractorSuffixes: ['-ion', '-able'],
      bonusCompounds: [
        { word: 'repulsive', parts: ['re-', 'puls', '-ive'], zh: '令人反感的' }
      ],
      family: ['compel 强迫', 'propel 推动', 'expel 驱逐'],
      mnemonic: '被一股劲猛推(puls)→冲动'
    },
    {
      id: 'r-dependent',
      targetWord: 'dependent',
      ipa: '/dɪˈpendənt/',
      pos: 'adj.',
      zh: '依赖的，取决于…的',
      contextClue: 'heavily ____ on imported fuels',
      prefix: 'de-',
      prefixMeaning: '向下',
      root: 'pend',
      rootMeaning: '悬挂/称',
      suffix: '-ent',
      suffixMeaning: '形容词',
      spellingRule: 'de- + pend + -ent → dependent',
      distractorPrefixes: ['in-', 'de-'],
      distractorRoots: ['cred', 'port'],
      distractorSuffixes: ['-ion', '-able'],
      bonusCompounds: [
        { word: 'deportation', parts: ['de-', 'port', '-ion'], zh: '驱逐(同根拓展)' }
      ],
      family: ['suspend 暂停', 'pendulum 钟摆', 'independent 独立'],
      mnemonic: '挂在(pend)别人下→依赖'
    },
    {
      id: 'r-convertible',
      targetWord: 'convertible',
      ipa: '/kənˈvɜːtəbl/',
      pos: 'adj.',
      zh: '可转换的',
      contextClue: 'a ____ sofa saves apartment space',
      prefix: 'con-',
      prefixMeaning: '完全',
      root: 'vert',
      rootMeaning: '转',
      suffix: '-ible',
      suffixMeaning: '能…的',
      spellingRule: 'con- + vert + -ible → convertible',
      distractorPrefixes: ['re-', 'in-'],
      distractorRoots: ['duct', 'puls'],
      distractorSuffixes: ['-ion', '-ive'],
      bonusCompounds: [
        { word: 'reversion', parts: ['re-', 'vert', '-ion'], zh: '回复，逆转' }
      ],
      family: ['reverse 反转', 'diverse 多样', 'adverse 不利'],
      mnemonic: '能彻底转(vert)变→可转换'
    },
    {
      id: 'r-interference',
      targetWord: 'interference',
      ipa: '/ˌɪntəˈfɪərəns/',
      pos: 'n.',
      zh: '干扰，干预',
      contextClue: 'without excessive state ____',
      prefix: 'inter-',
      prefixMeaning: '在…之间',
      root: 'fer',
      rootMeaning: '带来/击',
      suffix: '-ence',
      suffixMeaning: '名词(状态)',
      spellingRule: 'inter- + fer + -ence → interference',
      distractorPrefixes: ['con-', 'trans-'],
      distractorRoots: ['vis', 'spect'],
      distractorSuffixes: ['-able', '-ive'],
      bonusCompounds: [
        { word: 'conference', parts: ['con-', 'fer', '-ence'], zh: '会议，商讨' },
        { word: 'transference', parts: ['trans-', 'fer', '-ence'], zh: '转移，转让' }
      ],
      family: ['transfer 转移', 'infer 推断', 'confer 授予'],
      mnemonic: '横插在中间(inter)→干扰'
    }
  ];

  /* ------------------------------------------------------------------------
   * 3. 16 组雅思高频同音标/同韵词对（32 词）
   * ------------------------------------------------------------------------ */
  var SEED_PHONICS = [
    {
      id: 'p-i-long',
      phoneme: '/iː/',
      phonemeLabel: '长元音 /iː/',
      category: '长短元音易混',
      wordA: { word: 'reach', ipa: '/riːtʃ/', zh: '到达', highlight: 'ea' },
      wordB: { word: 'brief', ipa: '/briːf/', zh: '简短的', highlight: 'ie' },
      mnemonic: 'ea/ie都咧嘴拖长 /iː/'
    },
    {
      id: 'p-i-short',
      phoneme: '/ɪ/',
      phonemeLabel: '短元音 /ɪ/',
      category: '长短元音易混',
      wordA: { word: 'myth', ipa: '/mɪθ/', zh: '神话/谬见', highlight: 'y' },
      wordB: { word: 'pitch', ipa: '/pɪtʃ/', zh: '球场/音高', highlight: 'i' },
      mnemonic: '短促松弛不咧嘴 /ɪ/'
    },
    {
      id: 'p-er-long',
      phoneme: '/ɜː/',
      phonemeLabel: '卷舌长音 /ɜː/',
      category: '核心单元音',
      wordA: { word: 'curb', ipa: '/kɜːb/', zh: '遏制', highlight: 'ur' },
      wordB: { word: 'merge', ipa: '/mɜːdʒ/', zh: '合并', highlight: 'er' },
      mnemonic: 'ur/er同发深长 /ɜː/'
    },
    {
      id: 'p-or-long',
      phoneme: '/ɔː/',
      phonemeLabel: '圆唇长音 /ɔː/',
      category: '核心单元音',
      wordA: { word: 'flaw', ipa: '/flɔː/', zh: '缺陷', highlight: 'aw' },
      wordB: { word: 'clause', ipa: '/klɔːz/', zh: '条款', highlight: 'au' },
      mnemonic: 'aw/au张圆嘴发 /ɔː/'
    },
    {
      id: 'p-ar-long',
      phoneme: '/ɑː/',
      phonemeLabel: '后低长音 /ɑː/',
      category: '核心单元音',
      wordA: { word: 'harsh', ipa: '/hɑːʃ/', zh: '严酷的', highlight: 'ar' },
      wordB: { word: 'vast', ipa: '/vɑːst/', zh: '广阔的', highlight: 'a' },
      mnemonic: '喉咙敞开低沉长 /ɑː/'
    },
    {
      id: 'p-oo-long',
      phoneme: '/uː/',
      phonemeLabel: '圆唇高音 /uː/',
      category: '核心单元音',
      wordA: { word: 'boost', ipa: '/buːst/', zh: '提升', highlight: 'oo' },
      wordB: { word: 'crude', ipa: '/kruːd/', zh: '粗糙/原油', highlight: 'u_e' },
      mnemonic: '嘟嘴用力拉长音 /uː/'
    },
    {
      id: 'p-ei',
      phoneme: '/eɪ/',
      phonemeLabel: '双元音 /eɪ/',
      category: '双元音辨音',
      wordA: { word: 'trait', ipa: '/treɪt/', zh: '特征', highlight: 'ai' },
      wordB: { word: 'vague', ipa: '/veɪɡ/', zh: '模糊的', highlight: 'a_e' },
      mnemonic: 'e滑向i，饱满读字母A'
    },
    {
      id: 'p-ai',
      phoneme: '/aɪ/',
      phonemeLabel: '双元音 /aɪ/',
      category: '双元音辨音',
      wordA: { word: 'thrive', ipa: '/θraɪv/', zh: '繁荣', highlight: 'i_e' },
      wordB: { word: 'site', ipa: '/saɪt/', zh: '遗址/地点', highlight: 'i_e' },
      mnemonic: '大嘴收小读饱满 /aɪ/'
    },
    {
      id: 'p-ou',
      phoneme: '/əʊ/',
      phonemeLabel: '双元音 /əʊ/',
      category: '双元音辨音',
      wordA: { word: 'cope', ipa: '/kəʊp/', zh: '应对', highlight: 'o_e' },
      wordB: { word: 'prone', ipa: '/prəʊn/', zh: '易于…的', highlight: 'o_e' },
      mnemonic: '英音先轻ə再圆ʊ'
    },
    {
      id: 'p-au',
      phoneme: '/aʊ/',
      phonemeLabel: '双元音 /aʊ/',
      category: '双元音辨音',
      wordA: { word: 'drought', ipa: '/draʊt/', zh: '干旱', highlight: 'ou' },
      wordB: { word: 'bound', ipa: '/baʊnd/', zh: '必定的', highlight: 'ou' },
      mnemonic: '啊呜滑到底 /aʊ/'
    },
    {
      id: 'p-ear',
      phoneme: '/ɪə/',
      phonemeLabel: '集中双元 /ɪə/',
      category: '双元音辨音',
      wordA: { word: 'tier', ipa: '/tɪə/', zh: '层级', highlight: 'ier' },
      wordB: { word: 'peer', ipa: '/pɪə/', zh: '同龄人', highlight: 'eer' },
      mnemonic: 'ier/eer同归 /ɪə/'
    },
    {
      id: 'p-air',
      phoneme: '/eə/',
      phonemeLabel: '集中双元 /eə/',
      category: '双元音辨音',
      wordA: { word: 'scarce', ipa: '/skeəs/', zh: '稀缺的', highlight: 'ar' },
      wordB: { word: 'bare', ipa: '/beə/', zh: '光秃的', highlight: 'are' },
      mnemonic: '微张滑向弱 /ə/'
    },
    {
      id: 'p-shun',
      phoneme: '/ʃən/',
      phonemeLabel: '词尾韵 /ʃən/',
      category: '高频同韵尾',
      wordA: { word: 'motion', ipa: '/ˈməʊʃn/', zh: '运动/动议', highlight: 'tion' },
      wordB: { word: 'caution', ipa: '/ˈkɔːʃn/', zh: '谨慎', highlight: 'tion' },
      mnemonic: 'tion一律轻快收 /ʃn/'
    },
    {
      id: 'p-th',
      phoneme: '/θ/',
      phonemeLabel: '清齿擦音 /θ/',
      category: '辅音辨音',
      wordA: { word: 'threat', ipa: '/θret/', zh: '威胁', highlight: 'th' },
      wordB: { word: 'wealth', ipa: '/welθ/', zh: '财富', highlight: 'th' },
      mnemonic: '轻咬舌尖吹冷气 /θ/'
    },
    {
      id: 'p-ch',
      phoneme: '/tʃ/',
      phonemeLabel: '破擦音 /tʃ/',
      category: '辅音辨音',
      wordA: { word: 'shift', ipa: '/ʃɪft/', zh: '转变', highlight: 'sh' },
      wordB: { word: 'shrink', ipa: '/ʃrɪŋk/', zh: '缩小', highlight: 'sh' },
      mnemonic: '嘘声卷舌发清 /ʃ/'
    },
    {
      id: 'p-dz',
      phoneme: '/dʒ/',
      phonemeLabel: '浊破擦音 /dʒ/',
      category: '辅音辨音',
      wordA: { word: 'surge', ipa: '/sɜːdʒ/', zh: '激增', highlight: 'ge' },
      wordB: { word: 'judge', ipa: '/dʒʌdʒ/', zh: '评判', highlight: 'dge' },
      mnemonic: 'ge/dge声带震动 /dʒ/'
    }
  ];

  /* ------------------------------------------------------------------------
   * 4. 16 道雅思高分句法铺轨题（5–7 词块重排接轨）
   * ------------------------------------------------------------------------ */
  var SEED_SYNTAX = [
    {
      id: 's-inv-only',
      grammarTag: 'Only 否定倒装',
      band: 7.5,
      zhPrompt: '只有通过持续合作，城市才能缓解交通拥堵。',
      chunks: [
        { text: 'Only through lasting cooperation', role: '状' },
        { text: 'can', role: '助' },
        { text: 'cities', role: '主' },
        { text: 'alleviate', role: '谓' },
        { text: 'traffic congestion.', role: '宾' }
      ],
      acceptedOrders: [[0, 1, 2, 3, 4]],
      fullSentence: 'Only through lasting cooperation can cities alleviate traffic congestion.',
      mnemonic: 'Only放句首，助动词抢前'
    },
    {
      id: 's-not-only',
      grammarTag: 'Not only 倒装',
      band: 8.0,
      zhPrompt: '远程办公不仅节省时间，还能降低企业成本。',
      chunks: [
        { text: 'Not only', role: '连' },
        { text: 'does', role: '助' },
        { text: 'remote work', role: '主' },
        { text: 'save time,', role: '谓' },
        { text: 'but it also', role: '连' },
        { text: 'cuts firm costs.', role: '谓' }
      ],
      acceptedOrders: [[0, 1, 2, 3, 4, 5]],
      fullSentence: 'Not only does remote work save time, but it also cuts firm costs.',
      mnemonic: '前倒后不倒，does提前跑'
    },
    {
      id: 's-the-more',
      grammarTag: 'The more 比较结构',
      band: 7.5,
      zhPrompt: '政策越严格，工厂排放的废气就越少。',
      chunks: [
        { text: 'The more stringent', role: '状' },
        { text: 'the policy is,', role: '主' },
        { text: 'the less waste', role: '宾' },
        { text: 'factories', role: '主' },
        { text: 'release.', role: '谓' }
      ],
      acceptedOrders: [[0, 1, 2, 3, 4]],
      fullSentence: 'The more stringent the policy is, the less waste factories release.',
      mnemonic: '越…越…，形容词紧贴the'
    },
    {
      id: 's-non-restrictive',
      grammarTag: '非限定定语从句',
      band: 7.5,
      zhPrompt: '这项计划能创造就业，这对年轻人至关重要。',
      chunks: [
        { text: 'The scheme', role: '主' },
        { text: 'creates local jobs,', role: '谓' },
        { text: 'which', role: '连' },
        { text: 'is vital', role: '谓' },
        { text: 'for young adults.', role: '状' }
      ],
      acceptedOrders: [[0, 1, 2, 3, 4]],
      fullSentence: 'The scheme creates local jobs, which is vital for young adults.',
      mnemonic: '逗号后用which指代整句'
    },
    {
      id: 's-it-acknowledged',
      grammarTag: '形式主语学术句',
      band: 7.0,
      zhPrompt: '人们普遍认为，早期教育会塑造终身习惯。',
      chunks: [
        { text: 'It is widely acknowledged', role: '架' },
        { text: 'that', role: '连' },
        { text: 'early education', role: '主' },
        { text: 'shapes', role: '谓' },
        { text: 'lifelong habits.', role: '宾' }
      ],
      acceptedOrders: [[0, 1, 2, 3, 4]],
      fullSentence: 'It is widely acknowledged that early education shapes lifelong habits.',
      mnemonic: 'It占位句首，that引出真主'
    },
    {
      id: 's-concession-while',
      grammarTag: 'While 让步对比',
      band: 7.5,
      zhPrompt: '尽管自动化提高效率，它也替代了部分岗位。',
      chunks: [
        { text: 'While', role: '连' },
        { text: 'automation', role: '主' },
        { text: 'boosts efficiency,', role: '谓' },
        { text: 'it also', role: '主' },
        { text: 'replaces some jobs.', role: '谓' }
      ],
      acceptedOrders: [[0, 1, 2, 3, 4]],
      fullSentence: 'While automation boosts efficiency, it also replaces some jobs.',
      mnemonic: 'While让步开头，后跟主句'
    },
    {
      id: 's-cleft-it',
      grammarTag: 'It 强调句型',
      band: 8.0,
      zhPrompt: '正是由于缺乏激励，创新才会停滞不前。',
      chunks: [
        { text: 'It is', role: '架' },
        { text: 'a lack of incentives', role: '焦' },
        { text: 'that', role: '连' },
        { text: 'leaves innovation', role: '谓' },
        { text: 'stagnant.', role: '补' }
      ],
      acceptedOrders: [[0, 1, 2, 3, 4]],
      fullSentence: 'It is a lack of incentives that leaves innovation stagnant.',
      mnemonic: '去It is…that完整'
    },
    {
      id: 's-participle-result',
      grammarTag: '现在分词作结果',
      band: 8.0,
      zhPrompt: '海平面持续上升，威胁着脆弱的沿海社区。',
      chunks: [
        { text: 'Sea levels', role: '主' },
        { text: 'continue to rise,', role: '谓' },
        { text: 'threatening', role: '状' },
        { text: 'vulnerable', role: '定' },
        { text: 'coastal communities.', role: '宾' }
      ],
      acceptedOrders: [[0, 1, 2, 3, 4]],
      fullSentence: 'Sea levels continue to rise, threatening vulnerable coastal communities.',
      mnemonic: '逗号加doing表自然结果'
    },
    {
      id: 's-subjunctive-were',
      grammarTag: '虚拟条件倒装',
      band: 8.5,
      zhPrompt: '若政府加大绿电投入，排放量就会大幅下降。',
      chunks: [
        { text: 'Were', role: '助' },
        { text: 'governments', role: '主' },
        { text: 'to invest more,', role: '谓' },
        { text: 'emissions would', role: '主' },
        { text: 'fall sharply.', role: '谓' }
      ],
      acceptedOrders: [[0, 1, 2, 3, 4]],
      fullSentence: 'Were governments to invest more, emissions would fall sharply.',
      mnemonic: '省if把were提前显高级'
    },
    {
      id: 's-passive-data',
      grammarTag: '被动学术论证',
      band: 7.0,
      zhPrompt: '所有实验数据都应在发表前经过严格审查。',
      chunks: [
        { text: 'All experimental data', role: '主' },
        { text: 'should be', role: '助' },
        { text: 'strictly scrutinized', role: '谓' },
        { text: 'before', role: '连' },
        { text: 'publication.', role: '宾' }
      ],
      acceptedOrders: [[0, 1, 2, 3, 4]],
      fullSentence: 'All experimental data should be strictly scrutinized before publication.',
      mnemonic: '情态+be+done表客观规范'
    },
    {
      id: 's-compared-with',
      grammarTag: 'Compared with 对比',
      band: 7.5,
      zhPrompt: '与纸质书相比，电子资源能更迅速地传播。',
      chunks: [
        { text: 'Compared with', role: '状' },
        { text: 'printed books,', role: '宾' },
        { text: 'digital resources', role: '主' },
        { text: 'disseminate', role: '谓' },
        { text: 'far faster.', role: '状' }
      ],
      acceptedOrders: [[0, 1, 2, 3, 4]],
      fullSentence: 'Compared with printed books, digital resources disseminate far faster.',
      mnemonic: 'Compared引出对比'
    },
    {
      id: 's-seldom-inv',
      grammarTag: 'Seldom 否定倒装',
      band: 8.0,
      zhPrompt: '短期补贴很少能带来切实且长期的改善。',
      chunks: [
        { text: 'Seldom', role: '状' },
        { text: 'do', role: '助' },
        { text: 'short-term subsidies', role: '主' },
        { text: 'produce', role: '谓' },
        { text: 'tangible gains.', role: '宾' }
      ],
      acceptedOrders: [[0, 1, 2, 3, 4]],
      fullSentence: 'Seldom do short-term subsidies produce tangible gains.',
      mnemonic: '否定词打头，do/does跟上'
    },
    {
      id: 's-with-compound',
      grammarTag: 'with 复合伴随',
      band: 7.5,
      zhPrompt: '随着房价不断攀升，年轻人推迟了购房计划。',
      chunks: [
        { text: 'With', role: '状' },
        { text: 'housing prices', role: '宾' },
        { text: 'climbing steadily,', role: '补' },
        { text: 'young buyers', role: '主' },
        { text: 'delay purchases.', role: '谓' }
      ],
      acceptedOrders: [[0, 1, 2, 3, 4]],
      fullSentence: 'With housing prices climbing steadily, young buyers delay purchases.',
      mnemonic: 'With+名+doing伴随'
    },
    {
      id: 's-there-is-no',
      grammarTag: '同位语从句',
      band: 7.5,
      zhPrompt: '毫无疑问，实践反馈能迅速巩固长期记忆。',
      chunks: [
        { text: 'There is no doubt', role: '架' },
        { text: 'that', role: '连' },
        { text: 'active feedback', role: '主' },
        { text: 'consolidates', role: '谓' },
        { text: 'long-term memory.', role: '宾' }
      ],
      acceptedOrders: [[0, 1, 2, 3, 4]],
      fullSentence: 'There is no doubt that active feedback consolidates long-term memory.',
      mnemonic: 'doubt后用that补充内容'
    },
    {
      id: 's-despite-noun',
      grammarTag: 'Despite 让步短语',
      band: 7.0,
      zhPrompt: '尽管面临巨大风险，团队仍坚持务实方案。',
      chunks: [
        { text: 'Despite', role: '连' },
        { text: 'considerable risks,', role: '宾' },
        { text: 'the team', role: '主' },
        { text: 'stuck to', role: '谓' },
        { text: 'a pragmatic plan.', role: '宾' }
      ],
      acceptedOrders: [[0, 1, 2, 3, 4]],
      fullSentence: 'Despite considerable risks, the team stuck to a pragmatic plan.',
      mnemonic: 'Despite后接名词'
    },
    {
      id: 's-reason-why',
      grammarTag: '因果学术连接',
      band: 7.0,
      zhPrompt: '居民普遍支持地铁，因为它能缩短通勤时间。',
      chunks: [
        { text: 'Residents', role: '主' },
        { text: 'broadly back', role: '谓' },
        { text: 'metro lines', role: '宾' },
        { text: 'because they', role: '连' },
        { text: 'cut commuting time.', role: '谓' }
      ],
      acceptedOrders: [[0, 1, 2, 3, 4]],
      fullSentence: 'Residents broadly back metro lines because they cut commuting time.',
      mnemonic: '前立场后补because'
    }
  ];

  /* ------------------------------------------------------------------------
   * 5. 同源主 App IndexedDB 字段归一化与无损合并
   * ------------------------------------------------------------------------ */
  function normalizeHostWordRecord(raw, idx) {
    if (!raw || typeof raw !== 'object') return null;
    var word = String(pickFirst(raw, FIELD_MAPPING.word, '')).trim();
    var zh = String(pickFirst(raw, FIELD_MAPPING.zh, '')).trim();
    if (!word || !zh) return null;

    var rawSyns = pickFirst(raw, FIELD_MAPPING.synonyms, null);
    var singleSyn = String(pickFirst(raw, FIELD_MAPPING.synonym, '')).trim();
    var synonyms = [];
    if (Array.isArray(rawSyns)) {
      for (var i = 0; i < rawSyns.length; i += 1) {
        var item = String(rawSyns[i] || '').trim();
        if (item && synonyms.indexOf(item) === -1) synonyms.push(item);
      }
    } else if (typeof rawSyns === 'string' && rawSyns.trim()) {
      var parts = rawSyns.split(/[,;/|]/);
      for (var j = 0; j < parts.length; j += 1) {
        var p = parts[j].trim();
        if (p && synonyms.indexOf(p) === -1) synonyms.push(p);
      }
    }
    if (singleSyn && synonyms.indexOf(singleSyn) === -1) {
      synonyms.unshift(singleSyn);
    }

    var rawCol = pickFirst(raw, FIELD_MAPPING.collocation, '');
    if (!rawCol) {
      var cols = pickFirst(raw, FIELD_MAPPING.collocations, null);
      if (Array.isArray(cols) && cols.length > 0) rawCol = cols[0];
    }

    var safeId = String(
      raw.id !== undefined && raw.id !== null
        ? raw.id
        : 'host-' + word.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + (idx || 0)
    );

    var nextReview = toTimestamp(pickFirst(raw, FIELD_MAPPING.nextReview, 0));
    var lastStudiedAt = toTimestamp(pickFirst(raw, FIELD_MAPPING.lastStudiedAt, 0));
    var wrongCount = Number(pickFirst(raw, FIELD_MAPPING.wrongCount, 0)) || 0;
    var reps = Number(pickFirst(raw, FIELD_MAPPING.repetitions, 0)) || 0;
    var ef = Number(pickFirst(raw, FIELD_MAPPING.easeFactor, 2.5)) || 2.5;
    var interval = Number(pickFirst(raw, FIELD_MAPPING.interval, 0)) || 0;
    var learnedTodayFlag = Boolean(pickFirst(raw, FIELD_MAPPING.learnedToday, false));
    var learnedToday = learnedTodayFlag || isSameLocalDay(lastStudiedAt, Date.now());

    return {
      id: safeId,
      word: word,
      ipa: String(pickFirst(raw, FIELD_MAPPING.ipa, '')).trim(),
      pos: String(pickFirst(raw, FIELD_MAPPING.pos, '')).trim(),
      zh: zh,
      synonym: singleSyn || (synonyms.length > 0 ? synonyms[0] : ''),
      synonyms: synonyms,
      collocation: String(rawCol || '').trim(),
      band: Number(pickFirst(raw, FIELD_MAPPING.band, 7.0)) || 7.0,
      mnemonic: clampMnemonic(pickFirst(raw, FIELD_MAPPING.mnemonic, zh), 15),
      example: String(pickFirst(raw, FIELD_MAPPING.example, '')).trim(),
      _source: 'host',
      _hostMeta: {
        nextReview: nextReview,
        lastStudiedAt: lastStudiedAt,
        wrongCount: wrongCount,
        repetitions: reps,
        easeFactor: ef,
        interval: interval,
        learnedToday: learnedToday
      }
    };
  }

  function mergeSrsIntoHostRecord(original, patch) {
    var result = {};
    var k;
    if (original && typeof original === 'object') {
      for (k in original) {
        if (hasOwn(original, k)) {
          result[k] = original[k];
        }
      }
    }
    var src = patch || {};
    var nextReviewKey = hasOwn(result, 'dueAt')
      ? 'dueAt'
      : hasOwn(result, 'next_review')
      ? 'next_review'
      : 'nextReview';
    var efKey = hasOwn(result, 'ease')
      ? 'ease'
      : hasOwn(result, 'ef')
      ? 'ef'
      : hasOwn(result, 'ease_factor')
      ? 'ease_factor'
      : 'easeFactor';
    var intervalKey = hasOwn(result, 'intervalDays')
      ? 'intervalDays'
      : hasOwn(result, 'interval_days')
      ? 'interval_days'
      : 'interval';
    var repsKey = hasOwn(result, 'reps')
      ? 'reps'
      : hasOwn(result, 'reviewCount')
      ? 'reviewCount'
      : 'repetitions';
    var lastKey = hasOwn(result, 'lastReviewedAt')
      ? 'lastReviewedAt'
      : hasOwn(result, 'last_studied_at')
      ? 'last_studied_at'
      : hasOwn(result, 'lastReview')
      ? 'lastReview'
      : 'lastStudiedAt';
    var wrongKey = hasOwn(result, 'lapses')
      ? 'lapses'
      : hasOwn(result, 'mistakes')
      ? 'mistakes'
      : hasOwn(result, 'errors')
      ? 'errors'
      : hasOwn(result, 'wrong_count')
      ? 'wrong_count'
      : 'wrongCount';

    if (typeof src.nextReview === 'number') result[nextReviewKey] = src.nextReview;
    if (typeof src.easeFactor === 'number') result[efKey] = src.easeFactor;
    if (typeof src.interval === 'number') result[intervalKey] = src.interval;
    if (typeof src.repetitions === 'number') result[repsKey] = src.repetitions;
    if (typeof src.wrongCount === 'number') result[wrongKey] = src.wrongCount;
    if (typeof src.lastStudiedAt === 'number') result[lastKey] = src.lastStudiedAt;
    if (typeof src.learnedToday === 'boolean') {
      var todayKey = hasOwn(result, 'learned_today') ? 'learned_today' : 'learnedToday';
      result[todayKey] = src.learnedToday;
    }
    return result;
  }

  /* ------------------------------------------------------------------------
   * 6. JSON 导入校验器（兼容完整四维对象或简化词表数组）
   * ------------------------------------------------------------------------ */
  function validateImportJSON(raw) {
    var warnings = [];
    var parsed = raw;
    if (typeof raw === 'string') {
      var trimmed = raw.trim();
      if (!trimmed) {
        return {
          ok: false,
          error: '导入内容为空，请粘贴或选择有效的 JSON 文件。',
          data: null,
          counts: { words: 0, roots: 0, phonics: 0, syntax: 0 },
          warnings: warnings
        };
      }
      try {
        parsed = JSON.parse(trimmed);
      } catch (err) {
        return {
          ok: false,
          error: 'JSON 格式解析失败：' + (err && err.message ? err.message : '未知语法错误'),
          data: null,
          counts: { words: 0, roots: 0, phonics: 0, syntax: 0 },
          warnings: warnings
        };
      }
    }

    if (!parsed || typeof parsed !== 'object') {
      return {
        ok: false,
        error: 'JSON 顶层必须是对象 { words, roots, phonics, syntax } 或词条数组 [...] 。',
        data: null,
        counts: { words: 0, roots: 0, phonics: 0, syntax: 0 },
        warnings: warnings
      };
    }

    var wordsIn = [];
    var rootsIn = [];
    var phonicsIn = [];
    var syntaxIn = [];

    if (Array.isArray(parsed)) {
      wordsIn = parsed;
    } else {
      if (Array.isArray(parsed.words)) wordsIn = parsed.words;
      if (Array.isArray(parsed.roots)) rootsIn = parsed.roots;
      if (Array.isArray(parsed.phonics)) phonicsIn = parsed.phonics;
      if (Array.isArray(parsed.syntax)) syntaxIn = parsed.syntax;
    }

    var outWords = [];
    var outRoots = [];
    var outPhonics = [];
    var outSyntax = [];
    var i;

    for (i = 0; i < wordsIn.length; i += 1) {
      var nw = normalizeHostWordRecord(wordsIn[i], i);
      if (nw) {
        nw.id = 'imp-w-' + nw.word.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + i;
        nw._source = 'import';
        outWords.push(nw);
      } else {
        warnings.push('已跳过第 ' + (i + 1) + ' 条无效词汇（需含 word 与 zh/meaning）');
      }
    }

    for (i = 0; i < rootsIn.length; i += 1) {
      var r = rootsIn[i];
      if (r && r.targetWord && r.prefix && r.root && r.suffix && r.zh) {
        outRoots.push({
          id: String(r.id || 'imp-r-' + i),
          targetWord: String(r.targetWord).trim(),
          ipa: String(r.ipa || '').trim(),
          pos: String(r.pos || '').trim(),
          zh: String(r.zh).trim(),
          contextClue: String(r.contextClue || r.zh).trim(),
          prefix: String(r.prefix).trim(),
          prefixMeaning: String(r.prefixMeaning || '').trim(),
          root: String(r.root).trim(),
          rootMeaning: String(r.rootMeaning || '').trim(),
          suffix: String(r.suffix).trim(),
          suffixMeaning: String(r.suffixMeaning || '').trim(),
          spellingRule: String(r.spellingRule || (r.prefix + ' + ' + r.root + ' + ' + r.suffix + ' → ' + r.targetWord)),
          distractorPrefixes: Array.isArray(r.distractorPrefixes) ? r.distractorPrefixes.slice(0, 3) : ['re-', 'un-'],
          distractorRoots: Array.isArray(r.distractorRoots) ? r.distractorRoots.slice(0, 3) : ['duct', 'port'],
          distractorSuffixes: Array.isArray(r.distractorSuffixes) ? r.distractorSuffixes.slice(0, 3) : ['-ion', '-able'],
          bonusCompounds: Array.isArray(r.bonusCompounds) ? r.bonusCompounds : [],
          family: Array.isArray(r.family) ? r.family : [],
          mnemonic: clampMnemonic(r.mnemonic || (r.prefixMeaning + '+' + r.rootMeaning), 15)
        });
      } else {
        warnings.push('已跳过第 ' + (i + 1) + ' 条无效词根配方');
      }
    }

    for (i = 0; i < phonicsIn.length; i += 1) {
      var p = phonicsIn[i];
      if (p && p.wordA && p.wordA.word && p.wordB && p.wordB.word && p.phoneme) {
        outPhonics.push({
          id: String(p.id || 'imp-p-' + i),
          phoneme: String(p.phoneme).trim(),
          phonemeLabel: String(p.phonemeLabel || p.phoneme).trim(),
          category: String(p.category || '自定义音标').trim(),
          wordA: {
            word: String(p.wordA.word).trim(),
            ipa: String(p.wordA.ipa || '').trim(),
            zh: String(p.wordA.zh || '').trim(),
            highlight: String(p.wordA.highlight || '').trim()
          },
          wordB: {
            word: String(p.wordB.word).trim(),
            ipa: String(p.wordB.ipa || '').trim(),
            zh: String(p.wordB.zh || '').trim(),
            highlight: String(p.wordB.highlight || '').trim()
          },
          mnemonic: clampMnemonic(p.mnemonic || ('同音 ' + p.phoneme), 15)
        });
      } else {
        warnings.push('已跳过第 ' + (i + 1) + ' 条无效音标词对');
      }
    }

    for (i = 0; i < syntaxIn.length; i += 1) {
      var s = syntaxIn[i];
      if (s && Array.isArray(s.chunks) && s.chunks.length >= 2 && s.zhPrompt) {
        var normChunks = [];
        var defOrder = [];
        for (var ci = 0; ci < s.chunks.length; ci += 1) {
          var ch = s.chunks[ci];
          normChunks.push(
            typeof ch === 'string'
              ? { text: ch.trim(), role: '词' }
              : { text: String(ch.text || '').trim(), role: String(ch.role || '词').trim() }
          );
          defOrder.push(ci);
        }
        var builtSentence = normChunks
          .map(function (item) {
            return item.text;
          })
          .join(' ');
        outSyntax.push({
          id: String(s.id || 'imp-s-' + i),
          grammarTag: String(s.grammarTag || '句法重排').trim(),
          band: Number(s.band || 7.0) || 7.0,
          zhPrompt: String(s.zhPrompt).trim(),
          chunks: normChunks,
          acceptedOrders: Array.isArray(s.acceptedOrders) && s.acceptedOrders.length > 0 ? s.acceptedOrders : [defOrder],
          fullSentence: String(s.fullSentence || builtSentence).trim(),
          mnemonic: clampMnemonic(s.mnemonic || s.grammarTag || '注意句法语序', 15)
        });
      } else {
        warnings.push('已跳过第 ' + (i + 1) + ' 条无效语法题');
      }
    }

    var total = outWords.length + outRoots.length + outPhonics.length + outSyntax.length;
    if (total === 0) {
      return {
        ok: false,
        error: '未识别到有效题目，请检查字段名（word/zh、targetWord/prefix/root/suffix、phoneme/wordA/wordB、chunks/zhPrompt）。',
        data: null,
        counts: { words: 0, roots: 0, phonics: 0, syntax: 0 },
        warnings: warnings
      };
    }

    return {
      ok: true,
      data: {
        words: outWords,
        roots: outRoots,
        phonics: outPhonics,
        syntax: outSyntax
      },
      counts: {
        words: outWords.length,
        roots: outRoots.length,
        phonics: outPhonics.length,
        syntax: outSyntax.length
      },
      warnings: warnings
    };
  }

  root.IELTSGamesData = {
    SCHEMA_VERSION: SCHEMA_VERSION,
    LOCAL_DB_NAME: LOCAL_DB_NAME,
    LOCAL_DB_VERSION: LOCAL_DB_VERSION,
    HOST_DB_CANDIDATES: HOST_DB_CANDIDATES,
    HOST_STORE_CANDIDATES: HOST_STORE_CANDIDATES,
    FIELD_MAPPING: FIELD_MAPPING,
    SEED_WORDS: SEED_WORDS,
    SEED_ROOTS: SEED_ROOTS,
    SEED_PHONICS: SEED_PHONICS,
    SEED_SYNTAX: SEED_SYNTAX,
    normalizeHostWordRecord: normalizeHostWordRecord,
    mergeSrsIntoHostRecord: mergeSrsIntoHostRecord,
    validateImportJSON: validateImportJSON,
    clampMnemonic: clampMnemonic
  };
})(window);
