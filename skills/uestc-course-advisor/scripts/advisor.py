#!/usr/bin/env python3
# MIT code. Student-directed API queries only. No database replication.
import argparse
import json
import sys
import unicodedata
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from urllib.error import URLError

REF = Path(__file__).resolve().parents[1] / 'references'
BASE = 'https://uestc-teacher-db.japaneast.cloudapp.azure.com/api/v1/'
PLANS = json.loads((REF / 'index.json').read_text(encoding='utf-8'))


def norm(s):
    return ''.join(unicodedata.normalize('NFKC', s).lower().split())


def find(word):
    q = norm(word)
    return [{k:v for k,v in plan.items() if k!='terms'} for plan in PLANS
            if q and any(q in norm(v) for v in [plan['name'],plan['school'],*plan['majors']])]


def term(pid, semester, major=''):
    if not 1 <= pid <= len(PLANS):
        raise ValueError('请从 find 的候选中选择方案 ID')
    p = PLANS[pid-1]
    options = p['terms'].get(str(semester), [])
    if major and p['majors'] and norm(major) not in map(norm,p['majors']):
        raise ValueError('专业或方向与所选方案不符，请先用 find 确认')
    if not options:
        raise ValueError('该方案没有此学期，请核对学制和年级')
    if major and len(options)>1:
        options = [x for x in options if norm(x[0])==norm(major)]
        if not options:
            raise ValueError('分流方向不匹配，请核对专业全称')
    result = dict(plan=p['name'],school=p['school'],chapter=[p['start'],p['end']],semester=semester,sections=options)
    if len(options)>1:
        result['warning']='请先用 --major 指明方向，不能合并多个方向'
    else:
        _,start,end=options[0]
        result['check']='按原件核对目标学期、方向、合并单元格及表下注释；相邻学期不要混选。'
        result['pages']=pages(start,end)
    return result


def pages(start,end):
    if not 1<=start<=end<=617 or end-start>=12:
        raise ValueError('请指定 1–617 中连续不超过 12 页')
    f = REF/'pages.json'
    if not f.exists():
        return {'提示':f'请读取完整版 PDF 第 {start}–{end} 页；源码不含原件。'}
    texts=json.loads(f.read_text(encoding='utf-8'))
    return {str(i):texts[i-1] if not 297<=i<=307 and len(texts[i-1].strip())>10 else
            (f'查看 references/visual/{i}.png 或 PDF 对应页' if 297<=i<=307 else '查看 PDF 对应页')
            for i in range(start,end+1)}


def api(path, body=None):
    request=Request(BASE+path,headers={'Content-Type':'application/json','User-Agent':'uestc-course-advisor/1.0'},
                    data=None if body is None else json.dumps(body).encode())
    with urlopen(request,timeout=12) as response:
        value=json.load(response)
    if not value.get('success') or not value.get('usage_policy',{}).get('notice'):
        raise ValueError('未获得有效的选课结果及使用说明')
    return value


def advise(course, teachers=None):
    if not course.strip() or len(course)>100 or '\n' in course:
        raise ValueError('只输入一个课程名')
    teachers=list(dict.fromkeys(s.strip() for s in teachers or [] if s.strip()))
    if len(teachers)>20 or any(len(s)>60 for s in teachers):
        raise ValueError('请按每次最多 20 位教师分组，只提交教师姓名')
    result=api('course?'+urlencode({'course':course}))
    names=teachers or result['data']['teachers']
    result['candidate_source']='学生提供的候选' if teachers else '历史记录，不是本期开课名单'
    if names:
        try:
            result['comparison']=api('compare',{'course':course,'teachers':names[:20]})['data']
        except (URLError,TimeoutError,ValueError):
            result['warning']='教师对比暂不可用，禁止据此推荐教师。'
    return result


if __name__=='__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    cli=argparse.ArgumentParser(description='电子科技大学 2026 级本科方案检索与教师对比')
    subs=cli.add_subparsers(required=True)
    f=subs.add_parser('find'); f.add_argument('word'); f.set_defaults(fn=find)
    t=subs.add_parser('term'); t.add_argument('pid',type=int); t.add_argument('semester',type=int); t.add_argument('--major',default=''); t.set_defaults(fn=term)
    p=subs.add_parser('pages'); p.add_argument('start',type=int); p.add_argument('end',type=int); p.set_defaults(fn=pages)
    a=subs.add_parser('advise'); a.add_argument('course'); a.add_argument('--teachers',nargs='+'); a.set_defaults(fn=advise)
    args=vars(cli.parse_args()); fn=args.pop('fn')
    try:
        print(json.dumps(fn(**args),ensure_ascii=False,indent=2))
    except (ValueError,URLError,TimeoutError) as exc:
        cli.error(str(exc))
