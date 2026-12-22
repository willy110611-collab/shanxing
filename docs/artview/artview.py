# 美術圖多格檢視網站：讀 docs/GEMINI繪圖清單.md 和 art/，產生（這份程式所在 checkout 的）tools/artview_out/（tools/ 不進版控）
# 用法（在主資料夾跑）：python docs/artview/artview.py [--doc 清單路徑] [--art 額外art資料夾 ...]
#   --art 可以給好幾個（例如還沒併進 main 的分支 worktree 的 art），排前面的優先，最後才用主資料夾 art/
#   原圖 art/raw 一律讀主資料夾的（worktree 裡通常沒有）。
# 產生後用 claude-artifacts 的 publish_files 發布 tools/artview_out 裡的所有檔案（index.html、thumbs.json、z/*.json）。
import argparse, base64, io, json, os, re, subprocess, sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
try:  # 主資料夾（worktree 也找得到）
    MAIN = os.path.dirname(os.path.abspath(subprocess.check_output(
        ['git', 'rev-parse', '--git-common-dir'], cwd=REPO, encoding='utf-8').strip()))
except Exception:
    MAIN = REPO
OUT = os.path.join(REPO, 'tools', 'artview_out')

# 要重畫的圖（畫好放進遊戲後，從這裡拿掉）
REDRAW = {
    'zk_cypress': '要像台灣紅檜（針葉樹），不是闊葉大樹',
    'item_ribbon': '只要紅色蝴蝶結，不要長椅',
}
# 動畫調整台（desk.js）在遊戲資料夾標的「要重畫」：docs/artview/redraw.json（主資料夾的），併進 REDRAW
try:
    with open(os.path.join(MAIN, 'docs', 'artview', 'redraw.json'), encoding='utf-8') as _fp:
        REDRAW.update(json.load(_fp))
except (OSError, ValueError):
    pass
IMG_EXT = ('.webp', '.jpg', '.jpeg', '.png', '.jfif')
THUMB = 240
ZOOM = 900
CHUNK = 40


def parse_doc(path):
    groups, cur, sub = [], None, ''
    for line in open(path, encoding='utf-8'):
        line = line.rstrip('\n')
        if line.startswith('## '):
            cur = {'title': line[3:].strip().replace('`', ''), 'items': []}
            groups.append(cur); sub = ''
            continue
        if line.startswith('### '):
            sub = line[4:].strip().replace('`', ''); continue
        if cur is None or not line.startswith('|') or re.match(r'^\|[\s:|-]+\|?$', line):
            continue
        cells = [c.strip() for c in line.strip().strip('|').split('|')]
        names = re.findall(r'`([A-Za-z0-9_]+)`', cells[0])
        if not names:
            continue
        prompt = cells[-1] if len(cells) > 1 else ''
        prompt = re.sub(r'\*\*|`', '', prompt)
        refs = re.findall(r'拼成\s*`([A-Za-z0-9_]+)`', '|'.join(cells[1:]))
        if not refs and '同上' in '|'.join(cells[1:]) and cur['items']:
            refs = cur['items'][-1]['refs']
        for n in names:
            cur['items'].append({'name': n, 'sub': sub, 'prompt': prompt, 'refs': refs})
    return [g for g in groups if g['items']]


def index_dir(d):
    m = {}
    if not os.path.isdir(d):
        return m
    for f in os.listdir(d):
        stem, ext = os.path.splitext(f)
        if ext.lower() in IMG_EXT:
            m.setdefault(stem, os.path.join(d, f))
    return m


def index_raw(d):
    m = {}
    for dp, _, fs in os.walk(d):
        for f in fs:
            stem, ext = os.path.splitext(f)
            if ext.lower() not in IMG_EXT:
                continue
            p = os.path.join(dp, f)
            for t in set(re.findall(r'[A-Za-z0-9_]+', stem)):
                if t not in m or os.path.getmtime(p) > os.path.getmtime(m[t]):
                    m[t] = p
    return m


def frame_of(name, s):
    return re.fullmatch(re.escape(name) + r'_?\d+', s)


def find_art(name, art):
    if name in art:
        return name
    for s in sorted(art):
        if frame_of(name, s):
            return s
    return None


def enc(p, size, q):
    im = Image.open(p)
    im.load()
    has_a = im.mode in ('RGBA', 'LA') or (im.mode == 'P' and 'transparency' in im.info)
    im = im.convert('RGBA' if has_a else 'RGB')
    im.thumbnail((size, size), Image.LANCZOS)
    b = io.BytesIO()
    im.save(b, 'WEBP', quality=q, method=5)
    return 'data:image/webp;base64,' + base64.b64encode(b.getvalue()).decode()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--doc', default=os.path.join(MAIN, 'docs', 'GEMINI繪圖清單.md'))
    ap.add_argument('--art', action='append', default=[])
    a = ap.parse_args()

    groups = parse_doc(a.doc)
    art = {}
    for d in [os.path.join(MAIN, 'art')] + a.art[::-1]:
        art.update(index_dir(d))  # 後面蓋前面：--art 優先
    raw = index_raw(os.path.join(MAIN, 'art', 'raw'))

    items, used, imgs = [], set(), {}
    for gi, g in enumerate(groups):
        for it in g['items']:
            n = it['name']
            s = find_art(n, art)
            src = art[s] if s else raw.get(n)
            if not s:  # 例如 hk_stairs_1 拼成 hiker_stairs10：同一列寫到的成品在遊戲裡就算到了
                s = next((find_art(r, art) for r in it['refs'] if find_art(r, art)), None)
                src = src or (art[s] if s else None)
            st = 'redraw' if n in REDRAW else 'ok' if s else 'raw' if n in raw else 'miss'
            if s:
                used.add(s)
            if src:
                imgs[n] = src
            items.append({'g': gi, 'n': n, 's': st, 'sub': it['sub'], 'p': it['prompt'],
                          'note': REDRAW.get(n, ''), 'k': n if src else None,
                          'f': os.path.basename(src) if src else ''})
    titles = [g['title'] for g in groups]
    extra = sorted(s for s in art if s not in used and not any(frame_of(u, s) for u in used)
                   and s not in {it['n'] for it in items})
    if extra:
        titles.append('清單外（遊戲裡有、清單沒寫）')
        for s in extra:
            imgs[s] = art[s]
            items.append({'g': len(titles) - 1, 'n': s, 's': 'extra', 'sub': '', 'p': '', 'note': '',
                          'k': s, 'f': os.path.basename(art[s])})

    os.makedirs(os.path.join(OUT, 'z'), exist_ok=True)
    for f in os.listdir(os.path.join(OUT, 'z')):
        os.remove(os.path.join(OUT, 'z', f))
    thumbs = {}
    for k in sorted(imgs):
        try:
            thumbs[k] = enc(imgs[k], THUMB, 60)
        except Exception as e:
            print('讀不到', imgs[k], e, file=sys.stderr)
    keys = sorted(thumbs)
    zmap = {}
    for c in range(0, len(keys), CHUNK):
        part = {k: enc(imgs[k], ZOOM, 75) for k in keys[c:c + CHUNK]}
        for k in part:
            zmap[k] = c // CHUNK
        with open(os.path.join(OUT, 'z', f'{c // CHUNK}.json'), 'w', encoding='utf-8') as fp:
            json.dump(part, fp)
    with open(os.path.join(OUT, 'thumbs.json'), 'w', encoding='utf-8') as fp:
        json.dump(thumbs, fp)
    for it in items:
        it['z'] = zmap.get(it['k'], -1)

    data = json.dumps({'titles': titles, 'items': items}, ensure_ascii=False).replace('</', '<\\/')
    tpl = open(os.path.join(HERE, 'tpl.html'), encoding='utf-8').read()
    with open(os.path.join(OUT, 'index.html'), 'w', encoding='utf-8') as fp:
        fp.write(tpl.replace('/*DATA*/null', data))
    # 動畫調整台：把 js/art.js 的切格程式原封不動塞進 desk.js（記號跟 desk.js 的 SEG_MARK 一樣），附上指紋讓調整台檢查遊戲有沒有改過
    src = open(os.path.join(REPO, 'js', 'art.js'), encoding='utf-8').read().replace('\r\n', '\n')
    def cut(a, b):
        i, j = src.find(a), src.find(b)
        if i < 0 or j <= i:
            sys.exit('js/art.js 裡找不到 ' + a + '：desk.js 的 SEG_MARK 要跟著改')
        return src[i:j]
    seg1, seg2 = cut('const WALK16 = ', '// 解開的圖（e.live）才拿得到'), cut('function frameOf(e, i)', 'A.drawFrame = function')
    whole = seg1 + '\n/*--*/\n' + seg2
    h = 0x811c9dc5
    for ch in whole:
        h = ((h ^ ord(ch)) * 0x01000193) & 0xffffffff
    desk = open(os.path.join(HERE, 'desk.js'), encoding='utf-8').read().replace('\r\n', '\n')
    desk = desk.replace('/*ARTJS_SEGMENT*/', seg1).replace('/*ARTJS_PUT*/', seg2).replace('/*SEG_HASH*/', format(h, 'x') + ':' + str(len(whole)))
    with open(os.path.join(OUT, 'desk.js'), 'w', encoding='utf-8', newline='\n') as fp:
        fp.write(desk)

    cnt = {}
    for it in items:
        cnt[it['s']] = cnt.get(it['s'], 0) + 1
    files = [os.path.join(dp, f) for dp, _, fs in os.walk(OUT) for f in fs]
    print(json.dumps(cnt, ensure_ascii=False), f'檔案 {len(files)} 個，共 {sum(map(os.path.getsize, files)) / 1048576:.1f} MB')
    print(OUT)


if __name__ == '__main__':
    main()
