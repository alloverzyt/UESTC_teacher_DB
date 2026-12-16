/* UESTC_teacher_DB — 前端检索（零依赖，纯静态）
   外观与交互对齐 OIerDb：固定顶栏 + 附接标题/分段 + very basic 表格 + 滑块开关。 */
(function () {
  'use strict';

  var DATA = window.UESTC_DB;
  var app = document.getElementById('app');
  if (!DATA) {
    app.innerHTML = '<div class="message error"><b>数据未加载</b><br>' +
      '请确认 data/teachers.js 存在（先运行 tools/build_data.py）。</div>';
    return;
  }

  var META = DATA.meta;
  var TEACHERS = DATA.teachers;
  var FMETA = (window.UESTC_FACULTY && window.UESTC_FACULTY.meta) || {};
  var FACULTY = (window.UESTC_FACULTY && window.UESTC_FACULTY.faculty) || {};

  var POS = ['推荐', '讲课好', '老师人好', '给分高', '不点名', '作业少'];
  var NEG = ['避雷', '给分低', '念PPT', '作业多', '常点名', '上课水'];

  var CATEGORIES = META.categories || [];
  var reviewedCount = TEACHERS.filter(function (t) { return t.stats.count > 0; }).length;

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
  /* 统一按「显示负面标签」开关过滤标签 */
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

  /* ---------------- 标签统计 ---------------- */
  var tagTeacherCount = {};
  TEACHERS.forEach(function (t) {
    (t.tags || []).forEach(function (g) {
      tagTeacherCount[g] = (tagTeacherCount[g] || 0) + 1;
    });
  });
  var ALL_TAGS = Object.keys(tagTeacherCount).sort(function (a, b) {
    return (tagTeacherCount[b] - tagTeacherCount[a]) || a.localeCompare(b, 'zh');
  });

  /* ---------------- 全局状态 ---------------- */
  var state = {
    q: '',
    onlyReviewed: false,   /* 默认展示全部老师，有评价的排在前面 */
    tags: [],
    category: '',
    filtersOpen: false,
    limit: 40,
    showNeg: false      /* 「显示负面标签」默认关闭 */
  };

  /* ---------------- 检索 ---------------- */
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

  function filtered() {
    var q = state.q;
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
        var has = false;
        for (var k = 0; k < t.entries.length; k++) {
          if (t.entries[k].category === state.category) { has = true; break; }
        }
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

  /* ---------------- 首页 ---------------- */
  function renderHome() {
    app.innerHTML = [
      '<div class="block-head">教师检索<span class="sub">姓名 / 全拼 / 首字母</span></div>',
      '<div class="segment">',
      '  <div class="input">',
      '    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
      '    <input id="q" type="search" autocomplete="off" spellcheck="false" aria-label="老师姓名、全拼或首字母" placeholder="如 李红 / lihong / lh">',
      '    <button class="clear-btn" id="clr" title="清空">×</button>',
      '  </div>',
      '  <div class="toolbar">',
      '    <div class="btns">',
      '      <button id="seg-rev" class="' + (state.onlyReviewed ? 'on' : '') + '">只看有评价</button>',
      '      <button id="seg-all" class="' + (state.onlyReviewed ? '' : 'on') + '">全部老师</button>',
      '    </div>',
      '    <button id="filters-btn" aria-controls="filters" aria-expanded="' + state.filtersOpen + '">筛选</button>',
      '    <div id="filters">',
      '      <select class="dropdown" aria-label="课程分类" id="cat"></select>',
      '      ' + toggleHtml('toggle-neg', '显示负面标签'),
      '      <div class="labels pick" id="tagchips"></div>',
      '    </div>',
      '  </div>',
      '</div>',
      '<p class="hint" id="rstat"></p>',
      '<div id="tlist"></div>',
      '<div id="more-wrap"></div>',
      '<p class="hint">支持 <code>李红</code> 中文、<code>lihong</code> 全拼、<code>lh</code> 首字母；点击标签可叠加筛选。负面标签默认隐藏，可用「显示负面标签」开关查看。</p>'
    ].join('\n');

    var input = document.getElementById('q');
    input.value = state.q;

    document.getElementById('filters-btn').onclick = function () {
      state.filtersOpen = !state.filtersOpen;
      this.setAttribute('aria-expanded', state.filtersOpen);
    };

    var cat = document.getElementById('cat');
    cat.innerHTML = '<option value="">全部分类</option>' +
      CATEGORIES.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('');
    cat.value = state.category;

    var shownTags = ALL_TAGS.filter(function (g) { return state.showNeg || !isNeg(g); });
    document.getElementById('tagchips').innerHTML = shownTags.map(function (g) {
      return '<button class="label ' + polarity(g) + (state.tags.indexOf(g) >= 0 ? ' on' : '') +
        '" data-tag="' + esc(g) + '">' + esc(g) + '<span class="n">' + tagTeacherCount[g] + '</span></button>';
    }).join('') || '<span class="hint" style="margin:0">暂无标签</span>';

    var clr = document.getElementById('clr');
    clr.className = 'clear-btn' + (state.q ? ' on' : '');

    input.oninput = function () {
      state.q = this.value.trim().toLowerCase();
      state.limit = 40;
      clr.className = 'clear-btn' + (state.q ? ' on' : '');
      paint();
    };
    input.onkeydown = function (e) {
      if (e.key === 'Enter') {
        var list = filtered();
        if (list.length) location.hash = '#/t/' + encodeURIComponent(list[0].name);
      }
    };
    clr.onclick = function () {
      state.q = ''; state.limit = 40;
      input.value = ''; this.className = 'clear-btn'; input.focus(); paint();
    };
    document.getElementById('seg-rev').onclick = function () {
      if (!state.onlyReviewed) { state.onlyReviewed = true; state.limit = 40; renderHome(); }
    };
    document.getElementById('seg-all').onclick = function () {
      if (state.onlyReviewed) { state.onlyReviewed = false; state.limit = 40; renderHome(); }
    };
    cat.onchange = function () { state.category = this.value; state.limit = 40; paint(); };

    document.getElementById('toggle-neg').onchange = function () {
      state.showNeg = this.checked;
      /* 关掉时同步清掉已选中的负面标签，避免筛出空结果 */
      if (!state.showNeg) {
        state.tags = state.tags.filter(function (g) { return !isNeg(g); });
      }
      state.limit = 40;
      renderHome();
    };

    document.getElementById('tagchips').onclick = function (e) {
      var b = e.target.closest('button.label');
      if (!b) return;
      var g = b.getAttribute('data-tag');
      var i = state.tags.indexOf(g);
      if (i >= 0) state.tags.splice(i, 1); else state.tags.push(g);
      state.limit = 40;
      b.classList.toggle('on');
      paint();
    };

    document.getElementById('tlist').onclick = function (e) {
      var tr = e.target.closest('tr.link');
      if (!tr) return;
      location.hash = '#/t/' + encodeURIComponent(tr.getAttribute('data-name'));
    };

    paint();
    if (state.q && !window.matchMedia('(max-width: 767px)').matches) {
      input.focus(); input.setSelectionRange(state.q.length, state.q.length);
    }
  }

  function paint() {
    var list = filtered();
    var show = list.slice(0, state.limit);
    var nFilters = state.tags.length + (state.category ? 1 : 0);
    document.getElementById('filters-btn').textContent = '筛选' + (nFilters ? ' · ' + nFilters : '');

    document.getElementById('rstat').innerHTML = '<b style="color:var(--fg)">共 ' + list.length +
      ' 位老师</b>' + (state.q
        ? ' · 匹配「' + esc(state.q) + '」'
        : (state.onlyReviewed
            ? ' · 已收录 ' + reviewedCount + ' 位有评价老师'
            : ' · 其中 ' + reviewedCount + ' 位有评价原文'));

    var box = document.getElementById('tlist');
    if (!list.length) {
      box.innerHTML = '<div class="empty"><b>没有找到匹配的老师</b>' +
        '试试只输入姓氏、全拼或首字母，或清除已选的标签与分类。</div>';
    } else {
      box.innerHTML = '<div class="table-wrap"><table class="very-basic">' +
        '<thead><tr><th>姓名</th><th>授课课程</th>' +
        '<th class="hide-sm">标签</th><th class="num">评价数</th></tr></thead><tbody>' +
        show.map(function (t) {
          var lbls = labelsHtml(t.tags, null, 4) || '<span style="color:var(--fg-weak)">—</span>';
          var sub = t.courses.length
            ? esc(t.courses.slice(0, 3).join('、')) +
              (t.courses.length > 3 ? ' 等 ' + t.courses.length + ' 门' : '')
            : '<span style="color:var(--fg-weak)">暂无课程信息</span>';
          return '<tr class="link" data-name="' + esc(t.name) + '">' +
            '<td class="name-cell"><a href="#/t/' + encodeURIComponent(t.name) + '">' + esc(t.name) + '</a></td>' +
            '<td><div class="sub-line">' + sub + '</div></td>' +
            '<td class="hide-sm cell-labels"><div class="labels">' + lbls + '</div></td>' +
            '<td class="num">' + t.stats.count + '</td>' +
          '</tr>';
        }).join('') + '</tbody></table></div>';
    }

    var mw = document.getElementById('more-wrap');
    if (list.length > state.limit) {
      mw.innerHTML = '<button class="more" id="more">显示更多（还有 ' + (list.length - state.limit) + ' 位）</button>';
      document.getElementById('more').onclick = function () { state.limit += 60; paint(); };
    } else {
      mw.innerHTML = '';
    }
  }

  /* ---------------- 老师页 ---------------- */
  function findTeacher(name) {
    for (var i = 0; i < TEACHERS.length; i++) {
      if (TEACHERS[i].name === name) return TEACHERS[i];
    }
    return null;
  }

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
    rows.push(['评价收录', t.stats.count + ' 条评价 · ' + t.courses.length + ' 门课程']);
    var lbls = labelsHtml(t.tags, t.tagCounts, 0);
    rows.push(['高频标签', lbls ? '<div class="labels">' + lbls + '</div>'
      : '<span style="color:var(--fg-weak)">暂无</span>']);
    return kv(rows);
  }

  function reviewBody(t) {
    var groups = [], idx = {};
    t.entries.forEach(function (e) {
      var key = e.category + '|' + e.course;
      if (!(key in idx)) {
        idx[key] = groups.length;
        groups.push({ course: e.course, category: e.category, items: [] });
      }
      groups[idx[key]].items.push(e);
    });

    if (!groups.length) {
      return '<div class="empty"><b>这位老师暂无评价原文</b>' +
        '文档中只登记了其授课信息，评价栏为空。</div>';
    }

    var body = groups.map(function (g) {
      return '<div class="course-block">' +
        '<div class="course-head"><span class="course-name">' + esc(g.course) + '</span>' +
          '<span class="label">' + esc(g.category) + '</span>' +
          '<span class="cnt">' + g.items.length + ' 条</span></div>' +
        g.items.map(function (e) {
          var lbls = labelsHtml(e.tags || [], null, 0);
          return '<div class="quote"><p>' + esc(e.text) + '</p>' +
            (lbls ? '<div class="labels">' + lbls + '</div>' : '') +
            (e.sources && e.sources.length ? '<small class="source">来源：' + esc(e.sources.join('、')) + '</small>' : '') +
            '<button class="copy" data-copy="' + esc(e.text) + '">复制</button></div>';
        }).join('') +
      '</div>';
    }).join('');

    var hidden = hiddenNegCount(t.tags);
    var notice = (!state.showNeg && hidden)
      ? '<div class="message warn">已隐藏 ' + hidden + ' 个负面标签（如「避雷」「给分低」）。' +
        '打开上方「显示负面标签」即可查看。</div>'
      : '';

    return notice + body +
      '<p class="hint">标签由程序按关键词自动归纳，评价摘录仅供参考。</p>';
  }

  /* 履历条目：日期与单位在构建期以「 · 」分段，这里拆成左右两栏更好读 */
  var RESUME_SEP = ' · ';
  /* 只有左边一格确实是起止时间时才分两栏（「2013.12–2015.1 · 美国休斯敦大学」）；
     「英国格拉斯哥卡尼多利亚大学 · 动力学与控制研究所 · 访问学者」左边是单位名，
     挤进 9.5em 的日期栏会折成一列碎字，整条放正文更通顺 */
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
      return '<div class="message info">未收录这位老师的官方主页信息。' +
        '电子科技大学教师主页并非每位老师都有站点，或姓名未能与主页对应；其评价数据不受影响。</div>';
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
    out.push('<p class="hint">资料来自 <a href="' + esc(FMETA.source || 'https://faculty.uestc.edu.cn/') +
      '" target="_blank" rel="noopener">电子科技大学教师主页</a>，联系方式等隐私字段已剔除。</p>');
    return out.join('');
  }

  /* ---------------- 补充评价（giscus，评论存于仓库 Discussions） ----------------
     每位老师对应一个 Discussion，标题即老师姓名（mapping = specific），
     因此在本页发表的评论会自动归到该老师名下，无需后端。 */
  var GISCUS = {
    repo: 'alloverzyt/UESTC_teacher_DB',
    repoId: 'R_kgDOUX4K7A',
    category: 'Announcements',
    categoryId: 'DIC_kwDOUX4K7M4DJ-NQ'
  };

  function giscusTheme() {
    return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)
      ? 'dark' : 'light';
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

  /* 系统深浅色切换时同步 giscus 主题 */
  if (window.matchMedia) {
    var mqDark = window.matchMedia('(prefers-color-scheme: dark)');
    var syncGiscusTheme = function () {
      var f = document.querySelector('iframe.giscus-frame');
      if (!f || !f.contentWindow) return;
      f.contentWindow.postMessage(
        { giscus: { setConfig: { theme: giscusTheme() } } }, 'https://giscus.app');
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
          '如果评论框加载不出来、或点了「评论」毫无反应（常见原因：GitHub 加速器把 api.github.com 劫持到本机 127.0.0.1，' +
          '浏览器禁止公网页面访问回环地址；或浏览器拦截第三方 Cookie），' +
          '可直接到 <a href="https://github.com/alloverzyt/UESTC_teacher_DB/discussions" target="_blank" rel="noopener">GitHub Discussions</a> ' +
          '搜索「' + esc(name) + '」留言。</p>' +
      '</div>';
  }

  function renderTeacher(name) {
    var t = findTeacher(name);
    if (!t) {
      app.innerHTML = '<a class="back" href="#/">← 返回检索</a>' +
        '<div class="message error"><b>未收录老师「' + esc(name) + '」</b><br>' +
        '可能是名字写法不同，建议返回用首字母搜索。</div>';
      return;
    }

    var fac = FACULTY[name] || null;
    var photo = (fac && fac.avatar)
      ? '<img class="tphoto" src="' + esc(fac.avatar) + '" alt="' + esc(t.name) +
        ' 老师的照片" loading="lazy" referrerpolicy="no-referrer" ' +
        'onerror="this.parentNode.removeChild(this)">'
      : '';

    app.innerHTML = [
      '<a class="back" href="#/">← 返回检索</a>',
      '<div class="block-head">教师信息<span class="sub">' +
        (fac && fac.school ? esc(fac.school) : '收录自课程评价文档') + '</span></div>',
      '<div class="segment' + (photo ? ' has-photo' : '') + '">' + photo +
        '<div class="tinfo">' + infoTable(t, fac) + '</div></div>',

      '<div class="block-head">学生评价<span class="sub">共 ' + t.stats.count + ' 条原文 · ' +
        t.courses.length + ' 门课程</span>' +
        '<span style="margin-left:auto">' + toggleHtml('toggle-neg', '显示负面标签') + '</span></div>',
      '<div class="segment">' + reviewBody(t) + '</div>',

      '<div class="block-head">教师履历<span class="sub">电子科技大学教师主页</span></div>',
      '<div class="segment">' + resumeBody(fac) + '</div>',

      giscusSection(t.name)
    ].join('\n');

    mountGiscus(t.name);

    document.getElementById('toggle-neg').onchange = function () {
      state.showNeg = this.checked;
      if (!state.showNeg) {
        state.tags = state.tags.filter(function (g) { return !isNeg(g); });
      }
      renderTeacher(name);
    };

    Array.prototype.forEach.call(app.querySelectorAll('.copy'), function (btn) {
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

  /* ---------------- 关于页 ---------------- */
  function renderAbout() {
    var sources = META.sources && META.sources.length ? META.sources.map(function (s) {
      return esc(s.name) + '（' + esc(s.count) + ' 条）';
    }).join('<br>') : esc(META.source);
    app.innerHTML = [
      '<a class="back" href="#/">← 返回检索</a>',
      '<div class="block-head">关于本站</div>',
      '<div class="segment about">',
      '  <p>输入老师姓名、全拼或首字母，即可查看该老师的往届课程评价与官方履历。' +
        '界面参考 <a href="https://github.com/OIerDb-ng/OIerDb" target="_blank" rel="noopener">OIerDb</a> ' +
        '的检索形态：数据与前端分离，构建期产出一份静态数据，前端纯本地检索，无后端、无追踪。</p>',
      '  <h3>数据概览</h3>',
      kv([
        ['评价来源', sources],
        ['生成时间', esc(META.generated)],
        ['收录老师', META.teacherCount + ' 位（其中有评价原文 ' + reviewedCount + ' 位）'],
        ['收录课程', META.courseCount + ' 门'],
        ['评价条数', META.entryCount + ' 条'],
        ['课程分类', CATEGORIES.map(esc).join('、')],
        ['官方履历', (FMETA.count || 0) + ' 位老师的教师主页信息' +
          (FMETA.source ? '，来自 <a href="' + esc(FMETA.source) + '" target="_blank" rel="noopener">' +
            esc(FMETA.source) + '</a>' : '')]
      ]),
      '  <h3>免责声明</h3>',
      '  <p>' + esc(META.disclaimer) + '</p>',
      '  <ul>',
      '    <li><strong>标签为机器归纳</strong>：按关键词规则自动匹配，可能出现误判，请以评价原文为准。</li>',
      '    <li><strong>选课评价为往届同学观点</strong>：摘录与课程有关的内容，去除隐私信息及重复，本站不背书。</li>',
      '    <li><strong>负面标签默认隐藏</strong>：可在检索页或老师页用「显示负面标签」开关查看，不影响评价原文的显示。</li>',
      '    <li><strong>同名合并</strong>：同名老师默认视作同一人，仅当明显为两人时另行区分。</li>',
      '    <li><strong>补充评价需登录</strong>：老师页底部的评论区由 GitHub Discussions 承载，' +
        '需用 GitHub 账号登录后发表；评论不计入上方「评价数」统计。</li>',
      '    <li><strong>仅供参考</strong>：请结合课程大纲、个人规划综合判断，请勿据此对老师作出人身攻击。</li>',
      '  </ul>',
      '  <h3>数据来源与更新</h3>',
      '  <p>评价来自同学分享的选课交流表和往届选课指南、建议。同一条评价可能出现在多份资料中，合并后保留各个来源，' +
        '因此各来源条数之和可能高于评价总数。教师履历来自学校教师主页，仅保留职称、学位、简介、获奖等公开信息，' +
        '联系方式等隐私字段已在构建期剔除。更新时将资料放回知识库，依次运行 ' +
        '<code>python tools/build_data.py</code>、<code>python tools/fetch_faculty.py profiles</code>、' +
        '<code>python tools/fetch_faculty.py build</code> 重新生成静态数据即可。</p>',
      '  <p class="meta-line">站点名称：UESTC_teacher_DB</p>',
      '</div>'
    ].join('\n');
  }

  /* ---------------- 路由 ---------------- */
  function route() {
    var h = location.hash.replace(/^#/, '') || '/';
    var m = h.match(/^\/t\/(.+)$/);
    var isAbout = h === '/about';
    document.getElementById('nav-home').classList.toggle('active', !m && !isAbout);
    document.getElementById('nav-about').classList.toggle('active', isAbout);
    document.getElementById('dnav-home').classList.toggle('active', !m && !isAbout);
    document.getElementById('dnav-about').classList.toggle('active', isAbout);

    if (m) renderTeacher(decodeURIComponent(m[1]));
    else if (isAbout) renderAbout();
    else renderHome();
    window.scrollTo(0, 0);
  }

  /* 窄屏抽屉 */
  var rootEl = document.documentElement;
  document.getElementById('burger').onclick = function () {
    rootEl.classList.toggle('drawer-open');
  };
  document.getElementById('dimmer').onclick = function () {
    rootEl.classList.remove('drawer-open');
  };
  document.getElementById('drawer').onclick = function (e) {
    if (e.target.closest('a')) rootEl.classList.remove('drawer-open');
  };

  /* 提示条：2 秒后自动收起，点 × 立即收起且永久隐藏 */
  (function () {
    var notice = document.getElementById('notice');
    if (!notice) return;
    var KEY = 'uestc-notice-hidden';
    var timer = null;
    var collapse = function (remember) {
      if (timer) { clearTimeout(timer); timer = null; }
      if (notice.classList.contains('collapsed')) return;
      notice.classList.add('collapsed');
      /* 动画结束后彻底移出布局，避免留下不可点的空白 */
      setTimeout(function () { notice.hidden = true; }, 420);
      if (remember) { try { localStorage.setItem(KEY, '1'); } catch (e) {} }
    };
    try {
      if (localStorage.getItem(KEY) === '1') { notice.hidden = true; return; }
    } catch (e) {}
    var x = document.getElementById('notice-x');
    if (x) x.onclick = function () { collapse(true); };
    timer = setTimeout(function () { collapse(false); }, 2000);
  })();

  document.getElementById('footer-meta').textContent =
    '数据生成于 ' + META.generated + ' · 收录 ' + META.teacherCount + ' 位老师 / ' +
    META.courseCount + ' 门课程 / ' + META.entryCount + ' 条评价 · 内容仅供参考';

  window.addEventListener('hashchange', route);
  route();
})();
