/* MIT software only | NO AI dataset harvesting or replication; student-directed API queries allowed. See DATA-LICENSE.md. */
/* UESTC 教师评价库 v4.0.0：首次打开并行加载，之后只在本页内存中检索。 */
(async function () {
  'use strict';
  var app = document.getElementById('app');
  let data;
  try { data = await loadEdition(); } catch (_) {
    app.textContent = '教师库加载失败，请使用新版浏览器并检查网络后刷新。';
    return;
  }
  const { db, faculty } = data;
  const META = db.meta, FMETA = faculty.meta;
  const byName = new Map(db.teachers.map(t => [t.name, t]));
  const search = createSearch(db);
  const tagTeacherCount = Object.create(null);
  for (const t of db.teachers) for (const tag of (t.tags || [])) tagTeacherCount[tag] = (tagTeacherCount[tag] || 0) + 1;
  const reviewedCount = db.teachers.filter(t => t.entries.length).length;
  let revision = 0, timer, visible = [];

  var POS = ['推荐', '讲课好', '老师人好', '给分高', '不点名', '作业少'];
  var NEG = ['避雷', '给分低', '念PPT', '作业多', '常点名', '上课水'];

  var CHEVRON_SVG = '<svg class="acc-chev" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 6l3.5 4 3.5-4"/></svg>';

  /* ---------------- 工具 ---------------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function polarity(tag) {
    if (POS.indexOf(tag) >= 0) return 'pos';
    if (NEG.indexOf(tag) >= 0) return 'neg';
    return 'neu';
  }
  function isNeg(tag) { return polarity(tag) === 'neg'; }

  function labelHtml(tag, n) {
    return '<span class="label ' + polarity(tag) + '">' + esc(tag) +
      (n ? '<span class="n">×' + n + '</span>' : '') + '</span>';
  }

  function labelsHtml(list, counts, limit) {
    var out = [], shown = 0;
    for (var i = 0; i < (list || []).length; i++) {
      var g = list[i];
      if (!state.showNeg && isNeg(g)) continue;
      if (limit && shown >= limit) break;
      out.push(labelHtml(g, counts ? (counts[g] || 0) : 0));
      shown++;
    }
    return out.join('');
  }

  function courseTagHtml(tag, opts) {
    opts = opts || {};
    var active = opts.active ? ' on' : '';
    var cnt = opts.count ? '<span class="n">' + opts.count + '</span>' : '';
    if (opts.button) {
      return '<button type="button" class="course-pill' + active + '" data-course="' + esc(tag) + '">' +
        esc(tag) + cnt + '</button>';
    }
    return '<span class="course-pill' + active + '">' + esc(tag) + cnt + '</span>';
  }

  function hiddenNegCount(list) {
    var n = 0;
    for (var i = 0; i < (list || []).length; i++) if (isNeg(list[i])) n++;
    return n;
  }

  function toggleHtml(id, text) {
    return '<label class="toggle" for="' + id + '">' +
      '<input type="checkbox" id="' + id + '"' + (state.showNeg ? ' checked' : '') + '>' +
      '<span class="lane"></span><span class="txt">' + esc(text) + '</span></label>';
  }

  function kv(rows) {
    return '<table class="kv">' + rows.map(function (r) {
      return '<tr><th>' + r[0] + '</th><td>' + r[1] + '</td></tr>';
    }).join('') + '</table>';
  }

  function accordionHtml(triggerText, bodyHtml, extraClass, open) {
    return '<div class="acc' + (extraClass ? ' ' + extraClass : '') + (open ? ' open' : '') + '">' +
      '<button type="button" class="acc-trigger" aria-expanded="' + (open ? 'true' : 'false') + '">' +
        '<span class="acc-title">' + triggerText + '</span>' + CHEVRON_SVG +
      '</button>' +
      '<div class="acc-panel"><div class="acc-inner">' + bodyHtml + '</div></div>' +
    '</div>';
  }

  // 全局手风琴委托：统一平滑展开/收起
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('.acc-trigger');
    if (!btn) return;
    var acc = btn.closest('.acc');
    if (!acc) return;
    var isOpen = acc.classList.toggle('open');
    btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  });

  var ALL_TAGS = Object.keys(tagTeacherCount).sort(function (a, b) {
    return (tagTeacherCount[b] - tagTeacherCount[a]) || a.localeCompare(b, 'zh');
  });

  /* ---------------- 全局状态 ---------------- */
  var state = {
    q: '',
    order: 'level',
    onlyReviewed: false,
    tags: [],
    courseTag: '',        /* 首页右侧点击课程标签可按课程筛选 */
    filtersOpen: false,
    showNeg: true,        /* 默认开启负面评价/标签显示 */
    batchCourseFilter: {} /* 每个批量对比组当前选中的课程标签 */
  };

  function queryText() {
    return state.q.normalize('NFKC').replace(/[\u200b-\u200d\ufeff]/g, '')
      .replace(/^[\s,、;。./|]+|[\s,、;。./|]+$/g, '')
      .replace(/老师(?=[\s,、;/|]|$)/g, '');
  }

  /* ---------------- 批量对比渲染 ---------------- */
  function computeRowForCourse(row, activeCourse) {
    var t = row.t;
    var allEntries = row.entries || [];
    if (!activeCourse) {
      var eff = row.effective;
      return {
        entries: eff,
        zeroTagCount: row.zeroTagCount,
        matchMode: row.matchMode,
        level: row.level,
        labels: row.labels,
        noteText: row.matchMode === 'parent' ? ('参考「' + row.baseTitle + '」评价') :
                  row.matchMode === 'other' ? '参考该老师其他课程评价' : ''
      };
    }
    var filtered = search.filterEntriesByCourse(allEntries, activeCourse);
    var used = filtered.all;
    var noteText = '';
    if (!used.length && allEntries.length) {
      used = allEntries;
      noteText = '暂无该课标签评价，已展示该老师全部评价';
    } else if (filtered.zeroTag.length && filtered.matched.length) {
      noteText = '含 ' + filtered.zeroTag.length + ' 条通用评价';
    }
    var tags = {}, pos = 0, neg = 0;
    used.forEach(function (e) {
      if ((e.tags || []).some(isNeg)) neg++;
      else if ((e.tags || []).some(function (g) { return POS.indexOf(g) >= 0; })) pos++;
      (e.tags || []).forEach(function (g) { tags[g] = (tags[g] || 0) + 1; });
    });
    var net = pos - neg;
    var level = !used.length ? 0 : net >= 2 ? 3 : net === 1 ? 2 : 1;
    var labels = Object.keys(tags).sort(function (a, b) { return tags[b] - tags[a]; });
    return { entries: used, zeroTagCount: filtered.zeroTag.length, matchMode: 'custom', level: level, labels: labels, noteText: noteText };
  }

  function compareRowHtml(row, activeCourse) {
    var name = row.t.name;
    var calc = computeRowForCourse(row, activeCourse);
    var count = calc.entries.length;
    var levelText = ['暂无评价', '参考有限', '推荐', '优先推荐'][calc.level];
    var levelCls = calc.level >= 2 ? ' high' : (calc.level === 1 ? ' mid' : '');
    var ctags = (row.t.courseTags || []).slice(0, 5);
    var coursePills = ctags.map(function (ct) {
      var isOn = activeCourse && search.courseKey(ct) === search.courseKey(activeCourse);
      return courseTagHtml(ct, { active: isOn });
    }).join('');

    var reviewListHtml = count ? calc.entries.map(function (e) {
      var eLbls = labelsHtml(e.tags || [], null, 0);
      var eCoursePills = (e.courseTags || []).map(function (ct) { return courseTagHtml(ct); }).join('');
      return '<div class="cmp-entry">' +
        '<p>' + esc(e.text) + '</p>' +
        '<div class="entry-foot">' +
          '<div class="labels">' + eLbls + (e.fromCourseNote ? '<span class="badge-note">课程通用</span>' : '') + '</div>' +
          (eCoursePills ? '<div class="course-pills">' + eCoursePills + '</div>' : '') +
        '</div>' +
      '</div>';
    }).join('') : '';

    return '<div class="compare-row">' +
      '<div class="cmp-head">' +
        '<div class="cmp-left">' +
          '<div class="cmp-name-line">' +
            '<a href="#/t/' + encodeURIComponent(name) + (activeCourse ? '?course=' + encodeURIComponent(activeCourse) : '') + '">' + esc(name) + '</a>' +
            '<span class="level' + levelCls + '">' + levelText + '</span>' +
            (calc.noteText ? '<span class="cmp-subnote">' + esc(calc.noteText) + '</span>' : '') +
          '</div>' +
          '<div class="labels">' + (labelsHtml(calc.labels, null, 5) || '<span class="muted">暂无标签</span>') + '</div>' +
        '</div>' +
        '<div class="cmp-right course-pills">' + coursePills + '</div>' +
      '</div>' +
      (count ? accordionHtml('查看 ' + count + ' 条评价', reviewListHtml, 'acc-subtle', false) : '') +
    '</div>';
  }

  function paintBatch(batch) {
    document.getElementById('more-wrap').innerHTML = '';
    document.getElementById('rstat').innerHTML = '<span class="batch-summary"><b>已识别 ' + batch.count +
      ' 位老师 · ' + batch.groups.size + ' 组</b>' +
      '<span class="batch-controls">' + toggleHtml('batch-toggle-neg', '显示负面标签') +
      '<select class="dropdown" id="order" aria-label="组内排序">' +
      '<option value="level">推荐优先</option><option value="count">评价数优先</option></select></span></span>' +
      (batch.issues.length ? '<div class="batch-issues">' + esc(batch.issues.join('、')) + '</div>' : '');
    var order = document.getElementById('order');
    order.value = state.order;
    order.onchange = function () { state.order = this.value; paintBatch(batch); };
    var bNeg = document.getElementById('batch-toggle-neg');
    if (bNeg) {
      bNeg.onchange = function () { state.showNeg = this.checked; paintBatch(batch); };
    }

    var helpBody = '<p class="hint" style="margin:0">以老师为核心对比：若指定课程（如「微积分Ⅱ：高建、李红」），优先统计该课程标签及 0 标签通用评价；若该课无直接评价，自动兼容父课程（如「微积分」）评价，避免遗漏。直接粘贴多位老师时，可点击每组顶部的课程标签一键切换筛选维度。每条正面标签记 +1，负面记 −1（正负并存按 −1），合计 ≥2 为优先推荐，1 为推荐，其余为参考有限。</p>';
    var html = accordionHtml('推荐等级与筛选说明', helpBody, 'acc-info', false);

    var groupIdx = 0;
    batch.groups.forEach(function (group, title) {
      var gKey = groupIdx + ':' + title;
      var activeCourse = Object.prototype.hasOwnProperty.call(state.batchCourseFilter, gKey)
        ? state.batchCourseFilter[gKey]
        : (title === '教师对比' ? '' : '');

      var scored = group.rows.map(function (r) {
        return { row: r, calc: computeRowForCourse(r, activeCourse) };
      });
      scored.sort(function (a, b) {
        var diff = b.calc.entries.length - a.calc.entries.length;
        return state.order === 'level' ? (b.calc.level - a.calc.level) || diff : diff || (b.calc.level - a.calc.level);
      });

      var filterBar = '';
      if (group.courseTags && group.courseTags.length) {
        var allBtn = '<button type="button" class="course-pill' + (!activeCourse ? ' on' : '') +
          '" data-batch-group="' + esc(gKey) + '" data-batch-course="">' +
          (title === '教师对比' ? '全部评价' : '默认（' + esc(title) + '）') + '</button>';
        var ctBtns = group.courseTags.map(function (ct) {
          var isOn = activeCourse && search.courseKey(ct) === search.courseKey(activeCourse);
          return '<button type="button" class="course-pill' + (isOn ? ' on' : '') +
            '" data-batch-group="' + esc(gKey) + '" data-batch-course="' + esc(ct) + '">' + esc(ct) + '</button>';
        }).join('');
        filterBar = '<div class="batch-course-bar"><span class="bar-label">课程标签：</span><div class="course-pills">' + allBtn + ctBtns + '</div></div>';
      }

      html += '<section class="compare"><div class="block-head">' + esc(title) +
        '<span class="sub">' + scored.length + ' 位老师</span></div>' +
        '<div class="segment">' + filterBar +
        scored.map(function (x) { return compareRowHtml(x.row, activeCourse); }).join('') +
        '</div></section>';
      groupIdx++;
    });

    var tlist = document.getElementById('tlist');
    tlist.innerHTML = html;
    tlist.querySelectorAll('[data-batch-group]').forEach(function (btn) {
      btn.onclick = function () {
        state.batchCourseFilter[this.getAttribute('data-batch-group')] = this.getAttribute('data-batch-course');
        paintBatch(batch);
      };
    });
  }

  /* ---------------- 首页 ---------------- */
  function renderHome() {
    var batchHelpBody = '用空格、顿号或换行粘贴多位老师姓名即可横向对比，对比面板顶部提供课程标签一键筛选；也可每行指定一门课，例如：<br>' +
      '<code>微积分：高建、李红、高中喜</code><br><code>体育：马强、梁媛</code><br>' +
      '按 Shift + Enter 换行，或直接粘贴多行。' +
      '<button type="button" class="inline-link-btn" id="example">填入示例</button>';

    app.innerHTML = [
      '<div class="block-head">教师检索<span class="sub">姓名 / 全拼 / 首字母 / 课程名</span><a href="#/notes" class="head-link">其他课程建议</a></div>',
      '<div class="segment" id="search-panel">',
      '  <div class="input">',
      '    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
      '    <textarea id="q" rows="1" autocomplete="off" spellcheck="false" aria-label="教师检索或批量查询" placeholder="输入老师姓名、课程名，或直接粘贴多位老师对比"></textarea>',
      '    <button class="clear-btn" id="clr" title="清空">×</button>',
      '  </div>',
      '  ' + accordionHtml('批量查询 · 粘贴多位老师对比', batchHelpBody, 'acc-compact', false),
      '  <div class="toolbar">',
      '    <div class="btns">',
      '      <button id="seg-rev" class="' + (state.onlyReviewed ? 'on' : '') + '">只看有评价</button>',
      '      <button id="seg-all" class="' + (state.onlyReviewed ? '' : 'on') + '">全部老师</button>',
      '    </div>',
      '    <button id="filters-btn" aria-controls="filters" aria-expanded="' + state.filtersOpen + '">筛选</button>',
      '    <div id="filters">',
      '      ' + toggleHtml('toggle-neg', '显示负面标签'),
      '      <span id="active-course-wrap"></span>',
      '      <div class="labels pick" id="tagchips"></div>',
      '    </div>',
      '  </div>',
      '</div>',
      '<p class="hint" id="rstat"></p>',
      '<div id="tlist"></div>',
      '<div id="more-wrap"></div>',
      '<p class="hint single-tip">支持 <code>李红</code> 中文、<code>lihong</code> 全拼、<code>lh</code> 首字母，或直接搜 <code>微积分</code> 等课程名；点击老师行右侧课程标签可按课程筛选。负面标签默认开启，可随时在上方开关切换。</p>'
    ].join('\n');

    var input = document.getElementById('q');
    input.value = state.q;
    document.getElementById('example').onclick = function () {
      input.value = '微积分：高建、李红、高中喜\n体育：马强、梁媛';
      var acc = this.closest('.acc');
      if (acc) {
        acc.classList.remove('open');
        var tr = acc.querySelector('.acc-trigger');
        if (tr) tr.setAttribute('aria-expanded', 'false');
      }
      input.oninput();
    };

    document.getElementById('filters-btn').onclick = function () {
      state.filtersOpen = !state.filtersOpen;
      this.setAttribute('aria-expanded', state.filtersOpen);
    };

    var shownTags = ALL_TAGS.filter(function (g) { return state.showNeg || !isNeg(g); });
    document.getElementById('tagchips').innerHTML = shownTags.map(function (g) {
      return '<button class="label ' + polarity(g) + (state.tags.indexOf(g) >= 0 ? ' on' : '') +
        '" data-tag="' + esc(g) + '">' + esc(g) + '<span class="n">' + tagTeacherCount[g] + '</span></button>';
    }).join('') || '<span class="hint" style="margin:0">暂无标签</span>';

    var clr = document.getElementById('clr');
    clr.className = 'clear-btn' + (state.q ? ' on' : '');

    input.oninput = function () {
      state.q = this.value;
      state.batchCourseFilter = {};
      clr.className = 'clear-btn' + (state.q ? ' on' : '');
      clearTimeout(timer); revision++;
      timer = setTimeout(paint, 40);
    };
    input.onkeydown = function (e) {
      if (e.key === 'Escape') { clr.click(); return; }
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && queryText() && !/[、,，;；:：\s/|]/.test(queryText())) {
        e.preventDefault();
        paint('enter');
      }
    };
    clr.onclick = function () {
      state.q = '';
      state.batchCourseFilter = {};
      input.value = ''; this.className = 'clear-btn'; input.focus(); paint();
    };
    document.getElementById('seg-rev').onclick = function () {
      if (!state.onlyReviewed) { state.onlyReviewed = true; renderHome(); }
    };
    document.getElementById('seg-all').onclick = function () {
      if (state.onlyReviewed) { state.onlyReviewed = false; renderHome(); }
    };

    document.getElementById('toggle-neg').onchange = function () {
      state.showNeg = this.checked;
      if (!state.showNeg) {
        state.tags = state.tags.filter(function (g) { return !isNeg(g); });
      }
      renderHome();
    };

    document.getElementById('tagchips').onclick = function (e) {
      var b = e.target.closest('button.label');
      if (!b) return;
      var g = b.getAttribute('data-tag');
      var i = state.tags.indexOf(g);
      if (i >= 0) state.tags.splice(i, 1); else state.tags.push(g);
      b.classList.toggle('on');
      paint();
    };

    document.getElementById('tlist').onclick = function (e) {
      // 点击列表右侧的课程标签：直接按该课程标签筛选（若再次点击则取消）
      var cbtn = e.target.closest('button.course-pill[data-course]');
      if (cbtn && cbtn.closest('table.very-basic')) {
        e.stopPropagation();
        var ct = cbtn.getAttribute('data-course');
        state.courseTag = (state.courseTag === ct) ? '' : ct;
        paint();
        return;
      }
      var row = e.target.closest('tr.teacher-row');
      if (!row) return;
      if (e.target.closest('a')) return;
      var name = row.getAttribute('data-name');
      var suffix = state.courseTag ? '?course=' + encodeURIComponent(state.courseTag) : '';
      location.hash = '#/t/' + encodeURIComponent(name) + suffix;
    };

    paint();
    if (state.q && !window.matchMedia('(max-width: 767px)').matches) {
      input.focus(); input.setSelectionRange(state.q.length, state.q.length);
    }
  }

  function renderActiveCourseChip() {
    var wrap = document.getElementById('active-course-wrap');
    if (!wrap) return;
    if (!state.courseTag) { wrap.innerHTML = ''; return; }
    wrap.innerHTML = '<button type="button" class="course-pill on active-filter-chip" id="clear-course-tag" title="点击清除课程筛选">课程：' +
      esc(state.courseTag) + ' ×</button>';
    var btn = document.getElementById('clear-course-tag');
    if (btn) btn.onclick = function () { state.courseTag = ''; paint(); };
  }

  async function paint(action) {
    clearTimeout(timer);
    const id = ++revision;
    const input = document.getElementById('q');
    input.style.height = 'auto';
    input.style.height = input.scrollHeight + 'px';
    const query = queryText();
    let result;
    const offset = action === 'more' ? visible.length : 0;
    const nFilters = state.tags.length + (state.courseTag ? 1 : 0);
    document.getElementById('filters-btn').textContent = '筛选' + (nFilters ? ' · ' + nFilters : '');
    renderActiveCourseChip();

    try {
      result = search({ q: query, onlyReviewed: state.onlyReviewed, tags: state.tags, courseTag: state.courseTag, offset: offset });
      if (result.error) throw Error(result.error);
    } catch (e) {
      if (id !== revision) return;
      document.getElementById('rstat').textContent = e.message;
      document.getElementById('tlist').innerHTML = '';
      document.getElementById('more-wrap').innerHTML = '';
      return;
    }
    if (id !== revision) return;
    document.getElementById('search-panel').classList.toggle('batch', !!result.batch);
    if (result.batch) {
      result.batch.groups = new Map(result.batch.groups);
      paintBatch(result.batch);
      return;
    }
    visible = offset ? visible.concat(result.items) : result.items;
    const show = visible;
    if (action === 'enter' && show.length) {
      var suffix = state.courseTag ? '?course=' + encodeURIComponent(state.courseTag) : '';
      location.hash = '#/t/' + encodeURIComponent(show[0].name) + suffix;
      return;
    }

    document.getElementById('rstat').innerHTML = '<b style="color:var(--fg)">共 ' + result.total +
      ' 位老师</b>' +
      (state.courseTag ? ' · 课程标签「' + esc(state.courseTag) + '」' : '') +
      (query
        ? ' · 匹配「' + esc(query) + '」'
        : (state.onlyReviewed
            ? ' · 已收录 ' + reviewedCount + ' 位有评价老师'
            : ' · 其中 ' + reviewedCount + ' 位有评价'));

    var box = document.getElementById('tlist');
    if (!result.total) {
      box.innerHTML = '<div class="empty"><b>没有找到匹配的老师</b>' +
        '试试只输入姓氏、全拼、首字母或课程名，或清除已选标签。</div>';
    } else {
      box.innerHTML = '<div class="table-wrap"><table class="very-basic">' +
        '<thead><tr><th>老师与评价标签</th><th class="col-right tr-courses-cell">课程标签</th><th class="num">评价数</th></tr></thead><tbody>' +
        show.map(function (t) {
          var lbls = labelsHtml(t.tags, null, 5) || '<span class="muted">—</span>';
          var ctags = (t.courseTags || []).slice(0, 5);
          var extraCourses = (t.courseTags || []).length - ctags.length;
          var courseHtml = ctags.map(function (ct) {
            var isOn = state.courseTag && search.courseKey(ct) === search.courseKey(state.courseTag);
            return courseTagHtml(ct, { button: true, active: isOn });
          }).join('') + (extraCourses > 0 ? '<span class="course-more">+' + extraCourses + '</span>' : '');
          var href = '#/t/' + encodeURIComponent(t.name) + (state.courseTag ? '?course=' + encodeURIComponent(state.courseTag) : '');
          return '<tr class="teacher-row" data-name="' + esc(t.name) + '">' +
            '<td class="tr-name-cell">' +
              '<a class="tr-name" href="' + href + '">' + esc(t.name) + '</a>' +
              '<div class="labels tr-tags">' + lbls + '</div>' +
            '</td>' +
            '<td class="tr-courses-cell"><div class="tr-courses course-pills">' + (courseHtml || '<span class="muted">—</span>') + '</div></td>' +
            '<td class="num">' + t.stats.count + '</td>' +
          '</tr>';
        }).join('') + '</tbody></table></div>';
    }

    var mw = document.getElementById('more-wrap');
    if (result.total > visible.length) {
      mw.innerHTML = '<button class="more" id="more">显示更多（还有 ' + (result.total - visible.length) + ' 位）</button>';
      document.getElementById('more').onclick = function () { paint('more'); };
    } else {
      mw.innerHTML = '';
    }
  }

  /* ---------------- 老师页 ---------------- */
  function infoTable(t, fac) {
    var rows = [];
    rows.push(['姓名', esc(t.name)]);
    if (fac) {
      if (fac.ename) rows.push(['英文名', esc(fac.ename)]);
      if (fac.title) rows.push(['职称', esc(fac.title) + (fac.mentor ? ' · ' + esc(fac.mentor) : '')]);
      if (fac.school) rows.push(['所属院系', esc(fac.school)]);
      if (fac.subject) rows.push(['学科', esc(fac.subject)]);
      if (fac.education || fac.degree) {
        rows.push(['学历学位', esc(fac.education || '') + (fac.degree ? ' · ' + esc(fac.degree) : '')]);
      }
      if (fac.gender) rows.push(['性别', esc(fac.gender)]);
    }
    rows.push(['评价收录', t.stats.count + ' 条评价 · ' + (t.courses || []).length + ' 门课程']);
    if (t.courses && t.courses.length) {
      var coursesBody = '<div class="course-pills" style="padding-top:4px">' +
        t.courses.map(function (c) { return courseTagHtml(c); }).join('') + '</div>';
      rows.push(['授课记录', accordionHtml('展开全部 ' + t.courses.length + ' 门课程', coursesBody, 'acc-inline', false)]);
    }
    var lbls = labelsHtml(t.tags, t.tagCounts, 0);
    rows.push(['评价标签', lbls ? '<div class="labels">' + lbls + '</div>'
      : '<span style="color:var(--fg-weak)">暂无</span>']);
    return kv(rows);
  }

  function reviewBody(t, selectedCourse) {
    if (!t.entries || !t.entries.length) {
      return '<div class="empty"><b>这位老师暂无评价</b>' +
        '目前仅收录了授课信息，欢迎通过下方讨论区补充你的选课体验。</div>';
    }

    var filtered = search.filterEntriesByCourse(t.entries, selectedCourse);
    var displayEntries = filtered.all;

    // 课程标签栏（展示有评价或已收录的课程标签，点击按课程标签筛选，0标签评价自动附在最后）
    var counts = t.courseTagCounts || {};
    var availableTags = (t.courseTags || []).filter(function (ct) { return (counts[ct] || 0) > 0; });
    var barHtml = '';
    if (availableTags.length) {
      var allActive = !selectedCourse;
      barHtml = '<div class="review-course-bar">' +
        '<span class="bar-label">按课程标签筛选：</span>' +
        '<div class="course-pills">' +
          '<button type="button" class="course-pill' + (allActive ? ' on' : '') + '" data-filter-course="">全部<span class="n">' + t.entries.length + '</span></button>' +
          availableTags.map(function (ct) {
            var isOn = selectedCourse && search.courseKey(ct) === search.courseKey(selectedCourse);
            return '<button type="button" class="course-pill' + (isOn ? ' on' : '') + '" data-filter-course="' + esc(ct) + '">' +
              esc(ct) + '<span class="n">' + counts[ct] + '</span></button>';
          }).join('') +
        '</div>' +
      '</div>';
    }

    var hidden = hiddenNegCount(t.tags);
    var notice = (!state.showNeg && hidden)
      ? '<div class="message warn">已隐藏 ' + hidden + ' 个负面标签（如「避雷」「给分低」）。打开上方「显示负面标签」即可查看。</div>'
      : '';

    var listHtml = '';
    if (!displayEntries.length) {
      listHtml = '<div class="empty"><b>该课程标签下暂无评价</b>点击上方「全部」查看该老师的其他评价。</div>';
    } else {
      listHtml = displayEntries.map(function (e, idx) {
        var lbls = labelsHtml(e.tags || [], null, 0);
        var ctags = e.courseTags || [];
        var cPills = ctags.map(function (ct) {
          var isOn = selectedCourse && search.courseKey(ct) === search.courseKey(selectedCourse);
          return '<button type="button" class="course-pill' + (isOn ? ' on' : '') + '" data-filter-course="' + esc(ct) + '">' + esc(ct) + '</button>';
        }).join('');
        var isZeroDivider = selectedCourse && filtered.matched.length > 0 && idx === filtered.matched.length;
        var divider = isZeroDivider ? '<div class="zero-tag-divider">以下为未标注具体课程的通用评价</div>' : '';
        return divider + '<div class="quote">' +
          '<p>' + esc(e.text) + '</p>' +
          '<div class="quote-foot">' +
            '<div class="labels">' + lbls + (e.fromCourseNote ? '<span class="badge-note">课程评价归属</span>' : '') + '</div>' +
            '<div class="course-pills">' + cPills + '</div>' +
          '</div>' +
          '<button class="copy" data-copy="' + esc(e.text) + '">复制</button>' +
        '</div>';
      }).join('');
    }

    return barHtml + notice + listHtml +
      '<p class="hint">评价已由 AI 进行精准自然语言重写并归纳语义标签；课程标签支持父子包含（如选「微积分」同时涵盖「微积分Ⅰ/Ⅱ」），无课程标签的通用评价自动附在末尾。</p>';
  }

  /* 履历条目 */
  var RESUME_SEP = ' · ';
  var WHEN_RE = /^\d{4}(?:[.\-/年]\d{1,2}月?){0,2}(?:\s*[–—\-~至]\s*(?:\d{4}(?:[.\-/年]\d{1,2}月?){0,2}|至今|现在|今))?$/;

  function resumeSection(title, val, asList) {
    var items = (Array.isArray(val) ? val : [val]).filter(function (x) {
      return x && String(x).trim();
    });
    if (!items.length) return '';
    var body;
    if (asList) {
      body = '<ul class="rs-list">' + items.map(function (x) {
        var s = String(x);
        var i = s.indexOf(RESUME_SEP);
        if (i > 0 && WHEN_RE.test(s.slice(0, i))) {
          return '<li><span class="when">' + esc(s.slice(0, i)) + '</span>' +
            '<span class="what">' + esc(s.slice(i + RESUME_SEP.length)) + '</span></li>';
        }
        return '<li><span class="what">' + esc(s) + '</span></li>';
      }).join('') + '</ul>';
    } else {
      body = items.map(function (x) { return '<p>' + esc(x) + '</p>'; }).join('');
    }
    return '<section class="rs"><h5>' + esc(title) + '</h5>' + body + '</section>';
  }

  function resumeBody(fac) {
    if (!fac) {
      return '<div class="message info">未收录这位老师的官方主页信息。电子科技大学教师主页并非每位老师都有站点，或姓名未能与主页对应；其评价数据不受影响。</div>';
    }
    var out = [];
    out.push(resumeSection('个人简介', fac.intro, false));
    out.push(resumeSection('研究方向', fac.research_field || fac.research, true));
    out.push(resumeSection('教育经历', fac.edu, true));
    out.push(resumeSection('工作经历', fac.work, true));
    out.push(resumeSection('社会兼职', fac.social, true));
    out.push(resumeSection('科研团队', fac.team, true));
    out.push(resumeSection('曾获荣誉', fac.honor, true));
    out.push(resumeSection('获奖信息', fac.awards, true));
    if (!out.join('')) {
      out.push('<div class="message">这位老师的主页未公开可提取的履历内容。</div>');
    }
    return out.join('');
  }

  /* ---------------- 补充评价（giscus） ---------------- */
  var GISCUS = {
    repo: 'alloverzyt/UESTC_teacher_DB',
    repoId: 'R_kgDOUX4K7A',
    category: 'Announcements',
    categoryId: 'DIC_kwDOUX4K7M4DJ-NQ'
  };

  function giscusTheme() {
    return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  }

  function mountGiscus(term) {
    var box = document.getElementById('giscus-box');
    if (!box) return;
    box.innerHTML = '';
    var s = document.createElement('script');
    s.src = 'https://giscus.app/client.js';
    s.async = true;
    s.crossOrigin = 'anonymous';
    var attrs = {
      'data-repo': GISCUS.repo,
      'data-repo-id': GISCUS.repoId,
      'data-category': GISCUS.category,
      'data-category-id': GISCUS.categoryId,
      'data-mapping': 'specific',
      'data-term': term,
      'data-strict': '1',
      'data-reactions-enabled': '0',
      'data-emit-metadata': '0',
      'data-input-position': 'top',
      'data-theme': giscusTheme(),
      'data-lang': 'zh-CN',
      'data-loading': 'eager'
    };
    Object.keys(attrs).forEach(function (k) { s.setAttribute(k, attrs[k]); });
    box.appendChild(s);
  }

  if (window.matchMedia) {
    var mqDark = window.matchMedia('(prefers-color-scheme: dark)');
    var syncGiscusTheme = function () {
      var f = document.querySelector('iframe.giscus-frame');
      if (!f || !f.contentWindow) return;
      f.contentWindow.postMessage({ giscus: { setConfig: { theme: giscusTheme() } } }, 'https://giscus.app');
    };
    if (mqDark.addEventListener) mqDark.addEventListener('change', syncGiscusTheme);
    else if (mqDark.addListener) mqDark.addListener(syncGiscusTheme);
  }

  function giscusSection(name) {
    return '<div class="block-head">补充评价<span class="sub">用 GitHub 账号登录后发表</span></div>' +
      '<div class="segment">' +
        '<p class="hint" style="margin:0 0 .9em">每位老师对应一个讨论串，在这里发表的评论会自动归到' +
          esc(name) + '老师名下，并同步到仓库的 ' +
          '<a href="https://github.com/alloverzyt/UESTC_teacher_DB/discussions" target="_blank" rel="noopener">Discussions</a>。' +
          '评论属个人观点，不代表本站立场；带骚扰、人身攻击或隐私信息的内容会被删除。</p>' +
        '<div class="giscus" id="giscus-box"></div>' +
        '<p class="hint">先在评论框上方点「使用 GitHub 登录」完成授权才能提交。' +
          '如果评论框加载不出来，可直接到 <a href="https://github.com/alloverzyt/UESTC_teacher_DB/discussions" target="_blank" rel="noopener">GitHub Discussions</a> ' +
          '搜索「' + esc(name) + '」留言。</p>' +
      '</div>';
  }

  function bindTeacherReviewEvents(t, name, activeCourse) {
    var seg = document.getElementById('teacher-reviews');
    if (!seg) return;
    seg.innerHTML = reviewBody(t, activeCourse);
    seg.querySelectorAll('[data-filter-course]').forEach(function (btn) {
      btn.onclick = function () {
        var next = this.getAttribute('data-filter-course');
        bindTeacherReviewEvents(t, name, next);
      };
    });
    Array.prototype.forEach.call(seg.querySelectorAll('.copy'), function (btn) {
      btn.onclick = function () {
        var txt = this.getAttribute('data-copy');
        var self = this;
        var done = function () {
          self.textContent = '已复制'; self.classList.add('done');
          setTimeout(function () { self.textContent = '复制'; self.classList.remove('done'); }, 1200);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(done, function () {});
        } else {
          var ta = document.createElement('textarea');
          ta.value = txt; document.body.appendChild(ta); ta.select();
          try { document.execCommand('copy'); done(); } catch (e) {}
          document.body.removeChild(ta);
        }
      };
    });
  }

  function renderTeacher(name, initialCourse) {
    revision++;
    const t = byName.get(name), fac = faculty.faculty[name];
    if (!t) {
      app.innerHTML = '<a class="back" href="#/">← 返回检索</a>' +
        '<div class="message error"><b>未收录老师「' + esc(name) + '」</b><br>' +
        '可能是名字写法不同，建议返回用首字母搜索。</div>';
      return;
    }

    // 如果 URL 传入了课程标签，且该老师下有对应评价标签则自动预选
    var activeCourse = '';
    if (initialCourse && t.courseTagCounts) {
      var targetKey = search.courseKey(initialCourse);
      var hit = (t.courseTags || []).find(function (ct) {
        return search.courseKey(ct) === targetKey && (t.courseTagCounts[ct] || 0) > 0;
      });
      if (hit) activeCourse = hit;
    }

    var photo = (fac && fac.avatar && location.hostname !== '127.0.0.1')
      ? '<img class="tphoto" src="' + esc(fac.avatar) + '" alt="' + esc(t.name) +
        ' 老师的照片" loading="lazy" referrerpolicy="no-referrer" ' +
        'onerror="this.parentNode.removeChild(this)">'
      : '';

    app.innerHTML = [
      '<a class="back" href="#/">← 返回检索</a>',
      '<div class="block-head">教师信息<span class="sub">' +
        (fac && fac.school ? esc(fac.school) : '') + '</span></div>',
      '<div class="segment' + (photo ? ' has-photo' : '') + '">' + photo +
        '<div class="tinfo">' + infoTable(t, fac) + '</div></div>',

      '<div class="block-head">学生评价<span class="sub">共 ' + t.stats.count + ' 条 · ' +
        (t.courses || []).length + ' 门课程</span>' +
        '<span style="margin-left:auto">' + toggleHtml('toggle-neg', '显示负面标签') + '</span></div>',
      '<div class="segment" id="teacher-reviews"></div>',

      '<div class="block-head">教师履历<a class="sub" target="_blank" rel="noopener noreferrer" href="https://faculty.uestc.edu.cn/' +
        (fac && fac.slug ? encodeURIComponent(fac.slug) + '/' : '') + '">' +
        (fac && fac.slug ? '查看教师个人主页 ↗' : '电子科技大学教师主页 ↗') + '</a></div>',
      '<div class="segment">' + resumeBody(fac) + '</div>',

      giscusSection(t.name)
    ].join('\n');

    bindTeacherReviewEvents(t, name, activeCourse);

    if (location.hostname === '127.0.0.1') {
      const section = document.getElementById('giscus-box').parentElement;
      section.previousElementSibling.textContent = '补充评价';
      section.innerHTML = '<p>本地私有版不连接公开评论区。</p>';
    } else mountGiscus(t.name);

    document.getElementById('toggle-neg').onchange = function () {
      state.showNeg = this.checked;
      if (!state.showNeg) {
        state.tags = state.tags.filter(function (g) { return !isNeg(g); });
      }
      renderTeacher(name, activeCourse);
    };
  }

  function renderNotes() {
    app.innerHTML = '<a class="back" href="#/">← 返回检索</a><div class="block-head">其他课程建议<span class="sub">未记录授课老师的课程</span></div>' +
      '<div class="segment"><div class="input"><textarea id="course-q" rows="1" aria-label="查课程建议" placeholder="输入课程名或关键词"></textarea></div>' +
      '<p class="hint">已记录授课老师的课程建议均已自动归属至对应老师名下；此处仅保留尚未收录授课老师名单的课程经验。</p></div>' +
      '<p class="hint" id="note-stat" role="status"></p><div id="notes"></div><div id="next"></div>';
    const q = document.getElementById('course-q'), list = document.getElementById('notes');
    const stat = document.getElementById('note-stat'), more = document.getElementById('next');
    async function load(offset) {
      const id = ++revision;
      try {
        const term = q.value.normalize('NFKC').toLowerCase().trim();
        const matches = db.notes.filter(n => n.course.normalize('NFKC').toLowerCase().includes(term) || n.text.toLowerCase().includes(term));
        const result = { total: matches.length, items: matches.slice(offset, offset + 15) };
        if (id !== revision) return;
        if (!offset) list.innerHTML = '';
        stat.textContent = '共 ' + result.total + ' 条其他课程建议';
        list.insertAdjacentHTML('beforeend', result.items.map(n => {
          var lbls = labelsHtml(n.tags || [], null, 0);
          var cPills = (n.courseTags || [n.course]).map(ct => courseTagHtml(ct)).join('');
          return '<div class="segment plain note-card"><div class="note-head"><b>' + esc(n.course) + '</b><div class="course-pills">' + cPills + '</div></div>' +
            '<p>' + esc(n.text) + '</p>' + (lbls ? '<div class="labels">' + lbls + '</div>' : '') + '</div>';
        }).join(''));
        const next = offset + result.items.length;
        more.innerHTML = next < result.total ? '<button class="more">显示更多</button>' : '';
        if (more.firstChild) more.firstChild.onclick = () => load(next);
      } catch (e) { if (id === revision) stat.textContent = e.message; }
    }
    q.oninput = () => { clearTimeout(timer); revision++; more.innerHTML = ''; timer = setTimeout(() => load(0), 200); };
    load(0);
  }

  /* ---------------- 关于页 ---------------- */
  function renderAbout() {
    app.innerHTML = [
      '<a class="back" href="#/">← 返回检索</a>',
      '<div class="block-head">关于本站</div>',
      '<div class="segment about">',
      '  <p>输入老师姓名、全拼、首字母或课程名，即可查看该老师的往届课程评价与官方履历。也可一次粘贴多位老师姓名进行横向对比，并通过课程标签精准筛选。</p>',
      '  <p><a href="media/uestc-teacher-db.mp4?v=5" target="_blank" rel="noopener">观看 44 秒功能演示：选课，选谁？（1440p）</a></p>',
      '  <h3>数据概览 · v' + esc(META.version) + '</h3>',
      kv([
        ['生成时间', esc(META.generated)],
        ['收录老师', META.teacherCount + ' 位（其中有评价 ' + reviewedCount + ' 位）'],
        ['收录课程', META.courseCount + ' 门'],
        ['评价条数', META.entryCount + ' 条（全量 AI 自然语言重写）'],
        ['其他课程建议', '<a href="#/notes">' + META.noteCount + ' 条 · ' + META.noteCourses + ' 门未收录老师课程</a>'],
        ['教师履历', (FMETA.count || 0) + ' 位老师 · <a href="https://faculty.uestc.edu.cn/" target="_blank" rel="noopener noreferrer">电子科技大学教师主页 ↗</a>']
      ]),
      '  <h3>免责声明</h3>',
      '  <p>' + esc(META.disclaimer) + '</p>',
      '  <ul>',
      '    <li><strong>AI 精准重写与语义标签</strong>：每条往届评价均经自然语言清洗与语义打标，保留具体事实并消除碎片歧义，但仍可能存在偏差，请结合当期大纲判断。</li>',
      '    <li><strong>课程标签包含关系</strong>：父级课程标签自动包含细分课程（如「微积分」包含「微积分Ⅰ」「微积分Ⅱ」），未标课程的通用评价附在筛选结果末尾。</li>',
      '    <li><strong>负面标签默认开启</strong>：可在检索页、批量对比页或老师页通过「显示负面标签」开关随时切换。</li>',
      '    <li><strong>同名合并</strong>：同名老师默认视作同一人，仅当明显为两人时另行区分。</li>',
      '    <li>线上留言通过 GitHub Discussions 公开发表，需登录。公开评论不计入上方「评价数」统计。</li>',
      '  </ul>',
      '  <p class="meta-line">站点名称：UESTC_teacher_DB</p>',
      '</div>'
    ].join('\n');
  }

  /* ---------------- 路由 ---------------- */
  function route() {
    clearTimeout(timer); revision++;
    var rawHash = location.hash.replace(/^#/, '') || '/';
    var qIdx = rawHash.indexOf('?');
    var h = qIdx >= 0 ? rawHash.slice(0, qIdx) : rawHash;
    var params = new URLSearchParams(qIdx >= 0 ? rawHash.slice(qIdx + 1) : '');
    var m = h.match(/^\/t\/(.+)$/);
    var isAbout = h === '/about';
    const isNotes = h === '/notes';
    document.getElementById('nav-notes').classList.toggle('active', isNotes);
    document.getElementById('dnav-notes').classList.toggle('active', isNotes);
    document.getElementById('nav-home').classList.toggle('active', !m && !isAbout && !isNotes);
    document.getElementById('nav-about').classList.toggle('active', isAbout);
    document.getElementById('dnav-home').classList.toggle('active', !m && !isAbout && !isNotes);
    document.getElementById('dnav-about').classList.toggle('active', isAbout);

    if (m) renderTeacher(decodeURIComponent(m[1]), params.get('course') || '');
    else if (isAbout) renderAbout();
    else if (isNotes) renderNotes();
    else renderHome();
    window.scrollTo(0, 0);
  }

  /* 窄屏抽屉 */
  var rootEl = document.documentElement;
  document.getElementById('burger').onclick = function () { rootEl.classList.toggle('drawer-open'); };
  document.getElementById('dimmer').onclick = function () { rootEl.classList.remove('drawer-open'); };
  document.getElementById('drawer').onclick = function (e) { if (e.target.closest('a')) rootEl.classList.remove('drawer-open'); };

  /* 提示条 */
  (function () {
    var notice = document.getElementById('notice');
    if (!notice) return;
    var KEY = 'uestc-notice-hidden';
    var tmr = null;
    var collapse = function (remember) {
      if (tmr) { clearTimeout(tmr); tmr = null; }
      if (notice.classList.contains('collapsed')) return;
      notice.classList.add('collapsed');
      setTimeout(function () { notice.hidden = true; }, 420);
      if (remember) { try { localStorage.setItem(KEY, '1'); } catch (e) {} }
    };
    try { if (localStorage.getItem(KEY) === '1') { notice.hidden = true; return; } } catch (e) {}
    var x = document.getElementById('notice-x');
    if (x) x.onclick = function () { collapse(true); };
    tmr = setTimeout(function () { collapse(false); }, 2000);
  })();

  document.getElementById('footer-meta').textContent =
    'v' + META.version + ' · 数据生成于 ' + META.generated + ' · 收录 ' + META.teacherCount + ' 位老师 / ' +
    META.courseCount + ' 门课程 / ' + META.entryCount + ' 条评价 · 内容仅供参考';

  window.addEventListener('hashchange', route);
  route();
})();
