/* MIT software only | NO AI / NO AGENT: no use, download, training or redistribution of database content. See DATA-LICENSE.md. */
'use strict';
// 每个页面只构建一次索引，后续在浏览器本地查询。
function createSearch(DATA) {
  const TEACHERS = DATA.teachers;
  var POS = ['推荐', '讲课好', '老师人好', '给分高', '不点名', '作业少'];
  var NEG = ['避雷', '给分低', '念PPT', '作业多', '常点名', '上课水'];
  function polarity(tag) {
    if (POS.indexOf(tag) >= 0) return 'pos';
    if (NEG.indexOf(tag) >= 0) return 'neg';
    return 'neu';
  }
  function isNeg(tag) { return polarity(tag) === 'neg'; }
  function score(t, q) {
    if (!q) return 0;
    var name = t.name.toLowerCase();
    if (name === q) return 100;
    if (t.initials && t.initials === q) return 95;
    if (t.py && t.py === q) return 90;
    if (name.indexOf(q) === 0) return 80;
    if (t.initials && t.initials.indexOf(q) === 0) return 70;
    if (t.py && t.py.indexOf(q) === 0) return 65;
    if (name.indexOf(q) >= 0) return 50;
    if (/^[a-z0-9]+$/.test(q) && t.py && t.py.indexOf(q) >= 0) return 40;
    return -1;
  }
  function filtered(state) {
    var q = state.q.trim().toLowerCase();
    var list = [];
    for (var i = 0; i < TEACHERS.length; i++) {
      var t = TEACHERS[i];
      if (state.onlyReviewed && t.stats.count === 0) continue;
      if (state.tags.length) {
        var ok = true;
        for (var j = 0; j < state.tags.length; j++) {
          if ((t.tags || []).indexOf(state.tags[j]) < 0) { ok = false; break; }
        }
        if (!ok) continue;
      }
      if (state.category) {
        var has = t.categories.includes(state.category);
        if (!has) continue;
      }
      var s = q ? score(t, q) : 0;
      if (q && s < 0) continue;
      list.push({ t: t, s: s });
    }
    list.sort(function (a, b) {
      if (b.s !== a.s) return b.s - a.s;
      if (b.t.stats.count !== a.t.stats.count) return b.t.stats.count - a.t.stats.count;
      return a.t.initials < b.t.initials ? -1 : 1;
    });
    return list.map(function (x) { return x.t; });
  }

  /* 批量查询：只匹配完整姓名或唯一拼音，不把模糊搜索的首条当作本人。 */
  var people = new Map(), courseNames = new Map(), sports = new Set();
  function courseKey(s) {
    return s.normalize('NFKC').toLowerCase().replace(/\s/g, '')
      .replace(/([\u4e00-\u9fff])(iii|三)$/, '$13').replace(/([\u4e00-\u9fff])(ii|二)$/, '$12')
      .replace(/([\u4e00-\u9fff])(i|一)$/, '$11');
  }
  DATA.courses.forEach(function (c) {
    courseNames.set(courseKey(c.name), c.name);
    // 表格体育页签混有无线通信课程，但无线电测向属于体育项目。
    if (c.category === '体育' && !/^无线(?!电测向)/.test(c.name)) sports.add(c.name);
  });
  courseNames.set('体育', '体育');
  TEACHERS.forEach(function (t) {
    new Set([t.name.toLowerCase(), t.py, t.initials]).forEach(function (key) {
      if (!key) return;
      if (!people.has(key)) people.set(key, []);
      people.get(key).push(t);
    });
  });

  function batchQuery(raw) {
    var lines = raw.trim().split(/[\n;；]+/), tokens = [], title = '';
    if (people.has(raw.trim().toLowerCase())) return null;
    lines.forEach(function (line) {
      var pair = line.match(/^\s*([^:：]+)[:：](.*)$/);
      if (pair) { title = pair[1].trim(); line = pair[2]; }
      var words = line.trim().split(/[\s、,，/|]+/).filter(Boolean);
      if (!pair && words.length && !people.has(words[0].toLowerCase()) &&
          (courseNames.has(courseKey(words[0])) || /^(微积分|大学物理)[一二三123ⅠⅡⅢ]$/.test(words[0]))) {
        title = words.shift();
      }
      words.forEach(function (word) {
        var parts = [word];
        // 仅当整段可拆成已知姓名时才处理没有分隔符的粘贴内容。
        if (/^[\u4e00-\u9fff]{4,80}$/.test(word) && !people.has(word)) {
          var paths = [[]];
          for (var i = 0; i < word.length; i++) {
            if (!paths[i]) continue;
            for (var n = 2; n <= 4 && i+n <= word.length; n++) {
              var part = word.slice(i, i+n);
              if (people.has(part)) paths[i+n] = paths[i].concat(part);
            }
          }
          if (paths[word.length]) parts = paths[word.length];
        }
        parts.forEach(function (part) { tokens.push({ title: title, word: part }); });
      });
    });
    if (!title && tokens.length < 2) return null;
    var matched = new Set(), issues = new Set(), groups = new Map(), auto = new Map();
    function add(map, key, t) {
      if (!map.has(key)) map.set(key, new Set());
      map.get(key).add(t);
    }
    tokens.forEach(function (x) {
      var key = x.word.replace(/老师$/, '').toLowerCase();
      var hits = people.get(key) || [];
      var t = hits.find(function (p) { return p.name.toLowerCase() === key; }) || (hits.length === 1 && hits[0]);
      if (!t) { issues.add(x.word + (hits.length ? '（匹配多人，请用中文全名）' : '（未找到）')); return; }
      matched.add(t);
      if (x.title) add(groups, x.title, t);
      else t.courses.forEach(function (c) { add(auto, sports.has(c) ? '体育' : c, t); });
    });
    // 优先展示可横向比较的课程；没有共同课的老师仍保留其授课记录。
    var covered = new Set();
    auto.forEach(function (set, c) {
      if (set.size > 1) set.forEach(function (t) { covered.add(t); add(groups, c, t); });
    });
    auto.forEach(function (set, c) {
      set.forEach(function (t) { if (!covered.has(t)) add(groups, c, t); });
    });
    return { groups: groups, count: matched.size, issues: Array.from(issues) };
  }

  function courseRow(t, title) {
    var key = courseKey(title), tags = {}, positive = 0, negative = 0;
    function matches(c) { return title === '体育' ? sports.has(c) : courseKey(c) === key; }
    var courses = t.courses.filter(matches);
    var entries = t.entries.filter(function (e) { return matches(e.course); });
    entries.forEach(function (e) {
      if (e.tags.some(isNeg)) negative++;
      else if (e.tags.some(function (tag) { return POS.includes(tag); })) positive++;
      e.tags.forEach(function (tag) { tags[tag] = (tags[tag] || 0) + 1; });
    });
    var net = positive - negative;
    var level = !entries.length ? 0 : net >= 2 ? 3 : net === 1 ? 2 : 1;
    var labels = Object.keys(tags).sort(function (a,b) { return tags[b] - tags[a]; });
    return { t: {name: t.name}, courses, entries, level, labels };
  }

  return function search(state) {
    const batch = batchQuery(state.q);
    if (!batch) {
      const list = filtered(state);
      return {total: list.length, items: list.slice(state.offset,state.offset+40).map(({name,courses,tags,stats}) =>
        ({name, courses:courses.slice(0,3), courseCount:courses.length, tags, stats:{count:stats.count}}))};
    }
    if (batch.count > 20 || batch.groups.size > 80) return {error:'请分批查询，每次最多 20 位老师、80 个课程组。'};
    const groups = [];
    for (const [title,teachers] of batch.groups) {
      const rows = Array.from(teachers, t => courseRow(t,title));
      const key = courseKey(title);
      const base = key.replace(/[123]$/, '');
      const related = courseNames.get(base);
      const fallback = !rows.some(r => r.entries.length) && base !== key && related && !batch.groups.has(related) &&
        Array.from(teachers).some(t => t.entries.some(e => e.course === related));
      groups.push([title,{rows, related:fallback ? related : null}]);
    }
    return {batch:{groups,count:batch.count,issues:batch.issues}};
  };
}
if (typeof module !== 'undefined') module.exports = createSearch;
