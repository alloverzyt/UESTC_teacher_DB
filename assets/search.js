/* MIT software only | NO AI dataset harvesting or replication; student-directed API queries allowed. See DATA-LICENSE.md. */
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

  function courseKey(s) {
    return String(s || '').normalize('NFKC').toLowerCase().replace(/\s/g, '')
      .replace(/([\u4e00-\u9fff])(iii|三)$/, '$13')
      .replace(/([\u4e00-\u9fff])(ii|二)$/, '$12')
      .replace(/([\u4e00-\u9fff])(i|一)$/, '$11');
  }

  function baseCourseKey(s) {
    return courseKey(s)
      .replace(/[（(][^）)]*[）)]/g, '')
      .replace(/[12345abcd上下]$/i, '');
  }

  // 课程标签匹配（包含关系已在构建期展开到 entry.courseTags；同时兼容罗马/阿拉伯数字写法）
  function entryHasCourseTag(entry, tag) {
    if (!tag) return true;
    var target = courseKey(tag);
    var list = entry.courseTags || [];
    for (var i = 0; i < list.length; i++) {
      if (courseKey(list[i]) === target) return true;
    }
    return false;
  }

  function teacherHasCourseTag(t, tag) {
    if (!tag) return true;
    var target = courseKey(tag);
    var list = t.courseTags || t.courses || [];
    for (var i = 0; i < list.length; i++) {
      if (courseKey(list[i]) === target) return true;
    }
    return false;
  }

  // 按课程标签筛选评价：命中的排前面，0 课程标签的评价附在最后面（0标签包含所有标签）
  function filterEntriesByCourse(entries, courseTag) {
    var list = entries || [];
    if (!courseTag) {
      return { matched: list.slice(), zeroTag: [], all: list.slice() };
    }
    var matched = [], zeroTag = [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      var ct = e.courseTags || [];
      if (ct.length === 0) {
        zeroTag.push(e);
      } else if (entryHasCourseTag(e, courseTag)) {
        matched.push(e);
      }
    }
    return { matched: matched, zeroTag: zeroTag, all: matched.concat(zeroTag) };
  }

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
    // 也支持直接输入课程名检索授课老师
    var qk = courseKey(q);
    var ctags = t.courseTags || t.courses || [];
    for (var i = 0; i < ctags.length; i++) {
      var ck = courseKey(ctags[i]);
      if (ck === qk) return 35;
      if (ck.indexOf(qk) >= 0) return 25;
    }
    return -1;
  }

  function filtered(state) {
    var q = (state.q || '').trim().toLowerCase();
    var courseTag = state.courseTag || '';
    var list = [];
    for (var i = 0; i < TEACHERS.length; i++) {
      var t = TEACHERS[i];
      if (state.onlyReviewed && t.stats.count === 0) continue;
      if (courseTag && !teacherHasCourseTag(t, courseTag)) continue;
      if (state.tags && state.tags.length) {
        var ok = true;
        for (var j = 0; j < state.tags.length; j++) {
          if ((t.tags || []).indexOf(state.tags[j]) < 0) { ok = false; break; }
        }
        if (!ok) continue;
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

  /* 批量查询：以老师为核心，兼容「课程：老师列表」与「直接粘贴多位老师」两种习惯 */ 
  var people = new Map(), courseNames = new Map(), sports = new Set();
  (DATA.courses || []).forEach(function (c) {
    courseNames.set(courseKey(c.name), c.name);
    (c.courseTags || []).forEach(function (ct) {
      if (!courseNames.has(courseKey(ct))) courseNames.set(courseKey(ct), ct);
    });
    if (c.isSport) sports.add(c.name);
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
    var trimmed = (raw || '').trim();
    if (!trimmed) return null;
    if (people.has(trimmed.toLowerCase())) return null;
    var lines = trimmed.split(/[\n;；]+/), tokens = [], title = '';
    lines.forEach(function (line) {
      var pair = line.match(/^\s*([^:：]+)[:：](.*)$/);
      if (pair) { title = pair[1].trim(); line = pair[2]; }
      var words = line.trim().split(/[\s、,，/|]+/).filter(Boolean);
      if (!pair && words.length && !people.has(words[0].toLowerCase()) &&
          (courseNames.has(courseKey(words[0])) || /^(微积分|大学物理|线性代数|概率论)[一二三123ⅠⅡⅢ]?$/.test(words[0]))) {
        title = words.shift();
      }
      words.forEach(function (word) {
        var parts = [word];
        if (/^[\u4e00-\u9fff]{4,80}$/.test(word) && !people.has(word)) {
          var paths = [[]];
          for (var i = 0; i < word.length; i++) {
            if (!paths[i]) continue;
            for (var n = 2; n <= 4 && i + n <= word.length; n++) {
              var part = word.slice(i, i + n);
              if (people.has(part)) paths[i + n] = paths[i].concat(part);
            }
          }
          if (paths[word.length]) parts = paths[word.length];
        }
        parts.forEach(function (part) { tokens.push({ title: title, word: part }); });
      });
    });
    if (!title && tokens.length < 2) return null;

    var matched = new Set(), issues = new Set(), groups = new Map();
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
      // 若指定了课程前缀则按该课程建组；若直接粘贴多位老师，统一放入「教师对比」面板，由顶部课程标签自由切换筛选
      add(groups, x.title || '教师对比', t);
    });
    if (!matched.size) return null;
    return { groups: groups, count: matched.size, issues: Array.from(issues) };
  }

  function calcStats(entries) {
    var tags = {}, positive = 0, negative = 0;
    (entries || []).forEach(function (e) {
      if ((e.tags || []).some(isNeg)) negative++;
      else if ((e.tags || []).some(function (tag) { return POS.indexOf(tag) >= 0; })) positive++;
      (e.tags || []).forEach(function (tag) { tags[tag] = (tags[tag] || 0) + 1; });
    });
    var net = positive - negative;
    var level = !(entries && entries.length) ? 0 : net >= 2 ? 3 : net === 1 ? 2 : 1;
    var labels = Object.keys(tags).sort(function (a, b) { return tags[b] - tags[a]; });
    return { level: level, labels: labels, positive: positive, negative: negative };
  }

  function batchRow(t, title) {
    var isGeneralGroup = !title || title === '教师对比';
    var canonicalTitle = isGeneralGroup ? '' : (courseNames.get(courseKey(title)) || title);
    var baseTitle = '';
    if (canonicalTitle) {
      var bk = baseCourseKey(canonicalTitle);
      if (bk && bk !== courseKey(canonicalTitle) && courseNames.has(bk)) {
        baseTitle = courseNames.get(bk);
      }
    }

    var matched = [], fallback = [], zeroTag = [], other = [];
    if (isGeneralGroup) {
      matched = t.entries.slice();
    } else {
      for (var i = 0; i < t.entries.length; i++) {
        var e = t.entries[i];
        var ct = e.courseTags || [];
        if (ct.length === 0) {
          zeroTag.push(e);
        } else if (entryHasCourseTag(e, canonicalTitle)) {
          matched.push(e);
        } else if (baseTitle && entryHasCourseTag(e, baseTitle)) {
          fallback.push(e);
        } else {
          other.push(e);
        }
      }
    }

    // 新逻辑：优先用本课评价 + 0标签评价计算；若本课无直接评价，自动向下兼容父课程评价（如查微积分Ⅱ时吸收微积分通用评价）及其他评价，避免数据浪费
    var matchMode = 'none';
    var effective = [];
    if (isGeneralGroup) {
      effective = matched;
      matchMode = effective.length ? 'all' : 'none';
    } else if (matched.length) {
      effective = matched.concat(zeroTag);
      matchMode = 'exact';
    } else if (fallback.length) {
      effective = fallback.concat(zeroTag);
      matchMode = 'parent';
    } else if (zeroTag.length) {
      effective = zeroTag;
      matchMode = 'general';
    } else if (other.length) {
      effective = other;
      matchMode = 'other';
    }

    var st = calcStats(effective);
    return {
      t: {
        name: t.name,
        courses: t.courses,
        courseTags: t.courseTags || [],
        courseTagCounts: t.courseTagCounts || {},
        tags: t.tags || [],
        stats: t.stats
      },
      title: canonicalTitle,
      baseTitle: baseTitle,
      matchMode: matchMode,
      matchedCount: matched.length,
      fallbackCount: fallback.length,
      zeroTagCount: zeroTag.length,
      effective: effective,
      entries: t.entries,
      level: st.level,
      labels: st.labels
    };
  }

  function search(state) {
    var batch = batchQuery(state.q);
    if (!batch) {
      var list = filtered(state);
      return {
        total: list.length,
        items: list.slice(state.offset, state.offset + 40).map(function (t) {
          return {
            name: t.name,
            courses: t.courses,
            courseTags: t.courseTags || [],
            courseTagCounts: t.courseTagCounts || {},
            tags: t.tags || [],
            stats: { count: t.stats.count }
          };
        })
      };
    }
    if (batch.count > 20 || batch.groups.size > 80) {
      return { error: '请分批查询，每次最多 20 位老师、80 个对比组。' };
    }
    var groups = [];
    batch.groups.forEach(function (teachers, title) {
      var rows = Array.from(teachers, function (t) { return batchRow(t, title); });
      // 汇总本组所有老师共有的高频课程标签，便于顶部一键按课程筛选
      var ctFreq = {};
      rows.forEach(function (r) {
        (r.t.courseTags || []).forEach(function (ct) {
          ctFreq[ct] = (ctFreq[ct] || 0) + 1;
        });
      });
      var groupCourseTags = Object.keys(ctFreq).sort(function (a, b) {
        return (ctFreq[b] - ctFreq[a]) || (a.length - b.length) || a.localeCompare(b, 'zh');
      }).slice(0, 14);
      groups.push([title, { rows: rows, courseTags: groupCourseTags }]);
    });
    return { batch: { groups: groups, count: batch.count, issues: batch.issues } };
  }

  search.filterEntriesByCourse = filterEntriesByCourse;
  search.entryHasCourseTag = entryHasCourseTag;
  search.courseKey = courseKey;
  return search;
}
if (typeof module !== 'undefined') module.exports = createSearch;
