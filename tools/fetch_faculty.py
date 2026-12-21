# -*- coding: utf-8 -*-
"""
抓取电子科技大学教师主页（faculty.uestc.edu.cn）官方信息。

用法：
    python fetch_faculty.py roster            # 建全量教师名录 -> tools/_cache/roster.json
    python fetch_faculty.py colleges          # 抓学院-教师列表 -> tools/_cache/colleges.json
    python fetch_faculty.py profiles [--limit N] [--force]   # 抓个人主页 -> tools/_cache/profiles/*.json
    python fetch_faculty.py relists           # 只重抓「研究领域/获奖信息」子页并回写缓存
    python fetch_faculty.py build             # 汇总 -> data/faculty.js
    python fetch_faculty.py all               # 依次执行

反爬方案（现有方案说明）：
    该校使用的博达 Visual SiteBuilder 9 网站群（Tsite 平台）**不设反爬**——
    没有 Cloudflare / WAF 人机校验 / JS 挑战 / 验证码，所有栏目页均为服务端渲染的静态 HTML。
    因此无需 Selenium / Playwright / 打码平台，只要：
      1) 带标准浏览器 User-Agent 与 Accept-Language；
      2) 单线程 0.15s 间隔的礼貌限速（并发 4 线程以内）；
      3) 失败退避重试；
    即可稳定抓取。本脚本即按此实现。
"""
import html as _html_mod
import json
import math
import os
import re
import ssl
import sys
import threading
import time
import unicodedata
import urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CACHE = os.path.join(HERE, '_cache')
PROF_DIR = os.path.join(CACHE, 'profiles')
ROSTER = os.path.join(CACHE, 'roster.json')
COLLEGES = os.path.join(CACHE, 'colleges.json')
MATCH = os.path.join(CACHE, 'match.json')
MISSING = os.path.join(CACHE, 'missing.json')
PRIVATE = os.environ.get('UESTC_DB_PRIVATE_DIR', os.path.join(os.path.dirname(ROOT), 'uestc-private-v3'))
OUT_JS = os.path.join(PRIVATE, 'faculty.js')
TEACHERS_JS = os.path.join(PRIVATE, 'teachers-v3.js')

BASE = 'https://faculty.uestc.edu.cn'
LIST = BASE + '/pyjslb.jsp?urltype=tsites.PinYinTeacherList&wbtreeid=1035&py={py}&lang=zh_CN&PAGENUM={page}'
# 学院-教师列表（可批量补全「所属院系」）
COLLEGE_LIST = (BASE + '/xylb.jsp?urltype=tsites.CollegeTeacherList&wbtreeid=1021'
                '&st=0&id={cid}&lang=zh_CN')
COLLEGE_PAGE = (BASE + '/xylb.jsp?totalpage={total}&PAGENUM={page}&urltype=tsites.CollegeTeacherList'
                '&wbtreeid=1021&st=0&id={cid}&lang=zh_CN')
COLLEGE_IDS = [2063, 2038, 2037, 2036, 2035, 2034, 2033, 2032, 2031, 2030, 2029, 2028, 2027,
               2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016, 2015, 2014,
               2013, 2042, 2012]
UA = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36')

WORKERS = 4
DELAY = 0.15          # 每个工作线程两次请求之间的间隔（秒）
MAX_LIST_PAGES = 3    # 获奖/研究领域子页最多翻几页

_ctx = ssl.create_default_context()
_ctx.check_hostname = False
_ctx.verify_mode = ssl.CERT_NONE

_tls = threading.local()


def _read(url, tries=3):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={
                'User-Agent': UA,
                'Accept-Language': 'zh-CN,zh;q=0.9',
            })
            with urllib.request.urlopen(req, timeout=30, context=_ctx) as r:
                return r.read().decode('utf-8', 'ignore')
        except Exception as e:                       # noqa: BLE001
            last = e
            time.sleep(0.6 * (i + 1))
    raise RuntimeError('%s -> %s' % (url, last))


def _pace():
    now = time.time()
    prev = getattr(_tls, 'last', 0.0)
    if now - prev < DELAY:
        time.sleep(DELAY - (now - prev))
    _tls.last = time.time()


def fetch(url):
    _pace()
    return _read(url)


# ================================================================ roster ====

ITEM_RE = re.compile(r'addimg\("([^"]*)"\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"\)')
COUNT_RE = re.compile(r'\u5171\s*(\d+)\s*\u6761')


def build_roster():
    os.makedirs(CACHE, exist_ok=True)
    people = []
    for ch in 'abcdefghijklmnopqrstuvwxyz':
        head = fetch(LIST.format(py=ch, page=1))
        cnt = COUNT_RE.search(head)
        n = int(cnt.group(1)) if cnt else 0
        pages = max(1, math.ceil(n / 15))
        got = 0
        for p in range(1, pages + 1):
            html = head if p == 1 else fetch(LIST.format(py=ch, page=p))
            for avatar, url, name, tid in ITEM_RE.findall(html):
                people.append({
                    'py': ch,
                    'id': tid,
                    'name': name.strip(),
                    'slug': url.strip('/').split('/')[0],
                    'url': url if url.startswith('http') else BASE + url,
                    'avatar': avatar if avatar.startswith('http') else BASE + avatar,
                })
                got += 1
        print('  py=%-2s 声明%4d 人 / 实收%4d 人 / %d 页' % (ch, n, got, pages))

    seen, uniq = set(), []
    for p in people:
        if p['id'] in seen:
            continue
        seen.add(p['id'])
        uniq.append(p)
    with open(ROSTER, 'w', encoding='utf-8') as f:
        json.dump(uniq, f, ensure_ascii=False, indent=1)
    print('名录合计 %d 人（去重后）-> %s' % (len(uniq), ROSTER))
    return uniq


def load_roster():
    with open(ROSTER, encoding='utf-8') as f:
        return json.load(f)


# ============================================================== colleges ====

# 学院名以 <title> 为准：部分学院（医学院 / 体育部）正文里没有「XX教师列表」字样，
# 但标题固定为「<学院名>教师列表- 电子科技大学教师个人主页」。
COLLEGE_NAME_RE = re.compile(r'<title>\s*(.{2,40}?)\s*教师列表')
# 分页总页数写在页面脚本里：var totalpage=12;
COLLEGE_PAGES_RE = re.compile(r'totalpage\s*=\s*(\d+)')


def _college_teachers(html):
    """学院列表页 -> [(姓名, id), ...]（过滤非教师的 addimg）。"""
    out, seen = [], set()
    for avatar, url, name, tid in ITEM_RE.findall(html):
        name, tid = name.strip(), tid.strip()
        if not tid.isdigit() or not name or tid in seen:
            continue
        seen.add(tid)
        out.append((name, tid))
    return out


def build_colleges():
    """遍历各学院列表页，建立 姓名 -> 学院 映射 -> tools/_cache/colleges.json"""
    os.makedirs(CACHE, exist_ok=True)
    by_name, names = {}, {}
    for cid in COLLEGE_IDS:
        try:
            html = fetch(COLLEGE_LIST.format(cid=cid))
        except Exception as e:                           # noqa: BLE001
            print('  学院 %s 抓取失败：%s' % (cid, str(e)[:80]))
            continue
        m = COLLEGE_NAME_RE.search(html)
        if not m:
            print('  学院 %s 未识别名称，跳过' % cid)
            continue
        college = m.group(1).strip()
        pm = COLLEGE_PAGES_RE.search(html)
        pages = max(1, min(int(pm.group(1)), 40)) if pm else 1
        got = 0
        for p in range(1, pages + 1):
            if p == 1:
                page_html = html
            else:
                try:
                    page_html = fetch(COLLEGE_PAGE.format(total=pages, page=p, cid=cid))
                except Exception:                        # noqa: BLE001
                    break
            for name, tid in _college_teachers(page_html):
                names[tid] = name
                by_name.setdefault(name, college)
                got += 1
        print('  %-28s %3d 页 / 实收 %4d 人次' % (college, pages, got))

    with open(COLLEGES, 'w', encoding='utf-8') as f:
        json.dump(by_name, f, ensure_ascii=False, indent=1)
    print('学院映射 %d 人 -> %s' % (len(by_name), COLLEGES))
    return by_name


def load_colleges():
    if not os.path.exists(COLLEGES):
        return {}
    with open(COLLEGES, encoding='utf-8') as f:
        return json.load(f)


# =============================================================== profile ====

TAG_RE = re.compile(r'(?is)<(script|style)[^>]*>.*?</\1>')
WS_RE = re.compile(r'[ \t\r\f\v\u00a0]+')
# 别名：本模块大量函数把形参命名为 html，直接 import html 会被遮蔽。
_UNESCAPE = _html_mod.unescape

# 导航词：出现即视为站点菜单，不是正文
NAV_WORDS = {
    '首页', '科学研究', '科研项目', '著作成果', '专利', '论文成果', '研究领域', '教学研究',
    '教学成果', '授课信息', '教学资源', '获奖信息', '招生信息', '学生信息', '我的相册',
    '教师博客', '其他栏目', '语种', 'English', '中文主页', '电子科技大学', '手机版', '更多',
    '团队', '教师简介', '英文版', '返回', '顶部', '微信扫描', '扫描关注',
    '个人信息', '教师成果', '教师其他联系方式', '其他联系方式', '同专业硕导', '同专业博导',
    'Research direction', 'Contact information',
    # 选项卡标题下的英文副标题（「研究方向<span>Research Focus</span>」）。栏内为
    # 「暂无内容」时，行式分节会把紧跟下一标题的这行英文当正文收进去，表现为某位老师
    # 的「社会兼职 / 团队成员」是 'Professional affiliations' 这种站点文案。
    'Personal profile', 'Personal information', 'Education experience',
    'Work experience', 'Professional affiliations', 'Team members',
    'Research Focus', 'Research Group', 'Research areas', 'Research interests',
    'Other Contact information', 'Teaching information', 'MORE +',
    # 头部（basic_info）挂的外部主页按钮，拍平成行会跟着正文进来
    'ResearchGate', 'Google Scholar', 'ORCID', 'Scopus', 'Web of Science', 'Homepage',
}

# 页脚起点
FOOTER_RE = re.compile(r'^(清水河校区|沙河校区|蜀ICP|川公网安备)')

# 通用噪声行
NOISE_RE = re.compile(
    r'^(--+>?$|/ |当前位置|>>$|共\s*\d+\s*条|首页\s+上页|访问量|最后更新时间|开通时间|'
    r'发布时间|点击[:：]|转到|页$|\d+/\d+$|\. \.$|\[?返回\]?$)')

# 空内容占位词
EMPTY_WORDS = ('暂无内容', '暂无', '暂无数据')

# 隐私字段（一律剔除）
PRIVACY_RE = re.compile(r'(电子邮箱|联系方式|通讯/办公地址|通讯地址|邮箱|办公电话|移动电话|'
                        r'手机|家庭电话|出生年月|身份证|邮编)')

# 标题词（长词优先，避免“副教授”被“教授”截断）
TITLE_WORDS = ['教授级高级工程师', '特聘教授', '副教授', '教授', '副研究员', '助理研究员', '研究员',
               '高级实验师', '高级工程师', '实验师', '高级经济师', '讲师', '助教', '工程师',
               '博士后', '青年研究员', '副教授级', '研究员级']

# 正文章节标题（中英文混排的英文部分允许附加）
SECTION_WORDS = ['个人简介', '教育经历', '工作经历', '社会兼职', '学术兼职', '学术任职',
                 '研究方向', '团队成员',
                 '学术荣誉', '其他联系方式', '获奖信息', '论文成果', '科研项目', '著作成果',
                 '专利成果', '教学成果', '授课信息', '教学资源', '招生信息', '学生信息']
# 「二、教育经历：」这类带序号/冒号的章节标题同样要当作分节点，否则整页履历会一起挂到
# 「个人简介」下面（简介里混进教育经历、研究方向），读起来断断续续且结构化字段缺失。
SECTION_RE = re.compile(
    r'^(?:[\d一二三四五六七八九十]{1,3}\s*[、.．)）]\s*)?'
    r'(' + '|'.join(SECTION_WORDS) + r')(\s+[A-Za-z][\w &/.-]*)?\s*[：:]?\s*$')
# 「工作经历：」这类只有标题没有内容的小标题行，不是正文
SECTION_HEAD_ONLY_RE = re.compile(r'^(' + '|'.join(SECTION_WORDS) + r')\s*[：:]\s*$')

SECTION_KEY = {
    '个人简介': 'intro',
    '教育经历': 'edu',
    '工作经历': 'work',
    '社会兼职': 'social',
    '学术兼职': 'social',
    '学术任职': 'social',
    '研究方向': 'research',
    '团队成员': 'team',
    '学术荣誉': 'academic_honor',
}

FIELD_KEYS = ['教师姓名', '教师英文名称', '教师拼音名称', '性别', '学历', '学位', '所属院系',
              '所在单位', '学科', '职务', '职称', '在职信息', '毕业院校', '入职时间', '曾获荣誉']


def _text(html, keep_breaks=False):
    html = TAG_RE.sub(' ', html)
    html = re.sub(r'(?i)<br\s*/?>', '\n', html)
    html = re.sub(r'(?i)</(p|li|div|h\d|td|tr|table|ul|ol)>', '\n', html)
    html = re.sub(r'<[^>]+>', ' ', html)
    # 实体必须整表解码：模板里常出现无分号的 &nbsp（如「&nbsp联合培养博士」），
    # 只替换 &nbsp; 会漏掉，表现为页面上出现 &nbsp 原样字符。
    html = _UNESCAPE(html)
    lines = []
    for ln in html.split('\n'):
        ln = WS_RE.sub(' ', ln).strip()
        if ln:
            lines.append(ln)
    if keep_breaks:
        return lines
    return '\n'.join(lines)


def _page_lines(html):
    """整页文本行：去脚脚、去菜单、去纯噪声。"""
    lines = _text(html, keep_breaks=True)
    for i, ln in enumerate(lines):
        if FOOTER_RE.match(ln):
            lines = lines[:i]
            break
    out = []
    for ln in lines:
        if NOISE_RE.match(ln):
            continue
        bare = ln.lstrip('+ ').strip()
        if bare in NAV_WORDS or SECTION_HEAD_ONLY_RE.match(bare):
            continue
        out.append(bare)
    return out


# 值本身就是「2022年至今:」这种日期残片（不是荣誉名）的字段值
DATE_STUB_RE = re.compile(
    r'^\d{4}\s*(?:[.\-/年]\s*\d{0,2})?\s*(?:[-–—~～至]+\s*(?:\d{4}|今|至今|现在))?\s*[：:]?$')
# 值是整块列表的字段：左栏「曾获荣誉：」下面是逐条荣誉，按单值取会只留残片、丢掉后面的荣誉
FIELD_BLOCK_KEYS = ('曾获荣誉',)
FIELD_LINE_RE = re.compile(r'^(?:%s)\s*[：:]' % '|'.join(FIELD_KEYS))


def _scan_fields(lines):
    """抽取 key：value 字段；value 为空时顺延到下一行。"""
    info = {}
    for i, ln in enumerate(lines):
        for k in FIELD_KEYS:
            if info.get(k):
                continue
            m = re.match(r'^%s\s*[：:]\s*(.*)$' % k, ln)
            if not m:
                continue
            v = m.group(1).strip()
            if k in FIELD_BLOCK_KEYS:
                blk = [v] if (v and not DATE_STUB_RE.match(v)) else []
                j = i + 1
                while j < len(lines) and len(blk) < 30:
                    nx = lines[j].strip()
                    if not nx or SECTION_RE.match(nx) or FIELD_LINE_RE.match(nx):
                        break
                    if not PRIVACY_RE.search(nx) and not NOISE_RE.match(nx):
                        blk.append(nx)
                    j += 1
                if blk:
                    info[k] = blk
                continue
            if not v and i + 1 < len(lines):
                nxt = lines[i + 1]
                if not re.match(r'^[^：:]{1,8}[：:]', nxt) and not SECTION_RE.match(nxt):
                    v = nxt
            v = v.strip(' ；;,，')
            if v and not PRIVACY_RE.search(v):
                info[k] = v
    return info


def _header(lines):
    """正文第一章之前的部分（含姓名与基本信息）。"""
    for i, ln in enumerate(lines):
        if i and SECTION_RE.match(ln):
            return lines[:i]
    return lines


# 官网富文本编辑器把「视觉行」逐行写成独立的 <p>（每格一个 nowrap span），一行中文读
# 到一半就换行（「…量子态调控、低维」/「输运及器件功能…」），逐行渲染像断句错误。
# 下面只在「个人简介」这类连续叙述里合并：上一行够长且没有句末标点、下一行不是新条目
# （序号 / 项目符号 / 日期）时接回同一段。研究领域、社会兼职等一行一条的列表不合并，
# 否则「量子信息」「量子计算」会被粘成一条。
SENT_END = '。！？!?…；;：:）)】”"\''
ITEM_HEAD_RE = re.compile(
    r'^(?:[✨➤★☆•·◆●○■□▶►▸※*]'
    r'|\d{1,3}\s*[）)、.．]|[（(]\s*\d{1,3}\s*[）)]|\[[^\]]{1,8}\]|【'
    r'|\d{4}\s*[-–—.年]|\d{1,2}\s*/\s*\d{1,2})')
WRAP_MIN_LEN = 12
# 合并只发生在「确实是被硬拆开的半句」上。判据：上一行含中文（正常叙述），或者是带序号/
# 项目符号的条目（英文文献条目也会被拆成「… perovskite films」/「enabled by …」两行）。
# 基本信息栏里的外链按钮标签（ResearchGate、「Visiting Professor in University of
# Bologna」）两者都不是，硬粘进中文简介就会读不通顺。
CJK_ANY_RE = re.compile(r'[\u4e00-\u9fff\u3400-\u4dbf]')


def _join_wrapped(lines):
    out = []
    for s in lines:
        if out and len(out[-1]) >= WRAP_MIN_LEN and not ITEM_HEAD_RE.match(s):
            prev = out[-1]
            if prev[-1] not in SENT_END:
                if CJK_ANY_RE.search(prev):
                    cont = True                       # 上一行是中文叙述，下一行接着写
                else:
                    # 纯英文条目（多为编号文献）：只有下一行仍是英文/数字才当续行，
                    # 否则那是同页另一条中文内容——「9. …8446-8466」后面接「主持国家…」
                    # 这种硬粘会读不通顺。
                    cont = bool(ITEM_HEAD_RE.match(prev)) and not CJK_ANY_RE.match(s)
                if cont:
                    # 中文与西文相邻时留一个空格，避免「dynamics散射波」这种粘连
                    sep = ' ' if (prev[-1].isascii() and prev[-1].isalnum()) else ''
                    out[-1] = prev + sep + s
                    continue
        out.append(s)
    return out


# 有些老师把整块内容写进同一个 <p>，段内自带「1) 2) 3)」「J14. J15.」这类下标，逐条渲染
# 时就是一个几千字的巨段（周红 7866 字、汤啸辰 5723 字），读起来没有层次。只在「够长 +
# 下标出现 >=3 次」时按下标切开，短正文里的「（2024）」之类不受影响。
RUNON_MIN_LEN = 150
RUNON_MIN_HITS = 3
# 前两个 lookbehind 是为了不把「2024）」这种四位年份当编号（否则会在「24）」处误切）
RUNON_SPLIT_RE = re.compile(
    r'(?<![\d\s（(【\[])(?=\d{1,2}\s*[)）]\s*[\u4e00-\u9fffA-Za-z])'
    r'|(?<=[.)）])\s*(?=[A-Z]\d{1,3}\s*\.\s*[A-Z])'
    r'|(?<=[\u4e00-\u9fffA-Za-z.,;])(?=\[\d{1,3}\]\s*[A-Za-z\u4e00-\u9fff])')


def _split_runon(x):
    """把「一整段里塞了多条带编号条目」的巨段按编号拆成多条。"""
    if len(x) < RUNON_MIN_LEN or len(RUNON_SPLIT_RE.findall(x)) < RUNON_MIN_HITS:
        return [x]
    parts = [p.strip() for p in RUNON_SPLIT_RE.split(x)]
    parts = [p for p in parts if p]
    return parts if len(parts) > 1 else [x]


def _drop_head_ext_labels(body):
    """简介开头的外链按钮标签（Google Scholar、「Visiting Professor in …」）是基本信息栏
    里的超链接文字，不是简介正文。只在后面确实有中文正文时才丢，免得把纯英文简介删空。"""
    if not any(CJK_ANY_RE.search(x) for x in body):
        return body
    i = 0
    while (i < len(body) and not CJK_ANY_RE.search(body[i])
           and len(body[i]) <= 60 and body[i][-1] not in SENT_END):
        i += 1
    return body[i:]


def _is_info_label(s):
    """「姓名: 孟德彪」这类与头部字段重复的键值行，不属于简介正文。"""
    m = INFO_LABEL_RE.match(s)
    return bool(m) and m.group(1).strip() in INFO_LABELS


def _sections(lines):
    hits = []
    for i, ln in enumerate(lines):
        m = SECTION_RE.match(ln)
        if m:
            hits.append((i, m.group(1)))
    out = {}
    for n, (i, word) in enumerate(hits):
        end = hits[n + 1][0] if n + 1 < len(hits) else len(lines)
        body = []
        for x in lines[i + 1:end]:
            if x in EMPTY_WORDS or NOISE_RE.match(x):
                continue
            if PRIVACY_RE.match(x) or PRIV_HEAD_RE.match(x) or _is_info_label(x):
                continue
            body.append(x)
        key = SECTION_KEY.get(word)
        if not (key and body):
            continue
        if key in out and key != 'social':
            continue                             # 同栏目重复出现时以第一段为准
        if key == 'intro':
            body = _join_wrapped(_drop_head_ext_labels(body))
        out[key] = (out.get(key, []) + body)[:40]
    return out


# ------------------------------------------------------------ tab 分栏 ----
# zw3 等模板把「教育经历/工作经历」「研究方向/社会兼职」做成 slideTxtBox 选项卡：
# DOM 里所有选项卡标题在 .hd、所有分栏正文在 .bd，拍平成文本后变成
# 「标题1 标题2 正文1 正文2」；行式分节会把正文1 错挂到标题2（张净植式错位，
# 表现为「研究方向」丢失、「社会兼职」里全是研究方向词条）。这里按 DOM 结构
# 把 .hd 的 li 与 .bd 的分栏一一配对。
#
# 注意：不要用「开标签 + 紧随其后的初始化脚本」这种整体正则。同一套模板的实际脚本是
#   <script id="jsID">var ary = location.href.split("&"); jQuery(".slideTxtBox").slide( {…} );</script>
# 与「jQuery(".slideTxtBox").slide();」并不一致，整体正则必然失配，结果整站退回行式分节、
# 又出现「工作经历吞掉教育经历」「社会兼职吞掉研究方向」的串栏。改为只认开标签，
# 再用 _split_top 取出完整的 slideTxtBox 元素（见 _tab_sections）。
# 同一页里可能并存多块：slideTxtBox（教育经历/工作经历）、slideTxtBox2（研究方向/
# 社会兼职）。编号没有语义，都要认，所以是 slideTxtBox 后跟可选数字。
TABBOX_OPEN_RE = re.compile(r'<div class="[^"]*\bslideTxtBox\d*\b[^"]*"[^>]*>', re.I)
TAB_HD_RE = re.compile(r'<div class="hd">(.*?)</div>', re.S)
TAB_BD_RE = re.compile(r'<div class="bd">(.*)', re.S)
TAB_LI_RE = re.compile(r'<li[^>]*>(.*?)</li>', re.S)

# 新版首页组件（博达 9）把同样的分栏改写成 home-item item-tab：
#   <DIV class="home-item item-tab h-experience">
#     <DIV class="tab-menu home-tit"><span>教育经历</span><I>/</I><span>工作经历</span></DIV>
#     <DIV class="tab-wp"><div class="tab-con">…</div><div class="tab-con">…</div></DIV>
#   </DIV>
# 标题在 .tab-menu 的 span，正文是 .tab-wp 下顺序排列的 .tab-con。只认
# slideTxtBox 的话这类页面会退回行式分节，结果「教育经历」正文并进「工作经历」、
# 「研究方向」并进「社会兼职」。
TAB_ITEM_OPEN_RE = re.compile(r'<div class="[^"]*\bitem-tab\b[^"]*"[^>]*>', re.I)
TAB_MENU_RE = re.compile(r'<div class="tab-menu[^"]*"[^>]*>(.*?)</div>', re.S | re.I)
TAB_WP_RE = re.compile(r'<div class="tab-wp"[^>]*>', re.I)
TAB_SPAN_RE = re.compile(r'<span[^>]*>(.*?)</span>', re.S)

# 纯导航块：「同专业博导 / 团队成员」等快捷链接，文字行与正文章节标题同形，
# 不剔除会被行式分节当成「团队成员」栏目，把其后整段正文都吞进去。
NAVBLOCK_RE = re.compile(r'<div class="per-link"[^>]*>.*?</div>', re.S | re.I)


def _section_key(text):
    """一行 / 一节标题 -> 统一栏目键；不是章节标题则返回 None。"""
    t = WS_RE.sub(' ', re.sub(r'<[^>]+>', ' ', text)).strip()
    m = SECTION_RE.match(t)
    return SECTION_KEY.get(m.group(1)) if m else None


def _panel_lines(panel):
    """分栏正文 -> 清洗后的文本行。"""
    out = []
    for x in _text(panel, keep_breaks=True):
        if not x or x in EMPTY_WORDS:
            continue
        if NOISE_RE.match(x) or PRIVACY_RE.match(x) or PRIV_HEAD_RE.match(x):
            continue
        if _is_info_label(x):
            continue
        out.append(x)
    return out


def _split_top(html, tag):
    """按顶层 <tag>…</tag> 切片（支持同名标签嵌套）。"""
    out, i, n = [], 0, len(html)
    o_re = re.compile(r'<%s\b[^>]*>' % tag, re.I)
    c_re = re.compile(r'</%s\s*>' % tag, re.I)
    while i < n:
        m = o_re.search(html, i)
        if not m:
            break
        depth, j = 1, m.end()
        while depth and j < n:
            mo, mc = o_re.search(html, j), c_re.search(html, j)
            if not mc:
                break
            if mo and mo.start() < mc.start():
                depth += 1
                j = mo.end()
            else:
                depth -= 1
                j = mc.end()
        if depth == 0:
            out.append(html[m.start():j])
        i = j if j > m.end() else m.end()
    return out


def _tab_sections(html):
    """从选项卡里按 DOM 结构取分栏正文（兼容 slideTxtBox 与 item-tab 两套模板）。

    返回 (sections, confident_keys)。confident_keys 是「结构解析成功」的栏目：
    行式分节对这些栏目不可信，需以本结果为准（即使正文为空也要覆盖）。
    """
    sections, confident = {}, set()

    def take(key, panel):
        if not key:
            return
        confident.add(key)
        body = _panel_lines(panel)
        if key == 'intro':
            body = _join_wrapped(_drop_head_ext_labels(body))
        if body and key not in sections:
            sections[key] = body[:40]

    # 旧模板：.hd 的 li 标题 ↔ .bd 里顺序排列的分栏
    for m in TABBOX_OPEN_RE.finditer(html):
        boxes = _split_top(html[m.start():], 'div')
        if not boxes:
            continue
        el = boxes[0]                       # 整个 slideTxtBox 元素（限定边界，
        #                                     否则 TAB_BD_RE 的贪婪匹配会吞掉后面的
        #                                     slideTxtBox1，令分栏数与标题数对不上）
        hd, bd = TAB_HD_RE.search(el), TAB_BD_RE.search(el)
        if not hd or not bd:
            continue
        titles = [_section_key(t) for t in TAB_LI_RE.findall(hd.group(1))]
        panels = _split_top(bd.group(1), 'ul') or _split_top(bd.group(1), 'div')
        if not titles or len(panels) != len(titles):
            continue                        # 结构对不上，交给行式分节
        for key, panel in zip(titles, panels):
            take(key, panel)

    # 新模板：.tab-menu 的 span 标题 ↔ .tab-wp 下顺序排列的 .tab-con
    for m in TAB_ITEM_OPEN_RE.finditer(html):
        boxes = _split_top(html[m.start():], 'div')
        if not boxes:
            continue
        el = boxes[0]                       # 整个 home-item item-tab 元素
        menu = TAB_MENU_RE.search(el)
        if not menu:
            continue
        wp = TAB_WP_RE.search(el, menu.end())
        if not wp:
            continue
        titles = [_section_key(t) for t in TAB_SPAN_RE.findall(menu.group(1))]
        panels = _split_top(el[wp.end():], 'div')
        if not titles or len(panels) != len(titles):
            continue
        for key, panel in zip(titles, panels):
            take(key, panel)

    return sections, confident


def parse_profile(html, url):
    """解析教师主页：跨模板（dzzw02 / zw2 / zw3 及其变体）统一抽取。"""
    lines = _page_lines(NAVBLOCK_RE.sub(' ', html))
    info = _scan_fields(lines)
    head = _header(lines)
    head_txt = '\n'.join(head)
    full_txt = '\n'.join(lines)

    rec = {'url': url}

    # 姓名：页面 <title> 首个词（"X 中文主页 电子科技大学..."）
    m = re.search(r'<title>\s*([^\s<]+)', html)
    if m:
        rec['name'] = m.group(1).strip()

    # 职称：显式字段优先，否则在头部找职称词
    title = info.get('职称', '')
    if not title:
        for w in TITLE_WORDS:
            if w in head_txt:
                title = w
                break
    if title:
        rec['title'] = title

    # 导师类型
    mentor = [kw for kw in ('博士生导师', '硕士生导师') if kw in head_txt or kw in full_txt]
    if mentor:
        rec['mentor'] = '、'.join(mentor)

    rec['degree'] = info.get('学位', '')
    rec['education'] = info.get('学历', '')
    rec['gender'] = info.get('性别', '')
    rec['school'] = info.get('所属院系', '') or info.get('所在单位', '')
    rec['subject'] = info.get('学科', '')
    rec['duty'] = info.get('职务', '')
    rec['ename'] = info.get('教师英文名称', '')
    rec['honor'] = info.get('曾获荣誉', '')

    secs = _sections(lines)
    tab_secs, tab_keys = _tab_sections(html)
    for k in tab_keys:
        secs.pop(k, None)                   # 行式分节对选项卡栏目不可信
        if k in tab_secs:
            secs[k] = tab_secs[k]
    rec.update(secs)

    # 导航链接：研究领域 / 获奖信息（路径含随机数字，必须从 HTML 里取）
    links = {}
    for m2 in re.finditer(r'href="(/[^"]*?/zh_CN/([a-z]+)/\d+/list/index\.htm)[^"]*"', html):
        href, code = m2.group(1), m2.group(2)
        if code in ('yjgk', 'hjxx') and code not in links:
            links[code] = href
    rec['_links'] = links
    return rec


# ---------------------------------------------------------- 列表子页解析 ----
#
# 列表子页（研究领域 / 获奖信息 / 科研项目…）的正文固定在一个容器里：
#   <div class="listbt"><h4>栏目标题</h4><div class="current fr">当前位置…</div></div>
#   <div class="sjtdiv">
#       <ul class="list"><li>…</li></ul>       ← 列表型
#       或 <div class="neirong">…</div>       ← 详情型（研究领域常是整段文字）
#       <div class="page">共 N 条 x/y …</div> ← 分页条
#   </div> <!--列表结束-->
#   <div class="subright">…</div>             ← 右栏，每页都重复姓名/研究方向/联系方式
#
# 早期版本用「栏目标题最后一次出现」定位正文，结果右栏整段被当成了正文，
# 表现为「1.量子信息」「Research direction」「系方式」混进研究领域与获奖信息，
# 甚至两个字段内容完全一样。改为按容器取正文后，噪声从源头切断。
#
# 另一套模板（如 汪玲 eewangling）没有 sjtdiv/subright/共N条，正文放在
#   <div class="rightconside"><div class="dqwz contentwz">…</div>
#     <div class="contentside"><div><p>…</p><p>…</p></div></div></div>
# 里，整页正文是 <p> 段落。下面用 BLOCK_B_RE 定位到页脚之前。
#
# 还有一套更常见的模板（如 兰长勇 cylan 的「获奖信息 / 论文成果」）：
#   <div class="p_right"><div class="p_r_nr"><div class="list_title">…</div>
#     <div class="t_list_nr"><UL><li><a>条目</a></li>…</UL>
#       <div align=center>…共N条 1/3…（翻页表单，夹着一大段 <style> 噪声）
# 正文条目在 t_list_nr 的 <UL> 里，分页条在其后。BLOCK_C_RE 定位到页脚，先取
# 「共N条」再砍掉 </UL> 之后的部分，翻页表单与内联样式就不会混进条目。
#
# 「研究领域」页（yjgk）又是单篇正文，没有条目也没有分页：
#   <div class="lm_content"><div class="lm_content_xx"><p>光电子材料与器件</p></div></div>
# BLOCK_D_RE 直接取 lm_content_xx 的段落文本。
#
# 另两套模板（获奖/研究领域都能遇到）：
#   <div class="listej"><UL><li>[1]…</li>…</UL><div align=center>…共9条 1/1…</div></div>
#     —— 与模板 C 同为「UL 条目 + 分页条」，只是容器名不同（BLOCK_E_RE）。
#   <div class="con_in"><div class="same_style structure article">
#       <div class="conIn"><p>物联网/无线传感器网络，…</p></div></div></div>
#   <div class="f16"><p>先进器件设计、模拟集成电路…</p></div>
#   <div id="boxscroll3" class="r_info"><p>…</p></div>
#     —— 单篇正文，容器名 conIn/f16/r_info（BLOCK_F_RE）。这几套都在左栏
#     basic_info（含邮箱/电话等隐私字段）之外，所以不会把个人信息带进来；
#     为保险起见，E/F 两路仍逐条过 _keep() 去噪。
LIST_META_RE = re.compile(r'共\s*(\d+)\s*条\s*(\d+)\s*/\s*(\d+)')
BLOCK_A_RE = re.compile(
    r'(?is)<div[^>]*class="sjtdiv"[^>]*>(.*?)(?:<!--\s*列表结束\s*-->|<div[^>]*class="subright")')
BLOCK_A_OPEN_RE = re.compile(r'(?is)<div[^>]*class="sjtdiv"[^>]*>')
BLOCK_B_RE = re.compile(r'(?is)<div[^>]*class="contentside"[^>]*>(.*?)(?:<div[^>]*class="footer")')
BLOCK_C_RE = re.compile(
    r'(?is)<div[^>]*class="t_list_nr"[^>]*>(.*?)'
    r'(?:<div[^>]*class="footer"|<div[^>]*class="clearboth")')
BLOCK_D_RE = re.compile(r'(?is)<div[^>]*class="lm_content_xx"[^>]*>(.*?)</div>')
BLOCK_E_RE = re.compile(
    r'(?is)<div[^>]*class="[^"]*\blistej\b[^"]*"[^>]*>(.*?)'
    r'(?:<div[^>]*class="footer"|</body>)')
BLOCK_F_RE = re.compile(
    r'(?is)<div[^>]*class="[^"]*\b(?:conIn|f16|r_info)\b[^"]*"[^>]*>(.*?)</div>')
LIST_CLOSE_RE = re.compile(r'(?is)</ul>')
PAGEBAR_RE = re.compile(r'(?is)<div[^>]*class="page"')
NODE_RE = re.compile(r'(?is)<div[^>]*class="neirong"[^>]*>(.*?)</div>')
LI_RE = re.compile(r'(?is)<li[^>]*>(.*?)</li>')
P_RE = re.compile(r'(?is)<p[^>]*>(.*?)</p>')
# 官网把邮箱/地址做成了 100+ 位十六进制串，剥离标签后是一整块乱码
HEX_BLOB_RE = re.compile(r'(?i)[0-9a-f]{40,}')
# 明文邮箱：部分页面没做混淆，直接把邮箱写在正文里
EMAIL_RE = re.compile(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}')
# 明文手机号：个别老师把号码直接写进个人简介（「联系方式：18284534993，。」）。
# 隐私字段标签覆盖不到正文里的号码，只能按号码形态本身识别。
PHONE_RE = re.compile(r'(?<!\d)(?:\+?86[-\s]?)?1[3-9]\d{9}(?!\d)')
# 隐私字段标签。整条只剩标签（「办公室电话：」）时丢弃，正文末尾悬空的标签也去掉。
PRIV_LABELS = (r'电子邮箱|电子信箱|电子邮件|个人邮箱|邮箱|Email|E-mail|E-Mail|办公室电话|办公电话|'
               r'办公室|办公地点|联系电话|联系邮箱|联系方式|通讯/办公地址|通讯地址|通信地址|办公地址|'
               r'联系地址|地址|邮政编码|邮编|移动电话|手机号|手机|家庭电话|传真|微信号|QQ|qq|'
               r'出生年月|身份证')
PRIV_ONLY_RE = re.compile(r'^(?:%s)\s*[:：]?$' % PRIV_LABELS)
PRIV_TAIL_RE = re.compile(r'\s*(?:%s)\s*[:：]\s*$' % PRIV_LABELS)
PRIV_HEAD_RE = re.compile(r'^(?:%s)\s*[:：]' % PRIV_LABELS)
# 清掉邮箱后尾巴上剩下的旁注（「Email : dbmeng@uestc.edu.cn（电子科技大学）」→「（电子科技大学）」）
PRIV_NOTE_TAIL_RE = re.compile(r'[（(][^（()）]{0,40}[）)]\s*$')
# 清掉邮箱后尾巴上悬空的联系句（「欢迎感兴趣的同学将个人简历等发送至邮箱：」）
PRIV_TALK_TAIL_RE = re.compile(
    r'(?:欢迎|请|可|有意|需要|感兴[趣兴]的?)[^。！？；;]{0,30}?'
    r'(?:发送至|发送到|发至|投递至|投递到|发送|投递|来信|联系|咨询|交流|沟通)'
    r'\s*(?:邮箱|邮件|Email|邮件地址)?\s*[:：]?\s*[。.，,；;]?$')
# 正文里按「键：值」重复出现的基本信息行（「姓名: 孟德彪」「学院 : 机械与电气工程学院」），
# 这些字段已在头部结构里单独抽取，混进个人简介只会让履历显得杂乱。
INFO_LABEL_RE = re.compile(
    r'^([^：:]{1,12})\s*[:：]')
INFO_LABELS = {
    '姓名', '英文名', '教师姓名', '教师英文名称', '教师拼音名称', '学院', '院系', '所属院系',
    '所在单位', '职称', '职务', '职称/职务', '学位', '学历', '性别', '国籍', '办公室', '办公地点',
    '办公地址', '通信地址', '通讯地址', '邮箱', 'Email', '电话', '地址', '邮编', '主页', '个人主页',
}
ENTITIES = (('&nbsp;', ' '), ('&amp;', '&'), ('&lt;', '<'), ('&gt;', '>'),
            ('&quot;', '"'), ('&#39;', "'"))


def _flat(s):
    """把一段 HTML 压成单行文本。"""
    s = TAG_RE.sub(' ', s)
    s = re.sub(r'(?i)<br\s*/?>', ' ', s)
    s = re.sub(r'<[^>]+>', ' ', s)
    for a, b in ENTITIES:
        s = s.replace(a, b)
    return WS_RE.sub(' ', s).strip()


def _keep(s):
    """列表子页单条正文的过滤：剔除导航、栏目标题、隐私字段与页脚文案。"""
    if HEX_BLOB_RE.search(s):
        return False
    if PRIV_HEAD_RE.match(s):                        # 行首是「办公室电话：」这类隐私字段
        return False
    if NOISE_RE.match(s) or FOOTER_RE.match(s):
        return False
    if any(w in s for w in ('蜀ICP', '川公网安备')):
        return False
    return not _is_junk_item(s)


def _parse_list(html):
    """返回 (正文条目列表, 总页数)。

    认不出模板时返回 (None, 1)——宁可不改，也不把整页导航当正文写进库里。
    模板 A（sjtdiv，有分页条）「共 0 条」判空；模板 B（contentside）无分页条；
    模板 C（t_list_nr）条目在 <UL> 里、分页条在其后；模板 D（lm_content_xx）是单篇正文；
    模板 E（listej）与 C 同构；模板 F（conIn/f16/r_info）与 D 同为单篇正文。
    """
    kind = 'A'
    m = BLOCK_A_RE.search(html)
    if m:
        block, paged = m.group(1), True
    else:
        s = BLOCK_A_OPEN_RE.search(html)              # 兜底：没有结束标记时只取容器之后
        if s:
            block, paged = html[s.end():], True
        else:
            m = BLOCK_B_RE.search(html)
            if m:
                block, paged = m.group(1), False
                kind = 'B'
            else:
                m = BLOCK_C_RE.search(html)
                if m:
                    block, paged = m.group(1), True
                    kind = 'C'
                else:
                    m = BLOCK_D_RE.search(html)
                    if m:
                        block, paged = m.group(1), False
                        kind = 'D'
                    else:
                        m = BLOCK_E_RE.search(html)
                        if m:
                            block, paged = m.group(1), True
                            kind = 'E'
                        else:
                            m = BLOCK_F_RE.search(html)
                            if not m:
                                return None, 1        # 未知模板
                            block, paged = m.group(1), False
                            kind = 'F'

    meta = LIST_META_RE.search(_flat(block))
    pages = max(1, min(int(meta.group(3)), MAX_LIST_PAGES)) if meta else 1
    if meta and int(meta.group(1)) == 0:
        return [], pages                              # 「共 0 条」= 空列表
    pm = PAGEBAR_RE.search(block)                     # 砍掉分页条，免得被当条目
    if pm:
        block = block[:pm.start()]
    if kind in ('C', 'E'):                            # 条目在 <UL> 里，其后是翻页表单+内联样式
        cm = LIST_CLOSE_RE.search(block)
        if not cm:
            return None, 1
        block = block[:cm.end()]

    out, seen = [], set()

    def push(seg, strict=False):
        s = _flat(seg)
        if not s or s in seen or s in EMPTY_WORDS:
            return
        if strict and not _keep(s):
            return
        seen.add(s)
        out.append(s)

    if kind in ('D', 'F'):                            # 单篇正文：按 <p> 分段
        for seg in P_RE.findall(block):
            push(seg, True)
        if not out:
            push(block, True)
        return out[:80], pages

    for seg in LI_RE.findall(block):
        push(seg, kind == 'E')
    if not out:
        for seg in NODE_RE.findall(block):
            push(seg, kind == 'E')
    if not out:
        for seg in P_RE.findall(block):               # 模板 B：正文是 <p> 段落
            push(seg, kind == 'E')
    if not out and paged:
        push(block, kind == 'E')
    return out[:80], pages


def _fetch_list(href):
    """抓一个列表子页的全部条目；模板未知或抓取失败返回 None。"""
    u = href if href.startswith('http') else BASE + href
    try:
        items, pages = _parse_list(fetch(u))
    except Exception:                                    # noqa: BLE001
        return None
    if items is None:
        return None
    for p in range(2, pages + 1):
        pu = re.sub(r'/list/index\.htm', '/list/%d.htm' % p, u)
        if pu == u:
            break
        try:
            more, _ = _parse_list(fetch(pu))
        except Exception:                                # noqa: BLE001
            break
        if more is None:
            break
        for x in more:
            if x not in items:
                items.append(x)
    return items


def fetch_one(person, force=False):
    """抓一位老师的主页 + 研究领域 + 获奖信息，返回解析结果。"""
    pid = person['id']
    cache = os.path.join(PROF_DIR, pid + '.json')
    if not force and os.path.exists(cache):
        with open(cache, encoding='utf-8') as f:
            return json.load(f)
    try:
        html = fetch(person['url'])
    except Exception as e:                               # noqa: BLE001
        return {'id': pid, 'name': person['name'], 'url': person['url'], 'error': str(e)[:160]}

    rec = parse_profile(html, person['url'])
    rec['id'] = pid
    rec['name'] = person['name']                         # 名录为准
    rec['slug'] = person['slug']
    rec['py'] = person['py']

    links = rec.pop('_links', {})
    if links.get('yjgk'):
        items = _fetch_list(links['yjgk'])
        if items:
            rec['research_field'] = items
    if links.get('hjxx'):
        items = _fetch_list(links['hjxx'])
        if items:
            rec['awards'] = items

    with open(cache, 'w', encoding='utf-8') as f:
        json.dump(rec, f, ensure_ascii=False)
    return rec


# ================================================================= build ====

# ------------------------------------------------------------- 文本整理 ----
#
# 抓下来的正文来自「HTML 标签→空格」的粗暴剥离，中文之间会留下空格
# （如「陈章勇 ， 男，工学博士。 国家自然基金…科技进步 奖…」），
# 还有标签拼接造成的重复片段（「和参与参与」）。这里在构建期统一清洗，
# 保留英文/数字/公式之间的必要空格。
CJK = '\u4e00-\u9fff\u3400-\u4dbf'
CJK_PUNCT = '，。、；：！？（）【】《》「」『』“”‘’…—·'
# 「 · 」是本项目前后端约定的履历分列符（app.js 的 RESUME_SEP = ' · '），两侧的空格必须留住，
# 否则前端拆不出左右两栏；而「华为杯·第三届」「视频·图像理解」这类原文里的词内间隔号前后
# 本来就没空格，也不需要这套标点空格规则去动它。因此下面「中文标点前后不留空格」只作用于
# 除去间隔号的标点集合。
CJK_PUNCT_NS = CJK_PUNCT.replace('\u00b7', '')

# 官网默认头像：无真实照片的老师统一用这张占位图，构建期剔除
PHOTO_PLACEHOLDER = '/__local/1/21/08/AE9986A0EC249484A97EB5885D6_608FBC5C_58E8.jpg'

# 列表子页里混入的栏目名/标签噪声（含被截断的残片）
JUNK_WORDS = (
    '个人信息', '联系方式', '研究方向', '研究领域', '获奖信息', '学术荣誉', '教师成果',
    '其他栏目', '教师博客', '我的相册', '招生信息', '学生信息', '教学资源', '授课信息',
    '科研项目', '论文成果', '著作成果', '专利成果', '教学成果', '教师简介', '团队',
    '同专业硕导', '同专业博导', '博士生导师', '硕士生导师', '返回', '顶部', '更多',
    'Contact information', 'Research direction', 'Research areas', 'Research interests',
    'Biography', 'English', 'Home',
    # 栏目导航/表格表头残片（整条出现时必为噪声）
    'MORE+', '查看更多', '更多>>', '更多>>>', '友情链接', '博客地址', '序号', '奖励名称', '评奖单位',
    '研究生姓名', '获奖时间', '实验条件', '实验设备', '实验现场', '已毕业研究生',
    '在读研究生', '研究主题', '学术获奖', '电子资源', '学生获奖', '竞赛指导',
    '主讲课程', '招生专业', '所获奖励', '科研动态', '学术成果', '代表性论文',
    '专业名称', '研究兴趣', '研究经历', '教育背景',
    '一、科研方向', '一、基本情况', '三、期望',
    'Alumni', '平台', '活动', '图书章节', '图片相册', '研究论文', '部分项目', '部分论文',
    '工作履历', '荣誉奖励', '招生代码', '科研兴趣', '社会活动', '学术兼职', '科研荣誉',
    '科研成果', '获奖情况', '科研经历', '研究成果', '一、基本信息', '二、学生培养', '毕业生：无',
)
# 只有序号没有任何内容的表格残片：「1、」「2.」「[1].」「（3）」
ORDINAL_ONLY_RE = re.compile(
    r'^(?:[\[【(（]\s*\d{1,2}\s*[\]】)）][、.．]?|\d{1,2}\s*[、.．])$')

# 「一、科研方向」这类带序号的栏目标题（序号后只接栏目名才算，避免误伤「1. 目标识别」）
ORDINAL_HEAD_RE = re.compile(
    r'^[一二三四五六七八九十\d]+\s*[、.．]\s*'
    r'(?:科研方向|基本情况|期望|研究成果|科研项目|学术成果|获奖情况|联系方式|个人信息)$')
# 「【我们关注】」这类宣传栏标题
BRACKET_HEAD_RE = re.compile(r'^[【\[][^】\]]{1,12}[】\]]$')

# 个人主页左侧「信息栏」的字段名。个别模板（zw6 等）没有正文容器，旧版解析会把
# 左栏字段当成子页正文写进 research_field/awards，表现为「毕业院校：电子科技大学」
# 「研究方向:」这类错位残片。下面按「字段名+冒号」且整体很短来判定错位。
FIELD_LABELS = (
    '教师姓名', '教师英文名称', '教师拼音名称', '性别', '学历', '学位', '所属院系',
    '所在单位', '学科', '职务', '职称', '在职信息', '毕业院校', '入职时间', '曾获荣誉',
    '研究方向', '研究领域', '电子邮箱', '邮箱', '联系电话', '电话', '办公地点', '通讯地址',
)
# 「1 重点研究方向」之类的小标题残片（不是字段名+冒号，单独判）
KEYPOINT_RE = re.compile(r'^[\d\s.、]*重点研究方向[\d\s.、]*$')
# 整条就是一个栏目名（可能带 / 、等尾符），如「研究方向 /」「个人信息」
LABEL_ONLY_RE = re.compile(
    r'^(?:个人信息|联系方式|研究方向|研究领域|获奖信息|学术荣誉|教师成果|团队|团队介绍|'
    r'同专业硕导|同专业博导|博士生导师|硕士生导师)\s*[/、·,，]?\s*$')
# 只要正文里出现就一定是噪声的串（导航/右栏标签，正常简介不会包含）
LABEL_CONTAINS = (
    '个人信息 Personal Information', 'Contact information', 'Research direction',
    'Research areas', 'Research interests', '教师其他联系方式', '同专业硕导', '同专业博导',
    '手机版', '二维码', '主页平台管理系统', '当前位置',
)

# 起止日期里带「日」的写法（「2016.10.3 至 2017.11.13」「2018.7.1至今」）以前匹配不上，
# 于是日期行不被认作履历头，和紧随其后的单位行各自成条，页面上就是孤零零一行日期 —— 
# 所以年份段后面还要容许一个「.日」。
DATE_RE = re.compile(
    r'^\d{4}\s*[.\-/年]?\s*\d{0,2}\s*(?:[.\-/]\s*\d{1,2})?\s*(?:--|—|–|~|－|至|-)\s*\S')
# 「起止时间」表被打平成两列（「2005.3 2008.12」），中间没有连接符，这里识别并补上
DATE_PAIR_RE = re.compile(
    r'^(\d{4}\s*[.\-/]\s*\d{1,2})\s+(\d{4}\s*[.\-/]\s*\d{1,2})$')
# 整条只有一个时间（「2020.8」「2018.7.1」「至今」的起点格）。zw3 等模板把「起止时间」表的
# 每一格渲染成独立一行，表现为 edu/work/social 里一行一个词，读起来断断续续。
DATE_ONLY_RE = re.compile(
    r'^\d{4}\s*[.\-/年]?\s*\d{0,2}\s*(?:[.\-/]\s*\d{1,2}\s*)?月?\s*[-–—~－]?$')

# edu/work/social 是「时间 + 单位/职称」的结构化列表，但个别主页把「荣誉/项目」「发表论文」
# 「招生专业」「研究方向」等整节内容排在时间表之后。_merge_entries 会把这些非日期行一路粘到
# 最近一条日期后面，出现「2002.09–2006.07 中南大学，应用化学，学士学位 · 荣誉/项目 ·
# 国家优秀青年科学基金 · …」这种一条三千字的履历。遇到这类小标题即视为换节。
SECTION_HEADS = (
    '荣誉/项目', '荣誉项目', '荣誉奖励', '科研奖励', '科研奖项', '获奖情况', '获奖信息',
    '科研项目', '在研项目', '已完成项目', '主持项目', '参与项目', '曾经和正在研究的课题',
    '代表性文章', '代表性论文', '代表性成果', '发表文章', '发表论文', '论文成果', '论文列表',
    '著作成果', '专利成果', '专著', '参撰', '教材', '招生专业', '招生信息', '招生代码',
    '研究方向', '研究领域', '研究兴趣', '研究内容', '主讲课程', '教学情况', '学术经历',
    '工作经历', '教育经历', '个人简介', '社会兼职', '学术兼职', '学术任职', '研究团队',
    '科研团队', '学生培养', '指导学生', '获奖项目',
    '常用链接', '友情链接', '相关链接', '快速链接',
)
# 这几条后面跟的是页脚链接（「1.电子科技大学」），不是履历内容，整段丢弃
LINK_TAIL_HEADS = ('常用链接', '友情链接', '相关链接', '快速链接')
SECTION_HEAD_RE = re.compile(
    r'^(?:[\d一二三四五六七八九十]{1,3}\s*[、.．)）]\s*)?(?:%s)\s*[:：]?$'
    % '|'.join(re.escape(x) for x in SECTION_HEADS))

# 「时间 · 单位 · 职称 · 实验室」已经够用；再长说明粘进了不属于本节的正文。
# 注意上限不能卡太死：zw5 等模板的明细格本身就是一句完整描述
# （「电子科技大学 - 通信与信息系统 - 博士 - 研究生 - …师从李少谦教授」，约 80 字），
# 卡到 60 字会让时间行和明细行分开成两条孤儿履历，反而更读不通。
MERGE_MAX_PARTS = 6
MERGE_MAX_PART_LEN = 160
MERGE_MAX_LEN = 320

# 很多主页把时间行写成「[1] 1999.9–2004.6」「2、2015.1–2016.1」，序号顶在日期前面
# 会让 DATE_* 全部失配，时间行与明细行就合不到一起。这里把序号剥出来单独保留。
ORDINAL_PREFIX_RE = re.compile(
    r'^(?:[\[【(（]\s*\d{1,2}\s*[\]】)）][、.．]?|\d{1,2}\s*[、.．](?!\d))\s*')


def _split_ordinal(s):
    """拆出开头的「[1]」「2、」序号，返回 (序号, 余下正文)。"""
    m = ORDINAL_PREFIX_RE.match(s)
    if m:
        return s[:m.end()], s[m.end():]
    return '', s


def _join_split_digits(t):
    """HTML 标签/换行会把一个数字拆成两段（「发表论文 3 0 余篇」「202 6 年」「2 019」），
    表现为「读不通顺」。这里把「数字-空格-数字」且合并后 ≤4 位的残片接回去；
    「2025 6th」「2024 21st」「2026/02/20 2023/06/19」「1123-32 7)」这类
    本来该有空格/分隔符的场合会被排除。"""
    def repl(m):
        i, j = m.start(), m.end()
        left, k = 0, i - 1
        while k >= 0 and t[k].isdigit():
            left += 1
            k -= 1
        right, k = 0, j
        while k < len(t) and t[k].isdigit():
            right += 1
            k += 1
        if left + right > 4:                       # 年份/长数字相邻，保持原样
            return m.group(0)
        p = i - left - 1
        # 前一段数字属于区间/小数/日期的后半截（1123-32 7)、802.11 5）时保持原样
        if p >= 1 and t[p] in '-/.' and t[p - 1].isdigit():
            return m.group(0)
        return ''
    return re.sub(r'(?<=\d)\s+(?=\d)', repl, t)


_SPLIT_LETTER_RE = re.compile(
    r'(?:(?<![A-Za-z0-9])[A-Za-z](?![A-Za-z0-9])[ \t]*(?:[-–—][ \t]*)?){2,}')


def _join_split_letters(t):
    """模板把缩写拆成一格一个字母（「I E E E T - P A M I」「A I 安全」），读起来像乱码。
    这里把「连续多个单字母」接回一个词，并把其中的连接符还原（→「IEEET-PAMI」）。
    只匹配独立的单字母，正常单词（Computer / IEEE）不受影响。"""
    def repl(m):
        chunk = re.sub(r'[ \t]*[-–—][ \t]*', '-', m.group(0))
        return re.sub(r'[ \t]+', '', chunk)
    return _SPLIT_LETTER_RE.sub(repl, t)


def _strip_priv(s):
    """剔除正文里混入的联系方式，保护个人隐私。

    官网把邮箱/电话/地址渲染成 100+ 位十六进制串（反爬混淆），剥离标签后就是整块乱码；
    另有部分页面直接把明文邮箱写在简介里。两种情况都要清掉，清完只剩隐私标签的整条丢弃，
    正文末尾悬空的标签（「…请将简历发送至邮箱：」）也一并去掉。
    """
    t = HEX_BLOB_RE.sub('', s)
    if PHONE_RE.search(t):
        # 简介里的号码几乎总是独占一句联系方式，只删号码会留下「联系方式：，。」这种
        # 残句，按句号/分号切分后整句丢弃更干净
        t = ''.join(p for p in re.split(r'(?<=[。；;！!？?])', t) if not PHONE_RE.search(p))
    if EMAIL_RE.search(t):
        t = EMAIL_RE.sub('', t)
        t = re.sub(r'[（(]\s*[）)]', '', t)                        # 「请邮件（）与我联系」剩的空括号
        t = PRIV_NOTE_TAIL_RE.sub('', t)                          # 「Email :（电子科技大学）」剩的旁注
        t = PRIV_TALK_TAIL_RE.sub('', t)                          # 「欢迎感兴趣的同学将个人简历等发送至邮箱：」整句丢弃
    t = re.sub(r'[ \t]{2,}', ' ', t).strip(' ·,，;；、')
    if PRIV_ONLY_RE.match(t):
        return ''
    t = PRIV_TAIL_RE.sub('', t).strip(' ·,，;；、')
    return '' if PRIV_ONLY_RE.match(t) else t


def _zh_tidy(s):
    if not isinstance(s, str) or not s:
        return s
    t = _strip_priv(_UNESCAPE(s))                                # 先清隐私串，再做排版清洗
    if not t:
        return ''
    t = t.replace('\u3000', ' ').replace('\u00a0', ' ')
    t = t.replace('\r', ' ').replace('\n', ' ')                   # 正文里残留的换行
    t = t.replace('\u200b', '').replace('\u200c', '').replace('\ufeff', '')  # 零宽字符
    t = t.replace('\uff0f', '/').replace('\uff1a/', ':')          # 全角斜杠 / URL 里的全角冒号
    # 模板表格用竖线分列（「电子科技大学 | 通信抗干扰技术国家级重点实验室 | 副教授」），
    # 前端按「 · 」分段排版，这里统一分隔符，否则竖线会原样显示。
    t = re.sub(r'\s*[|｜]\s*', ' · ', t)
    # 起止时间后面直接接全角冒号的履历（「2013–2014：美国范德堡大学」）与模板表格的
    # 「 · 」统一，前端才能把年份拆进左栏对齐，否则同一页两种排版
    t = re.sub(
        r'^(?:[-–—•·*]\s*)?'
        r'(\d{4}(?:[.\-/年]\d{1,2})?\s*[–—\-~至]\s*(?:\d{4}(?:[.\-/年]\d{1,2})?|至\s*今|现在|今))'
        r'\s*[：:]\s*', r'\1 · ', t)
    # 日期区间的连接符五花八门（-- / — / ～ / - / －），统一成一个短横线更好读
    t = re.sub(r'(?<=[\d年月.])[\s]*(?:--|—|–|－|~|～|-)[\s]*(?=\d|至今|现在|今)', '–', t)
    # 中文之间的「-- / ---」按中文破折号排版（「方法研究---形式化建模」→「方法研究——形式化建模」）
    t = re.sub(r'(?<=[%s])\s*-{2,}\s*(?=[%s])' % (CJK, CJK), '——', t)
    # 「（学术学位）--- 01微电子」这类招生方向列表被拍平后剩下的分隔符（前面是中文标点、后面是编号），
    # 中文标点不在 CJK 字符集里，上一条规则覆盖不到，用「 · 」分隔更好读
    t = re.sub(r'\s*-{2,}\s*(?=\d)', ' · ', t)
    # 英文里的「crisis --The case」按英文破折号排版
    t = re.sub(r'(?<=[A-Za-z])\s*-{2,}\s*(?=[A-Za-z])', ' – ', t)
    # 中文之间的空格短横线是模板表格的分列符（「电子科技大学 - 通信与信息系统 - 博士」），
    # 原样显示会读得断断续续，统一成与竖线一致的「 · 」
    t = re.sub(r'(?<=[%s])\s+-\s+(?=[%s])' % (CJK, CJK), ' · ', t)
    # 兜底：剩下的全角减号一律当连字符（「广东省－教育部」「06RKYBO47ZF － 029」）
    t = t.replace('－', '–')
    # 「1 . 2万余次」这类被拆开的小数点接回去（要求小数点前后都是数字，不碰「1. 」列表号）
    t = re.sub(r'(?<=\d)\s*\.\s*(?=\d)', '.', t)
    # 「2022.7 --」「2018.7.1-」这种只剩连接符的行（模板把起止时间拆成两格，止的那格没解析出来，
    # 或原文就用「起-」表示在职至今），补全前先去掉悬空的连接符，否则会渲染成「2022.7 -- · 至今」
    t = re.sub(r'(?<=[\d年月.])\s*(?:--|—|–|－|~|～|-)\s*$', '', t)
    t = _join_split_letters(t)                                   # 「I E E E」接回「IEEE」
    t = re.sub(r'\s+(?=[%s])' % CJK_PUNCT_NS, '', t)             # 中文标点前不留空格
    t = re.sub(r'(?<=[%s])\s+' % CJK_PUNCT_NS, '', t)            # 中文标点后不留空格
    # 模板把半角逗号写成「学院 , 副教授」「(Universidade do Porto), 访问学者」：
    # 逗号前有空格本身就是排版错误，后面接中文的按中文逗号排版，其余只去掉多余空格
    t = re.sub(r'\s+,\s*(?=[%s])' % CJK, '，', t)
    t = re.sub(r'\s+,', ',', t)
    # 中文语境里残留的半角逗号（「电子科技大学, 机械电子工程专业」）统一成中文逗号
    t = re.sub(r'(?<=[%s)）])\s*,\s*(?=[%s])' % (CJK, CJK), '，', t)
    # 半角括号内侧多余的空白（「( IMT SCUOLA ALTI STUDI LUCCA )」）
    t = re.sub(r'\(\s+', '(', t)
    t = re.sub(r'\s+\)', ')', t)
    # 全角引号内侧多余的空白（「“ 机器学习 ”」）。半角引号是英文正文的正常标点，
    # 前后空格不能删，否则「on " Machine Learning " in CMES」会粘成「on"Machine」。
    t = re.sub(r'([“『「])\s+', r'\1', t)
    t = re.sub(r'\s+([”』」])', r'\1', t)
    # 原文用反斜杠当并列分隔符（「智能家居\体域网通信」「无人机 \ 车智能协同控制」），
    # 原样显示会突然冒出一个反斜杠，当顿号处理；西文之间的（「SCI\EI检索」）当斜杠
    t = re.sub(r'(?<=[%s])\s*\\\s*(?=[%s])' % (CJK, CJK), '、', t)
    t = re.sub(r'(?<=[A-Za-z0-9])\s*\\\s*(?=[A-Za-z0-9])', '/', t)
    # 中文之间的空格；「2018.08－至今 电子科技大学」这类日期后接单位则保留
    t = re.sub(r'(?<!至今)(?<=[%s])\s+(?=[%s])' % (CJK, CJK), '', t)
    # 数字与汉字之间不该有空格（『2010 年 11 月』『共 50 余项』→『2010年11月』『共50余项』）；
    # 英文与数字之间保留（『IEEE 802.11』『Vol 3』不受影响）
    t = re.sub(r'(?<=\d)\s+(?=[%s])' % CJK, '', t)
    t = re.sub(r'(?<=[%s])\s+(?=\d)' % CJK, '', t)
    t = _join_split_digits(t)                                    # 标签拆散的数字接回
    # 行首项目符号「- 理事会」「-2021年」「*. 国家自然科学基金」「v 2010年11月」
    t = re.sub(r'^(?:[-–—]\s+|[•·*]\s*|[-–—](?=\d{4})|\*[.．]\s*|v\s+(?=\d{4}))', '', t)
    for _ in range(2):                                           # 「和参与参与」类重复片段
        t = re.sub(r'([%s]{2,8})\1' % CJK, r'\1', t)
    t = re.sub(r'[ \t]{2,}', ' ', t)
    return t.strip(' ·')


def _is_junk_item(s, name=''):
    t = s.strip()
    if len(t) < 2 or t == name:
        return True
    if t in NAV_WORDS or t in JUNK_WORDS:
        return True
    if any(w in t for w in LABEL_CONTAINS):
        return True
    if t.rstrip('>》 ').strip() in ('查看更多', '更多', '查看详情', '详情'):
        return True                    # 模板里的「查看更多 >」展开按钮文字
    if t.startswith(('Copyright', 'copyright', '©', '版权所有')):
        return True                    # 页脚版权行混进团队成员/荣誉列表
    if len(t) <= 120 and '。' not in t and t.endswith(('（部分）', '(部分)')):
        return True                    # 「期刊论文（部分）」「Lead Guest Editor（部分）」是作者写的小标题
    if len(t) <= 30:                       # 长正文（如「研究领域：量子信息…」）不参与下列判定
        head, sep, _ = t.replace('：', ':', 1).partition(':')
        if sep and head.strip() in FIELD_LABELS:
            return True                    # 「毕业院校：电子科技大学」「研究方向:」
        if t.endswith(('：', ':')) or KEYPOINT_RE.match(t) or LABEL_ONLY_RE.match(t):
            return True                    # 「1 重点研究方向」「研究方向 /」/ 以冒号结尾的裸标题
    if ORDINAL_HEAD_RE.match(t) or BRACKET_HEAD_RE.match(t) or ORDINAL_ONLY_RE.match(t):
        return True                        # 「三、期望」「【我们关注】」「1、」
    # 截断残片：「究方向」/「系方式」/「人信息」都是栏目名去掉首字后的残片。
    # 只认「非前缀」的子串：否则「教师」会因为被「教师成果」包含而被当成噪声，
    # 把「电子科技大学基础与前沿研究院 · 教师」这类正常职称条目误删。
    return any(t in w and not w.startswith(t) for w in JUNK_WORDS)


def _can_attach(cur, s):
    """判断非日期行是否还可以并进当前这条履历。

    只并「单位/职称/实验室/一行明细」这类字段；一旦并入会超出长度上限，或遇到换节小标题，
    就断开另起一条，避免把整节正文粘成一条几千字的履历。s 已经去掉行首序号。
    """
    if SECTION_HEAD_RE.match(s.strip()):
        return False
    if len(s) > MERGE_MAX_PART_LEN:
        return False
    if cur.count(' · ') >= MERGE_MAX_PARTS - 1:
        return False
    return len(cur) + len(s) + 3 <= MERGE_MAX_LEN


def _merge_entries(items):
    """日期行与紧随其后的单位/职称行合并为一条，并去掉重复的单位尾缀。

    三种情况都要处理：整条就是「2005.3 2008.12」的双列日期（DATE_PAIR_RE）、
    「2020.8 / 至今 / 信息与通信工程学院 / 教授」这样每格一行的表格
    （DATE_ONLY_RE，相邻两格日期合成「起–止」），
    以及「[1] 1999.9–2004.6」这类序号顶在日期前面的写法。
    """
    out, cur = [], None
    i, n = 0, len(items)
    while i < n:
        s = items[i]
        prefix, body = _split_ordinal(s)
        m = DATE_PAIR_RE.match(body)
        if m:
            s = '%s%s–%s' % (prefix, m.group(1), m.group(2))
            head = True
        elif DATE_ONLY_RE.match(body):
            head = True
            nxt = _split_ordinal(items[i + 1])[1] if i + 1 < n else ''
            if nxt == '至今':
                s = prefix + body.rstrip('-–—~－ ') + '至今'
                i += 1
            elif DATE_ONLY_RE.match(nxt):
                s = prefix + body.rstrip('-–—~－ ') + '–' + nxt
                i += 1
        else:
            head = bool(DATE_RE.match(body))
        if head:
            if cur:
                out.append(cur)
            cur = s
        elif cur is not None and _can_attach(cur, body):
            cur = cur + ' · ' + s
        elif SECTION_HEAD_RE.match(body.strip()):
            # 换节小标题本身没有信息量，丢掉并断开当前履历
            if cur:
                out.append(cur)
                cur = None
            # 「常用链接」「友情链接」后面全是页脚链接（「1.电子科技大学」），整段丢弃
            if body.strip() in LINK_TAIL_HEADS:
                break
        else:
            if cur:
                out.append(cur)
                cur = None
            out.append(s)
        i += 1
    if cur:
        out.append(cur)
    merged = []
    for x in out:
        parts = []
        for p in x.split(' · '):
            p = p.strip()
            if not p or (parts and (parts[-1].endswith(p) or p.endswith(parts[-1]))):
                continue
            parts.append(p)
        if parts:
            merged.append(' · '.join(parts))
    return merged


def _tidy_rec(rec, name):
    """清洗各字段文本，并剔除列表页混入的栏目噪声。"""
    out = {}
    for k, v in rec.items():
        if isinstance(v, list):
            v = [_zh_tidy(x) for x in v if isinstance(x, str)]
            v = [x for x in v if x and not _is_junk_item(x, name)]
            if k == 'intro':
                # 简介里的「姓名: …」「办公室 : …」属于头部字段，不算正文；
                # 被模板硬拆成多行的句子也在这里接回去
                v = [x for x in v if not _is_info_label(x) and not PRIV_HEAD_RE.match(x)]
                v = _join_wrapped(_drop_head_ext_labels(v))
                v = [y for x in v for y in _split_runon(x)]
            # 行首的「[1]」「2、」是模板的列表序号（也有独占一行的），前端逐条排版时
            # 只显得杂乱，这里统一剥掉；剥完若变成栏目名残片则再剔一次
            v = [_split_ordinal(x)[1].strip() for x in v]
            v = [x for x in v if x and not _is_junk_item(x, name)]
            # 先合并「时间 + 单位/职称」，再去重：否则重复出现的单位会被提前删掉，
            # 只剩「2004.4 -- 2006.12 · 助教」这种缺单位的条目
            if k in ('edu', 'work', 'social'):
                v = _merge_entries(v)
            seen, uniq = set(), []
            for x in v:
                if x not in seen:
                    seen.add(x)
                    uniq.append(x)
            if uniq:
                out[k] = uniq
        elif isinstance(v, str):
            v = _zh_tidy(v)
            if v:
                out[k] = v
    return out


def load_our_teachers():
    with open(TEACHERS_JS, encoding='utf-8') as f:
        raw = f.read()
    raw = raw[raw.index('{'):]
    data, _ = json.JSONDecoder().raw_decode(raw)
    names = []
    for t in data.get('teachers', []):
        n = (t.get('name') or '').strip()
        if n and n not in names:
            names.append(n)
    return names


def _norm_name(s):
    """姓名归一：全角转半角、去掉空格/间隔号/连字符，用于兜底匹配。
    评价文档里的外教姓名常被连写（AbolfazlBayat），官网写作 Abolfazl Bayat。"""
    s = unicodedata.normalize('NFKC', s)
    return re.sub(r'[\s\u3000·・•.\-—_]', '', s)


def _build_match(roster, names):
    """本库老师姓名 -> 官网条目（先精确匹配，失败再按归一化姓名唯一匹配）"""
    by_name, by_norm = {}, {}
    for p in roster:
        by_name.setdefault(p['name'], []).append(p)
        by_norm.setdefault(_norm_name(p['name']), []).append(p)
    match, missing = {}, []
    for n in names:
        hits = by_name.get(n)
        if hits:
            match[n] = hits[0]
            continue
        cand = by_norm.get(_norm_name(n)) or []
        if len(cand) == 1:                     # 归一化后唯一才对，避免张冠李戴
            match[n] = cand[0]
        else:
            missing.append(n)
    return match, missing


def run_profiles(limit=0, force=False):
    os.makedirs(PROF_DIR, exist_ok=True)
    roster = load_roster()
    names = load_our_teachers()
    match, missing = _build_match(roster, names)

    with open(MATCH, 'w', encoding='utf-8') as f:
        json.dump(match, f, ensure_ascii=False, indent=1)
    with open(MISSING, 'w', encoding='utf-8') as f:
        json.dump(missing, f, ensure_ascii=False, indent=1)

    targets = list(match.values())
    if limit:
        targets = targets[:limit]

    print('名录 %d 人 / 本库老师 %d 人 / 命中 %d / 未命中 %d'
          % (len(roster), len(names), len(match), len(missing)))
    if missing:
        print('  未命中示例：', '、'.join(missing[:15]))

    done = 0
    t0 = time.time()
    lock = threading.Lock()

    def work(p):
        nonlocal done
        r = fetch_one(p, force=force)
        with lock:
            done += 1
            if done % 50 == 0 or done == len(targets):
                el = time.time() - t0
                print('  进度 %4d/%4d  %.1fs  (%.1f/s)' % (done, len(targets), el, done / el if el else 0))
        return r

    with ThreadPoolExecutor(max_workers=WORKERS) as ex:
        list(ex.map(work, targets))

    ok = sum(1 for p in targets if os.path.exists(os.path.join(PROF_DIR, p['id'] + '.json')))
    print('抓取完成，缓存 %d 份' % ok)


def run_relists():
    """重抓「研究领域 / 获奖信息」子页，修正旧版解析混入的右栏噪声。

    主页缓存沿用以外的其他字段保持不变；抓取失败时保留旧值，不会丢数据。
    """
    match = json.load(open(MATCH, encoding='utf-8'))
    targets = list(match.values())
    done, touched = 0, 0
    t0 = time.time()
    lock = threading.Lock()

    def work(p):
        nonlocal done, touched
        c = os.path.join(PROF_DIR, p['id'] + '.json')
        if not os.path.exists(c):
            return
        with open(c, encoding='utf-8') as f:
            rec = json.load(f)
        if rec.get('error'):
            return
        try:
            html = fetch(p['url'])
        except Exception:                                # noqa: BLE001
            return
        links = {}
        for m2 in re.finditer(r'href="(/[^"]*?/zh_CN/([a-z]+)/\d+/list/index\.htm)[^"]*"', html):
            href, code = m2.group(1), m2.group(2)
            if code in ('yjgk', 'hjxx') and code not in links:
                links[code] = href

        changed = False
        if links.get('yjgk'):
            items = _fetch_list(links['yjgk'])
            if items is not None and items != rec.get('research_field', []):
                if items:
                    rec['research_field'] = items
                else:
                    rec.pop('research_field', None)
                changed = True
        if links.get('hjxx'):
            items = _fetch_list(links['hjxx'])
            if items is not None and items != rec.get('awards', []):
                if items:
                    rec['awards'] = items
                else:
                    rec.pop('awards', None)
                changed = True
        if changed:
            with open(c, 'w', encoding='utf-8') as f:
                json.dump(rec, f, ensure_ascii=False)
        with lock:
            done += 1
            if changed:
                touched += 1
            if done % 50 == 0 or done == len(targets):
                el = time.time() - t0
                print('  进度 %4d/%4d  %.1fs  (%.1f/s)' % (done, len(targets), el, done / el if el else 0))

    print('重抓研究领域/获奖信息：%d 位老师' % len(targets))
    with ThreadPoolExecutor(max_workers=WORKERS) as ex:
        list(ex.map(work, targets))
    print('完成，%d 位老师字段有变化' % touched)


def run_build():
    match = json.load(open(MATCH, encoding='utf-8'))
    roster = {p['id']: p for p in load_roster()}
    colleges = load_colleges()
    out, err = {}, 0
    for name, person in match.items():
        c = os.path.join(PROF_DIR, person['id'] + '.json')
        if not os.path.exists(c):
            continue
        with open(c, encoding='utf-8') as f:
            rec = json.load(f)
        if rec.get('error'):
            err += 1
            continue
        for k in ('id', 'url', 'slug', 'py', 'name'):
            rec.pop(k, None)
        # 早期缓存把「教师拼音名称」当成了英文名，与姓名拼音重复，这里剔除
        if not any(ch.isupper() for ch in rec.get('ename', '')):
            rec.pop('ename', None)
        rec = _tidy_rec(rec, name)
        rec = {k: v for k, v in rec.items() if v not in ('', [], None)}
        rec['slug'] = person['slug']
        if not rec.get('school') and colleges.get(name):
            rec['school'] = colleges[name]          # 学院列表兜底
        avatar = (roster.get(person['id']) or {}).get('avatar', '')
        if avatar and PHOTO_PLACEHOLDER not in avatar:
            rec['avatar'] = avatar                  # 仅收录真实照片，跳过默认占位图
        out[name] = rec

    n_school = sum(1 for r in out.values() if r.get('school'))
    n_photo = sum(1 for r in out.values() if r.get('avatar'))
    payload = {
        'meta': {
            'source': 'https://faculty.uestc.edu.cn/',
            'note': '官方主页信息，仅用于学生选课参考；联系方式等个人隐私字段已剔除。',
            'count': len(out),
            'school': n_school,
            'photo': n_photo,
            'roster': len(roster),
        },
        'faculty': out,
    }
    js = 'window.UESTC_FACULTY=' + json.dumps(payload, ensure_ascii=False, separators=(',', ':')) + ';\n'
    with open(OUT_JS, 'w', encoding='utf-8') as f:
        f.write(js)
    print('输出 %s  %d 位老师  %d 字节  (失败 %d)' % (OUT_JS, len(out), len(js), err))
    print('  含所属院系 %d 位 / 含真实照片 %d 位' % (n_school, n_photo))


def main():
    args = sys.argv[1:]
    step = args[0] if args else 'all'
    limit = int(args[args.index('--limit') + 1]) if '--limit' in args else 0
    force = '--force' in args

    if step in ('roster', 'all'):
        print('[1/4] 建立教师名录')
        build_roster()
    if step in ('colleges', 'all'):
        print('[2/4] 建立学院-教师映射')
        build_colleges()
    if step in ('profiles', 'all'):
        print('[3/4] 抓取个人主页')
        run_profiles(limit=limit, force=force)
    if step == 'relists':
        print('[3b] 重抓研究领域/获奖信息子页')
        run_relists()
    if step in ('build', 'all'):
        print('[4/4] 生成 faculty.js')
        run_build()


if __name__ == '__main__':
    main()
