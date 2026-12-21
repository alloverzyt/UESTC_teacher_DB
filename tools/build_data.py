# -*- coding: utf-8 -*-
"""
UESTC_teacher_DB 数据生成器

输入: study-kb/data_raw/05_选课新生/选课指南_课程评价.xlsx
输出: 仓库外私有构建目录。完成后运行 node tools/seal.cjs。

用法: python tools/build_data.py
"""
import argparse
import json
import os
import re
import sys
import unicodedata
from collections import OrderedDict
from datetime import datetime
from pathlib import Path

import openpyxl
from pypinyin import Style, lazy_pinyin

ROOT = Path(__file__).resolve().parents[1]
PRIVATE = Path(os.environ.get('UESTC_DB_PRIVATE_DIR', ROOT.parent / 'uestc-private-v3'))
SRC = ROOT.parent / 'study-kb/data_raw/05_选课新生/选课指南_课程评价.xlsx'
GUIDES = {
    'guide2024.json': '2024选课指南（来自学长学姐们的老师评价）.docx',
    'fresh.json': '大一下选课指南.pdf',
    'advice.json': '选课建议i.doc',
    'guide2021.json': '选课指南2021.pdf',
}

SKIP_SHEETS = {"使用说明", "建议与改进"}

# 明显的脏值（老师 / 评价字段通用）
JUNK = {
    "数据", "请输入文本", "暂无", "无", "-", "--", "—", "——", "/", "。", ".",
    "nan", "none", "null", "0", "待定", "未知", "空", "略",
}

NAME_SPLIT = re.compile(r"[;；,，、|/]+")

# ---------------------------------------------------------------- 标签规则
# (标签名, 极性, 关键词列表)
TAG_RULES = [
    ("给分高", "pos", ["给分高", "给分很高", "给分挺高", "给分好", "给分不错", "给分大方",
                      "分数高", "分挺高", "分很高", "给分90", "给分95", "给分100", "满分",
                      "给分超高", "捞", "给分厚道"]),
    ("给分低", "neg", ["给分低", "给分贼低", "给分很差", "给分少", "给分挺低", "给分比较低",
                      "压分", "分低", "给分不高", "给分苛刻", "给分抠"]),
    ("给分一般", "neu", ["给分一般", "给分还行", "给分中规中矩", "给分中等", "给分正常"]),
    ("不点名", "pos", ["不点名", "从不点名", "几乎不点名", "基本不点名", "不查考勤", "不考勤"]),
    ("偶尔点名", "neu", ["偶尔点名", "偶尔点", "偶尔签到", "不经常点名", "点名不多", "偶尔查"]),
    ("常点名", "neg", ["经常点名", "每次都点名", "每节课点名", "点名频繁", "必点名",
                      "每节课都点", "节节课点", "堂堂点名", "点名多"]),
    ("有签到", "neu", ["签到", "云班课", "雨课堂", "学习通", "超星", "扫码", "定位签到",
                      "蓝牙签到", "考勤", "打卡"]),
    ("讲课好", "pos", ["讲得好", "讲的很不错", "讲得很好", "讲的很好", "讲得不错", "讲课不错",
                      "幽默", "风趣", "讲得清楚", "讲课清楚", "讲得细", "讲课很细", "干货",
                      "认真负责", "讲得好", "教学水平高", "思路清晰", "受益匪浅"]),
    ("念PPT", "neg", ["ppt战士", "念ppt", "照本宣科", "读ppt", "只会念", "纯ppt", "念稿",
                     "照着ppt", "念了一节课"]),
    ("作业多", "neg", ["作业多", "作业很多", "作业量大", "作业好多", "作业挺多", "作业不少",
                      "实验多", "课多"]),
    ("作业少", "pos", ["作业少", "作业很少", "没什么作业", "作业不多", "没有作业", "轻松"]),
    ("推荐", "pos", ["推荐", "好评", "强烈建议选", "值得选", "选他", "选她", "不错"]),
    ("避雷", "neg", ["避雷", "慎选", "别选", "不推荐", "后悔", "坑", "千万别选", "不要选",
                    "建议别", "浪费", "离谱", "接受不了"]),
    ("老师人好", "pos", ["人很好", "人挺好", "人不错", "人好说话", "老师很好", "脾气好",
                        "温柔", "和蔼", "nice", "平易近人", "好说话"]),
    ("上课水", "neg", ["挺水", "很水", "比较水", "太水", "贼水", "水课", "纯水", "划水"]),
]

NEG_CHARS = set("不没别无未非莫")


def clean_text(v):
    """归一化空白，返回 str 或 ''。"""
    if v is None:
        return ""
    s = str(v)
    s = s.replace("\u3000", " ").replace("\r", " ").replace("\n", " ")
    s = re.sub(r"\s+", " ", s).strip()
    return s


def is_junk(s):
    return s == "" or s.lower() in JUNK or len(s) <= 1 and s in {"/", ".", "-", "—", "。", "，"}


def norm_key(s):
    """用于去重 / 合并的键：NFKC(全角→半角, 罗马数字→拉丁) + 去空格 + 小写"""
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", s)).lower()


def split_teachers(cell):
    s = clean_text(cell)
    if not s:
        return []
    # 去掉括号备注： 周鹏(教练) -> 周鹏
    s = re.sub(r"[（(][^）)]{0,10}[）)]", "", s)
    out = []
    for part in NAME_SPLIT.split(s):
        p = clean_text(part)
        if not p or p.lower() in JUNK:
            continue
        p = p.strip(" 　·.、")
        if not p:
            continue
        out.append(p)
    return out


def pinyin_of(name):
    """返回 (全拼, 首字母)。纯 ASCII 名字直接用小写自身。"""
    if re.fullmatch(r"[A-Za-z0-9 .\-]+", name):
        base = name.replace(" ", "").lower()
        return base, base
    py = "".join(lazy_pinyin(name, style=Style.NORMAL, errors="ignore"))
    ini = "".join(lazy_pinyin(name, style=Style.FIRST_LETTER, errors="ignore"))
    py = re.sub(r"[^a-z0-9]", "", py.lower())
    ini = re.sub(r"[^a-z0-9]", "", ini.lower())
    return py, ini


def match_tags(text):
    """在一段文本上匹配标签，带否定前缀保护。"""
    low = text.lower()
    hits = set()
    # 独立问卷栏也属于有效反馈，保留原文，不把每个字段拆成一票。
    for field, tag in [(r'点名否：(?:不|否|从不)(?:；|$)', '不点名'),
                       (r'点名否：偶尔', '偶尔点名'), (r'点名否：(?:经常|每次)', '常点名'),
                       (r'给分情况：(?:挺|很|较|比较)?高', '给分高'),
                       (r'给分情况：一般', '给分一般'), (r'给分情况：(?:挺|很|较|比较)?低', '给分低'),
                       (r'^(?:强推|首选|力荐|推荐|好评)[！!。]*$', '推荐')]:
        if re.search(field, text):
            hits.add(tag)
    for tag, _polarity, kws in TAG_RULES:
        for kw in kws:
            k = kw.lower()
            start = 0
            while True:
                i = low.find(k, start)
                if i < 0:
                    break
                start = i + 1
                # 往前找 2 个非空白字符，若命中否定词则跳过
                j, seen = i - 1, 0
                negated = False
                while j >= 0 and seen < 2:
                    if low[j].isspace():
                        j -= 1
                        continue
                    if low[j] in NEG_CHARS:
                        negated = True
                        break
                    seen += 1
                    j -= 1
                if not negated:
                    hits.add(tag)
                    break
    return hits


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--xlsx', type=Path, default=PRIVATE / 'base.xlsx' if (PRIVATE / 'base.xlsx').exists() else SRC)
    args = parser.parse_args()
    xlsx_source = '选课指南_课程评价.xlsx' if args.xlsx.name == 'base.xlsx' else args.xlsx.name
    out_js = PRIVATE / 'teachers-v3.js'
    out_report = PRIVATE / 'build_report.txt'

    wb = openpyxl.load_workbook(args.xlsx, read_only=True, data_only=True)

    # teacher_name -> {courses: [..], entries: [ {course, category, text} ]}
    teachers = OrderedDict()
    course_map = OrderedDict()   # key -> {name, category, teachers:set}
    seen_entry = {}              # (teacher, course_key, text_key) -> entry
    counts = {s: 0 for s in [xlsx_source, *GUIDES.values()]}
    catalog_sources = set()
    links = {}

    stat = {
        "rows_total": 0, "rows_no_teacher": 0, "rows_no_course": 0,
        "entries_raw": 0, "entries_dup": 0, "entries_junk": 0,
    }

    def add(name, course, category, texts, source, page=None):
        ckey = norm_key(course)
        cinfo = course_map.setdefault(ckey, {'name': course, 'category': category, 'teachers': set()})
        if cinfo['category'] == '未分类课程':
            cinfo['category'] = category
        cinfo['teachers'].add(name)
        teacher = teachers.setdefault(name, {'courses': [], 'entries': []})
        if ckey not in teacher['courses']:
            teacher['courses'].append(ckey)
        links.setdefault((name, ckey), set()).add(source)
        for text in texts:
            text = clean_text(text)
            if text and re.search(r'\S+@\S+\.\w+', text):
                raise ValueError(f'{source}: 检测到邮箱，请复核 {name}/{course}')
            if text and re.search(r'(?<!\d)1[3-9]\d{9}(?!\d)', text):
                # 只移除含联系方式的短句，不发布可识别的联系方式。
                parts = re.split(r'(?<=[。！？!?；;])', text)
                text = ''.join(p for p in parts if not re.search(r'(?<!\d)1[3-9]\d{9}(?!\d)', p)).strip()
                if not text:
                    continue
            normalized = norm_key(text)
            # 同一段在不同指南中常有逗号、句号或换行差异；保留数字小数点和正负号。
            key = (name, ckey, re.sub(r'[,。;、!]', '', normalized) or normalized)
            if key not in seen_entry:
                entry = {'course': cinfo['name'], 'category': category, 'text': text, 'sources': []}
                teacher['entries'].append(entry)
                seen_entry[key] = entry
            else:
                stat['entries_dup'] += 1
            sources = seen_entry[key]['sources']
            if source not in sources:
                sources.append(source)
                counts[source] += 1
            if page:
                pages = seen_entry[key].setdefault('pages', {}).setdefault(source, [])
                if page not in pages:
                    pages.append(page)

    unassigned = []
    for sheet in wb.sheetnames:
        if sheet in SKIP_SHEETS:
            continue
        ws = wb[sheet]
        rows = list(ws.iter_rows(values_only=True))
        if not rows:
            continue

        # 定位表头行
        hdr_idx = None
        for i, r in enumerate(rows[:6]):
            if r and clean_text(r[0]) == "课程":
                hdr_idx = i
                break
        if hdr_idx is None:
            print(f"[WARN] 页签 {sheet} 未找到表头，跳过")
            continue

        hdr = rows[hdr_idx]
        eval_cols = [j for j, c in enumerate(hdr)
                     if j > 1 and re.match(r"^(评价|给分)", clean_text(c))]
        if not eval_cols:
            eval_cols = [j for j in range(3, len(hdr))]

        for r in rows[hdr_idx + 1:]:
            stat["rows_total"] += 1
            course_raw = clean_text(r[0]) if len(r) > 0 else ""
            teacher_raw = r[1] if len(r) > 1 else None
            if not course_raw:
                stat["rows_no_course"] += 1
                continue
            names = split_teachers(teacher_raw)
            if not names:
                stat["rows_no_teacher"] += 1
                continue

            texts = []
            for j in eval_cols:
                if j >= len(r):
                    continue
                t = clean_text(r[j])
                if t:
                    stat["entries_raw"] += 1
                if is_junk(t):
                    if t:
                        stat["entries_junk"] += 1
                    continue
                texts.append(t)

            for name in names:
                add(name, course_raw, sheet, [], xlsx_source)
            for text in texts:
                targets = names if len(names) == 1 else [n for n in names if n in text]
                if not targets and len(names) > 1:
                    targets = [n for n in names if text.startswith(n[0]+'老师') and
                               sum(other.startswith(n[0]) for other in names) == 1]
                if not targets:
                    unassigned.append([course_raw,sheet,text,xlsx_source])
                for name in targets:
                    add(name, course_raw, sheet, [text], xlsx_source)

    wb.close()
    for filename, source in GUIDES.items():
        rows = json.loads((PRIVATE / filename).read_text(encoding='utf-8-sig'))
        for i, row in enumerate(rows, 1):
            name, course, category, text = map(clean_text, row)
            if any(is_junk(v) for v in (name, course, category, text)) or re.search(r'1[3-9]\d{9}|\S+@\S+\.\w+', text):
                raise ValueError(f'{filename} 第 {i} 条请复核')
            add(name, course, category, [text], source)

    original = set(links)
    for file in ('sheet.json', 'catalog.json', 'word.json', 'extra-sheet.json', 'extra-guide.json'):
        rows = json.loads((PRIVATE / file).read_text(encoding='utf-8-sig'))
        for i, row in enumerate(rows, 1):
            name, course, category, text, source = map(clean_text, row)
            if any(is_junk(v) for v in (name, course, category, source)) or (text and is_junk(text)):
                raise ValueError(f'{file}: {i} 字段异常')
            if re.search(r'1[3-9]\d{9}|\S+@\S+\.\w+', text):
                raise ValueError(f'{file}: {i} 含联系方式')
            if not text:
                catalog_sources.add(source)
            else:
                counts.setdefault(source, 0)
            add(name, course, category, [text] if text else [], source)
    guide26 = '2026-2027选课指南.pdf'
    counts[guide26] = 0
    guide_notes = []
    for section in 'abcd':
        rows = json.loads((PRIVATE / f'26{section}.json').read_text(encoding='utf-8-sig'))
        for i, (name, course, category, text, page) in enumerate(rows, 1):
            name, course, category, text = map(clean_text, (name, course, category, text))
            if not (isinstance(page, int) and 3 <= page <= 65 and course and category and text) or re.search(r'1[3-9]\d{9}|\S+@\S+\.\w+', text):
                raise ValueError(f'请复核 26{section} 第 {i} 项')
            if name:
                add(name, course, category, [text], guide26, page)
            else:
                guide_notes.append([course, category, text, guide26, page])
    # 不将无具体授课人的课程建议计入任何教师的推荐等级。
    notes = {}
    note_rows = json.loads((PRIVATE / 'course-notes.json').read_text(encoding='utf-8-sig'))
    for row in guide_notes + note_rows + unassigned:
        course, category, text, source = map(clean_text, row[:4])
        if not all((course, category, text, source)) or re.search(r'1[3-9]\d{9}|\S+@\S+\.\w+', text):
            raise ValueError('请复核课程建议')
        ck = norm_key(course)
        key = (ck, re.sub(r'[,。;、!]', '', norm_key(text)) or norm_key(text))
        info = course_map.setdefault(ck, {'name':course,'category':category,'teachers':set()})
        note = notes.setdefault(key, {'course':info['name'],'category':category,'text':text,'sources':[]})
        if source not in note['sources']:
            note['sources'].append(source)
        if len(row) == 5:
            pages = note.setdefault('pages', {}).setdefault(source, [])
            if row[4] not in pages:
                pages.append(row[4])
    catalogs = {s: sum(s in values for values in links.values())
                for s in catalog_sources if s not in counts}

    # ------------------------------------------------------------ 组装输出
    out_teachers = []
    for name, info in teachers.items():
        entries = info["entries"]
        tag_count = {}
        pos = neg = 0
        for e in entries:
            hits = match_tags(e["text"])
            e["tags"] = sorted(hits)
            polarity_seen = set()
            for tag, pol, _ in TAG_RULES:
                if tag in hits:
                    tag_count[tag] = tag_count.get(tag, 0) + 1
                    polarity_seen.add(pol)
            if "pos" in polarity_seen:
                pos += 1
            if "neg" in polarity_seen:
                neg += 1

        # 老师级标签：按出现次数排序，取前 6
        ranked = sorted(tag_count.items(), key=lambda kv: (-kv[1], kv[0]))
        tags = [t for t, _ in ranked[:6]]

        py, ini = pinyin_of(name)
        cnames = [course_map[k]["name"] for k in info["courses"]]
        entries.sort(key=lambda e: (guide26 not in e['sources'], e["category"], norm_key(e["course"])))
        out_teachers.append({
            "name": name,
            "py": py,
            "initials": ini,
            "courses": cnames,
            "categories": sorted({course_map[k]['category'] for k in info['courses']}),
            "courseSources": {course_map[k]['name']: sorted(links[name, k]) for k in info['courses']},
            "tags": tags,
            "tagCounts": tag_count,
            "stats": {"count": len(entries), "positive": pos, "negative": neg},
            "entries": entries,
        })

    out_teachers.sort(key=lambda t: (-t["stats"]["count"], t["name"]))

    out_courses = []
    for ckey, info in course_map.items():
        out_courses.append({
            "name": info["name"],
            "category": info["category"],
            "teachers": sorted(info["teachers"]),
        })
    out_courses.sort(key=lambda c: (c["category"], c["name"]))

    categories = []
    for t in out_teachers:
        for e in t["entries"]:
            if e["category"] not in categories:
                categories.append(e["category"])
    categories.sort()

    data = {
        "meta": {
            "title": "UESTC 教师评价库",
            "source": '、'.join(dict.fromkeys([*counts,*sorted(catalog_sources)])),
            "sources": [{'name': s, 'count': n} for s, n in counts.items()] +
                       [{'name': s, 'count': n, 'kind': 'catalog'} for s,n in sorted(catalogs.items())],
            "version": "3.1.0",
            "noteCount": len(notes),
            "noteCourses": len({k[0] for k in notes}),
            "newAssignments": len(set(links) - original),
            "generated": datetime.now().strftime("%Y-%m-%d %H:%M"),
            "teacherCount": len(out_teachers),
            "courseCount": len(out_courses),
            "entryCount": sum(t["stats"]["count"] for t in out_teachers),
            "categories": categories,
            "disclaimer": "本页内容来自往届选课交流表和选课指南，标签由程序按关键词自动归纳，仅供参考，不代表平台立场。",
        },
        "teachers": out_teachers,
        "courses": out_courses,
        "notes": list(notes.values()),
    }

    out_js.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    out_js.write_text("window.UESTC_DB = " + payload + ";\n", encoding="utf-8")

    lines = [
        "UESTC_teacher_DB 数据生成报告",
        "=" * 46,
        '按来源统计（同一评价可有多个来源）:',
        *(f'  {s}: {n} 条' for s, n in counts.items()),
        *(f'  {s}: {n} 条授课记录' for s, n in catalogs.items()),
        f'新增授课记录: {len(set(links) - original)}',
        f"生成时间    : {data['meta']['generated']}",
        f"表格数据行  : {stat['rows_total']}",
        f"  丢弃(无课程): {stat['rows_no_course']}",
        f"  丢弃(无老师): {stat['rows_no_teacher']}",
        f"评价单元格  : {stat['entries_raw']}",
        f"  丢弃(脏值) : {stat['entries_junk']}",
        f"合并重复    : {stat['entries_dup']}",
        f"入库评价    : {len(seen_entry)}",
        "-" * 46,
        f"老师数      : {len(out_teachers)}",
        f"课程数      : {len(out_courses)}",
        f"分类        : {', '.join(categories)}",
        f"输出文件    : {out_js.name}  ({out_js.stat().st_size / 1024:.1f} KB)",
        "-" * 46,
        "评价数 Top 15 老师:",
    ]
    for t in out_teachers[:15]:
        lines.append(f"  {t['name']:<10} {t['stats']['count']:>4} 条  {'/'.join(t['tags'])}")
    report = "\n".join(lines) + "\n"
    out_report.write_text(report, encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    print(report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
