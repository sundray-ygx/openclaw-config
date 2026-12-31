// 从 01/02 两份 markdown 生成可视化预览 HTML。
// 运行：node preview/build.js
// 说明：只转换用到的 markdown 子集（标题 / 段落 / 列表 / 表格 / 代码块 / 引用 / 分隔线 / 粗体 / 行内代码）。
const fs = require('fs');
const path = require('path');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

/* ---------------- markdown 子集 ---------------- */

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function inline(s) {
  let t = esc(s);
  t = t.replace(/`([^`]+)`/g, (m, a) => '<code>' + a + '</code>');
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  return t;
}

const isTableRow = l => /^\s*\|/.test(l);
const isSep = l => /^\s*\|[\s:|-]+\|\s*$/.test(l) && l.includes('-');
const cells = l => l.trim().replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map(c => c.trim());

function mdToHtml(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let buf = [];
  let i = 0;

  const flush = () => {
    if (buf.length) {
      out.push('<p>' + inline(buf.join('')) + '</p>');
      buf = [];
    }
  };

  while (i < lines.length) {
    const raw = lines[i];
    const line = raw.trim();

    // 代码块
    if (/^```/.test(line)) {
      flush();
      const lang = line.slice(3).trim();
      const body = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) { body.push(lines[i]); i++; }
      i++;
      out.push('<pre data-lang="' + esc(lang) + '"><code>' + esc(body.join('\n')) + '</code></pre>');
      continue;
    }

    // 表格
    if (isTableRow(line)) {
      flush();
      const rows = [];
      while (i < lines.length && isTableRow(lines[i])) { rows.push(lines[i]); i++; }
      const head = cells(rows[0]);
      const bodyRows = rows.slice(1).filter(r => !isSep(r)).map(cells);
      let t = '<div class="tblwrap"><table><thead><tr>';
      t += head.map(h => '<th>' + inline(h) + '</th>').join('');
      t += '</tr></thead><tbody>';
      t += bodyRows.map(r => '<tr>' + r.map(c => '<td>' + inline(c) + '</td>').join('') + '</tr>').join('');
      t += '</tbody></table></div>';
      out.push(t);
      continue;
    }

    // 标题
    let m;
    if ((m = /^(#{2,4})\s+(.*)$/.exec(line))) {
      flush();
      const lv = Math.min(m[1].length, 6);
      out.push('<h' + lv + '>' + inline(m[2]) + '</h' + lv + '>');
      i++;
      continue;
    }

    // 引用
    if (/^>\s?/.test(line)) {
      flush();
      const q = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) { q.push(lines[i].trim().replace(/^>\s?/, '')); i++; }
      out.push('<blockquote><p>' + inline(q.join('')) + '</p></blockquote>');
      continue;
    }

    // 无序列表
    if (/^[-*]\s+/.test(line)) {
      flush();
      const items = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
        i++;
      }
      out.push('<ul>' + items.map(t => '<li>' + inline(t) + '</li>').join('') + '</ul>');
      continue;
    }

    // 有序列表
    if (/^\d+\.\s+/.test(line)) {
      flush();
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      out.push('<ol>' + items.map(t => '<li>' + inline(t) + '</li>').join('') + '</ol>');
      continue;
    }

    // 分隔线
    if (/^-{3,}$/.test(line)) { flush(); out.push('<hr>'); i++; continue; }

    // 空行
    if (line === '') { flush(); i++; continue; }

    buf.push(line);
    i++;
  }
  flush();
  return out.join('\n');
}

/* ---------------- 抽取章节 ---------------- */

function section(md, startRe, endRe) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const s = lines.findIndex(l => startRe.test(l));
  if (s < 0) throw new Error('找不到章节起始：' + startRe);
  let e = lines.length;
  for (let i = s + 1; i < lines.length; i++) if (endRe.test(lines[i])) { e = i; break; }
  return lines.slice(s + 1, e).join('\n');
}

const md1 = read('01-小红书主帖.md');
const md2 = read('02-知乎长文.md');

// 小红书：正文段落（引用块都是写给自己看的提示，不进正文）
const xhsBodyRaw = section(md1, /^## 三、正文/, /^## 四、/)
  .split('\n')
  .filter(l => !/^>/.test(l.trim()))
  .join('\n')
  .trim();
const xhsParas = xhsBodyRaw.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);

// 小红书：话题标签
const tagBlock = section(md1, /^## 五、话题标签/, /^## 六、/);
const tags = tagBlock.split('\n').filter(l => /^#/.test(l.trim())).join(' ').trim();

// 小红书：首评
const firstComment = (section(md1, /^## 六、首条评论/, /^## 七、/)
  .split('\n').find(l => l.trim().startsWith('>')) || '').replace(/^\s*>\s*/, '').trim();

// 知乎：正文
const zhihuBody = section(md2, /^## 二、正文/, /^## 三、/).replace(/\n-{3,}\s*$/, '').trim();
let zhihuHtml = mdToHtml(zhihuBody);

/* ---------------- 知乎：插入插图 ---------------- */

const fig = (src, alt, cap) =>
  '<figure><img src="../03-配图/' + src + '" alt="' + esc(alt) + '"><figcaption>' + esc(cap) + '</figcaption></figure>';

function insertBefore(hay, needle, add) {
  const idx = hay.indexOf(needle);
  if (idx < 0) { console.warn('  ! 插入点未找到：' + needle.slice(0, 40)); return hay; }
  return hay.slice(0, idx) + add + '\n' + hay.slice(idx);
}

// 知乎版不放场景图：第 1 节已经有一张可复制的 ASCII 拓扑，再插一张位图是重复。
zhihuHtml = insertBefore(zhihuHtml, '<h3>4. 正确的抽象',
  fig('02-why-drift.png', '两条默认路由', '图 1｜两条默认路由并存时，度量值小的那条赢'));
zhihuHtml = insertBefore(zhihuHtml, '<h3>5. 机制一',
  fig('03-two-roles.png', '两个角色', '图 2｜把网卡分成两个角色，规则就只剩三条'));
zhihuHtml = insertBefore(zhihuHtml, '<h3>8. 机制四',
  fig('04-grace.png', '去抖与键鼠看护', '图 3｜3 分钟去抖时间线，以及键鼠为什么要两层看护'));

/* ---------------- 小红书 HTML ---------------- */

const slides = [
  ['01-cover.png', '封面'],
  ['07-topology.png', '场景与拓扑'],
  ['02-why-drift.png', '为什么会漂移'],
  ['03-two-roles.png', '两个角色'],
  ['04-grace.png', '3 分钟去抖'],
  ['05-status.png', '体检结果'],
  ['06-pack.png', '资料包'],
];

const slideHtml = slides.map(([f, a]) =>
  '<img src="../03-配图/' + f + '" alt="' + esc(a) + '">').join('\n      ');

const xhsHtml = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>小红书预览｜锁屏回来网又断了</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;background:#e9e9e9;color:#222;
       font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
  .wrap{max-width:420px;margin:0 auto;padding:14px 12px 40px}
  .crumb{display:flex;justify-content:space-between;align-items:center;
         font-size:12px;color:#8a8a8a;padding:0 4px 10px}
  .crumb a{color:#ff2442;text-decoration:none}
  .phone{background:#fff;border-radius:26px;overflow:hidden;box-shadow:0 10px 34px rgba(0,0,0,.12)}
  .statusbar{display:flex;justify-content:space-between;align-items:center;
             padding:11px 20px 3px;font-size:12px;font-weight:700;color:#111}
  .statusbar .r{letter-spacing:2px;font-size:11px;color:#333}
  .appbar{display:flex;align-items:center;gap:9px;padding:9px 14px 11px}
  .back{font-size:17px;color:#333;width:16px}
  .avatar{width:33px;height:33px;border-radius:50%;flex:0 0 auto;
          background:linear-gradient(135deg,#ff9a5c,#ff2442);color:#fff;font-size:12px;
          display:flex;align-items:center;justify-content:center}
  .uname{font-size:14px;font-weight:600;color:#222}
  .follow{margin-left:auto;border:1px solid #ff2442;color:#ff2442;border-radius:999px;
          font-size:12px;padding:4px 13px;white-space:nowrap}
  .carousel{position:relative;background:#0b1224}
  .track{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none}
  .track::-webkit-scrollbar{display:none}
  .track img{width:100%;flex:0 0 100%;scroll-snap-align:center;display:block;aspect-ratio:3/4;object-fit:cover}
  .counter{position:absolute;right:12px;top:12px;background:rgba(0,0,0,.45);color:#fff;
           font-size:12px;padding:2px 10px;border-radius:999px}
  .dots{position:absolute;left:0;right:0;bottom:11px;display:flex;justify-content:center;gap:5px}
  .dot{width:5px;height:5px;border-radius:50%;background:rgba(255,255,255,.45);transition:.2s}
  .dot.on{background:#fff;width:14px;border-radius:3px}
  .body{padding:15px 16px 4px}
  h1{font-size:17.5px;line-height:1.45;margin:0 0 13px;font-weight:700;letter-spacing:.2px}
  .post p{font-size:15px;line-height:1.85;margin:0 0 15px;color:#2b2b2b}
  .tags{font-size:14px;line-height:2;color:#13386c;margin:2px 0 10px}
  .meta{font-size:12px;color:#9a9a9a;margin:0 0 14px}
  .divider{height:1px;background:#f2f2f2;margin:0}
  .chead{padding:15px 16px 2px;font-size:13px;color:#666}
  .clist{padding:0 16px 10px}
  .comment{display:flex;gap:10px;padding:11px 0}
  .cav{width:27px;height:27px;border-radius:50%;background:#d9d9d9;color:#777;font-size:11px;
       flex:0 0 auto;display:flex;align-items:center;justify-content:center}
  .cmain{flex:1;min-width:0}
  .cname{font-size:12px;color:#8a8a8a}
  .badge{background:#fff0f2;color:#ff2442;font-size:10px;border-radius:3px;padding:0 3px;margin-left:4px}
  .ctext{font-size:14px;line-height:1.7;color:#2b2b2b;margin-top:3px}
  .reply{margin-top:9px;background:#fafafa;border-radius:10px;padding:9px 11px}
  .reply .ctext{margin-top:2px;font-size:13.5px}
  .actionbar{display:flex;align-items:center;gap:14px;padding:10px 14px 14px;
             border-top:1px solid #f2f2f2;background:#fff}
  .input{flex:1;background:#f4f4f4;border-radius:999px;padding:8px 14px;color:#aaa;font-size:13px}
  .act{font-size:12px;color:#555;white-space:nowrap}
  .legend{max-width:420px;margin:14px auto 0;padding:0 6px;font-size:12px;color:#8a8a8a;line-height:1.75}
</style>
</head>
<body>
<div class="wrap">
  <div class="crumb"><span>小红书 · 图文预览</span><a href="02-知乎预览.html">看知乎版 →</a></div>

  <div class="phone">
    <div class="statusbar"><span>9:41</span><span class="r">●●●  ⌁  ▮</span></div>

    <div class="appbar">
      <span class="back">‹</span>
      <div class="avatar">你</div>
      <div class="uname">你的昵称</div>
      <div class="follow">关注</div>
    </div>

    <div class="carousel">
      <div class="track" id="track">
      ${slideHtml}
      </div>
      <div class="counter" id="counter">1/7</div>
      <div class="dots" id="dots">${slides.map((_, i) => '<span class="dot' + (i === 0 ? ' on' : '') + '"></span>').join('')}</div>
    </div>

    <div class="body">
      <h1>「锁屏回来网就断」这事我修了三个月</h1>
      <div class="post">
      ${xhsParas.map(p => '<p>' + p.split('\n').map(l => inline(l.trim())).join('<br>') + '</p>').join('\n      ')}
      </div>
      <div class="tags">${esc(tags)}</div>
      <div class="meta">编辑于 今天 18:32 · 上海</div>
    </div>

    <div class="divider"></div>
    <div class="chead">共 186 条评论</div>
    <div class="clist">
      <div class="comment">
        <div class="cav">你</div>
        <div class="cmain">
          <div class="cname">你的昵称<span class="badge">作者</span></div>
          <div class="ctext">${esc(firstComment)}</div>
        </div>
      </div>

      <div class="comment">
        <div class="cav">读</div>
        <div class="cmain">
          <div class="cname">工位在窗边</div>
          <div class="ctext">我就是这样！！有线一插就上不了外网，一直以为路由器坏了，来回重启了好几次</div>
          <div class="reply">
            <div class="cname">你的昵称<span class="badge">作者</span></div>
            <div class="ctext">先跑一条 Get-NetRoute 0.0.0.0/0，看是不是有两条。有两条基本就能确认了。</div>
          </div>
        </div>
      </div>

      <div class="comment">
        <div class="cav">路</div>
        <div class="cmain">
          <div class="cname">路由表观察员</div>
          <div class="ctext">改路由不怕出事吗，公司网的东西不太敢动</div>
          <div class="reply">
            <div class="cname">你的昵称<span class="badge">作者</span></div>
            <div class="ctext">只动我自己声明的那块网卡，别的网卡包括 VPN 一概不碰；也随时能一键卸掉，持久路由会保留。</div>
          </div>
        </div>
      </div>
    </div>

    <div class="actionbar">
      <div class="input">说点什么...</div>
      <div class="act">♡ 3,286</div>
      <div class="act">☆ 2,109</div>
      <div class="act">◌ 186</div>
    </div>
  </div>

  <div class="legend">
    预览说明：手机外壳、头像、昵称、点赞收藏数为示意；标题、正文、话题标签、首评均从
    <code>01-小红书主帖.md</code> 自动读取，配图引用 <code>03-配图/*.png</code> 原图。
    左右拖动或点击下方圆点可翻看 7 张图。
  </div>
</div>

<script>
(function () {
  var track = document.getElementById('track');
  var dots = Array.prototype.slice.call(document.querySelectorAll('.dot'));
  var counter = document.getElementById('counter');
  function sync() {
    var w = track.clientWidth || 1;
    var i = Math.round(track.scrollLeft / w);
    if (i < 0) i = 0;
    if (i > dots.length - 1) i = dots.length - 1;
    dots.forEach(function (d, k) { d.classList.toggle('on', k === i); });
    counter.textContent = (i + 1) + '/' + dots.length;
  }
  track.addEventListener('scroll', sync, { passive: true });
  dots.forEach(function (d, i) {
    d.addEventListener('click', function () { track.scrollTo({ left: i * track.clientWidth, behavior: 'smooth' }); });
  });
})();
</script>
</body>
</html>
`;

/* ---------------- 知乎 HTML ---------------- */

const zhihuDoc = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>知乎预览｜Windows 无线走外网、有线走内网</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;background:#fff;color:#121212;
       font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
  .topbar{position:sticky;top:0;z-index:9;background:#fff;border-bottom:1px solid #f0f0f0}
  .topin{max-width:1000px;margin:0 auto;display:flex;align-items:center;gap:18px;height:52px;padding:0 20px}
  .logo{font-size:23px;font-weight:800;color:#0084ff;letter-spacing:-1.5px}
  .srch{flex:1;max-width:400px;background:#f6f6f6;border-radius:999px;height:32px;
        display:flex;align-items:center;padding:0 14px;font-size:13px;color:#a5a5a5}
  .wbtn{margin-left:auto;background:#0084ff;color:#fff;border-radius:4px;font-size:14px;padding:6px 15px}
  .page{max-width:760px;margin:0 auto;padding:26px 20px 60px}
  .crumb{font-size:12px;color:#999;margin-bottom:14px}
  .crumb a{color:#0084ff;text-decoration:none}
  h1{font-size:30px;line-height:1.42;margin:6px 0 18px;letter-spacing:-.3px}
  .author{display:flex;align-items:center;gap:11px;padding:0 0 18px;border-bottom:1px solid #f0f0f0}
  .aav{width:40px;height:40px;border-radius:50%;flex:0 0 auto;
       background:linear-gradient(135deg,#4facfe,#0084ff);color:#fff;
       display:flex;align-items:center;justify-content:center;font-size:14px}
  .aname{font-size:15px;font-weight:600}
  .adesc{font-size:12px;color:#999;margin-top:3px}
  .follow2{margin-left:auto;border:1px solid #0084ff;color:#0084ff;background:#fff;
           border-radius:4px;font-size:13px;padding:5px 15px}
  .content{margin-top:26px;font-size:17px;line-height:1.9;color:#121212}
  .content p{margin:0 0 20px}
  .content h3{font-size:21px;line-height:1.5;margin:40px 0 15px;font-weight:700}
  .content strong{font-weight:700}
  .content code{background:#f2f3f5;border-radius:4px;padding:1px 5px;font-size:.9em;
                font-family:Consolas,Menlo,monospace;color:#0b5fc7}
  .content pre{background:#f6f8fa;border:1px solid #eaecef;border-radius:8px;
               padding:16px 18px;overflow:auto;margin:0 0 22px}
  .content pre code{background:none;padding:0;color:#24292e;font-size:13.5px;line-height:1.75}
  .content ul,.content ol{margin:0 0 20px;padding-left:26px}
  .content li{margin:7px 0}
  .content blockquote{margin:0 0 20px;padding:2px 0 2px 16px;
                      border-left:4px solid #e6e6e6;color:#5b5b5b}
  .content blockquote p{margin:0}
  .tblwrap{overflow-x:auto;margin:0 0 22px}
  .content table{border-collapse:collapse;width:100%;font-size:15px}
  .content th{background:#f7f7f7;font-weight:600;text-align:left;color:#333;
              border:1px solid #ebebeb;padding:9px 12px;white-space:nowrap}
  .content td{border:1px solid #ebebeb;padding:9px 12px;vertical-align:top;line-height:1.75}
  .content hr{border:0;border-top:1px solid #eee;margin:32px 0}
  figure{margin:26px 0}
  figure img{width:100%;display:block;border-radius:10px;border:1px solid #eee}
  figcaption{font-size:13px;color:#999;text-align:center;margin-top:10px}
  .foot{margin-top:46px;padding-top:20px;border-top:1px solid #f0f0f0;display:flex;gap:12px;align-items:center}
  .fbtn{border:1px solid #e6e6e6;border-radius:999px;padding:8px 22px;font-size:14px;color:#555}
  .fbtn.primary{background:#0084ff;border-color:#0084ff;color:#fff}
  .legend{max-width:760px;margin:0 auto;padding:0 20px 46px;font-size:12px;color:#999;line-height:1.75}
</style>
</head>
<body>
  <div class="topbar">
    <div class="topin">
      <span class="logo">知乎</span>
      <div class="srch">搜索你感兴趣的内容</div>
      <span class="wbtn">写文章</span>
    </div>
  </div>

  <div class="page">
    <div class="crumb"><a href="01-小红书预览.html">← 看小红书版</a></div>

    <h1>如何让 Windows 的无线只走外网、有线只走内网，并且长期自动维持？</h1>

    <div class="author">
      <div class="aav">你</div>
      <div>
        <div class="aname">你的昵称</div>
        <div class="adesc">把重复劳动自动化 · 双网卡 / 键鼠共享</div>
      </div>
      <div class="follow2">+ 关注</div>
    </div>

    <div class="content">
${zhihuHtml}
    </div>

    <div class="foot">
      <div class="fbtn primary">▲ 赞同 1.2 万</div>
      <div class="fbtn">分享</div>
      <div class="fbtn">收藏</div>
      <div class="fbtn">喜欢</div>
    </div>
  </div>

  <div class="legend">
    预览说明：顶部导航、作者信息、赞同数为示意；标题与正文从
    <code>02-知乎长文.md</code> 的「二、正文」自动转换，图片引用 <code>03-配图/*.png</code> 原图。
  </div>
</body>
</html>
`;

/* ---------------- 写出 ---------------- */

const f1 = path.join(HERE, '01-小红书预览.html');
const f2 = path.join(HERE, '02-知乎预览.html');
fs.writeFileSync(f1, xhsHtml, 'utf8');
fs.writeFileSync(f2, zhihuDoc, 'utf8');

const url = f => 'file:///' + encodeURI(f.replace(/\\/g, '/'));
console.log('生成完成');
console.log('  段落数(小红书):', xhsParas.length, '| 正文字数:', xhsParas.join('').length);
console.log('  标签:', tags);
console.log('  知乎正文字符数:', zhihuBody.length);
console.log('  知乎 HTML 长度:', zhihuHtml.length);
console.log('  ' + url(f1));
console.log('  ' + url(f2));
