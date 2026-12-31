群晖 NAS 私人电子书系统 · Hermes 执行单

用途：直接整段喂给 NAS 上的 Hermes，由它按步骤落地。

一、要解决的问题

# 痛点 后果

1 微信读书大部分书要会员 想看的书看不了

2 书从 z-library / NAS 零散下载 书散落多处，找不到、重复、无封面

3 没有统一书架和阅读进度 手机看一半，电脑接不上

4 没有分类、排名、热度 不知道下一本看什么

二、目标场景

• 随时看：家里/公司/手机，打开就能接着上次的进度读

• 统一书库：所有书一处存放，自动刮封面、简介、作者、标签

• 找书发现：按分类/评分/热度推荐，生成"本周书单"

• 自动整理：新书丢进目录，自动识别、改名、归类、去重

三、解决方案（三层架构）


Hermes（大脑）→ Calibre 书库（底座）→ Calibre-Web / Talebook（阅读前端）→ 手机 OPDS


层 组件 职责

底座 Calibre 书库（metadata.db + 文件） 存书、元数据、标签、评分、去重、转格式

前端 Calibre-Web（主力） 网页阅读、书架、进度、Kindle 推送、多用户

前端 Talebook（发现页，可选） 界面现代，做推荐位和分类浏览

大脑 Hermes 自动归档、刮元数据、算热度、生成书单

移动端 KOReader / Moon+ Reader / KyBook 走 OPDS 连书库，进度同步

⚠️ 边界：不做自动爬 z-library。Hermes 只负责"整理 + 刮公开元数据 + 推荐"，书由用户手动放进 import 目录。

四、NAS 部署清单

1. 建目录

/volume1/book/
├── library/      # Calibre 书库（metadata.db 放这里）
├── import/       # 新书投放区，Hermes 处理
├── covers/       # 封面缓存
└── docker/
    ├── calibre-web/config/
    └── talebook/data/


2. 部署 Calibre-Web

services:
  calibre-web:
    image: lscr.io/linuxserver/calibre-web:latest
    container_name: calibre-web
    ports:
      - "8083:8083"
    volumes:
      - /volume1/book/library:/books
      - /volume1/book/docker/calibre-web/config:/config
    environment:
      - PUID=1026          # 用 id 命令查实际值
      - PGID=100
      - TZ=Asia/Shanghai
    restart: unless-stopped


• 首次登录 admin / admin123，书库路径填 /books，立即改密码

• 开启 OPDS（默认 /opds），手机端用这个地址连

3. 部署 Talebook（可选，做发现页）

services:
  talebook:
    image: talebook/calibre-webserver:latest
    container_name: talebook
    ports:
      - "8084:80"
    volumes:
      - /volume1/book/library:/data/library
      - /volume1/book/docker/talebook:/data
    restart: unless-stopped


4. 外网访问

• 群晖 控制面板 → 登录门户 → 高级 → 反向代理

• 来源 book.你的域名.com:443 → 目标 localhost:8083

• 配 DDNS + Let's Encrypt 证书

• 不要直接端口映射到公网

5. 手机端

设备 App 连接方式

iOS KyBook 3 OPDS → https://book.域名/opds

Android Moon+ Reader / KOReader 同上

墨水屏 KOReader 直接同步进度

五、Hermes 执行任务

阶段 1：环境自检


1. 检查 /volume1/book 目录结构，缺失就创建
2. 执行 docker compose up -d 部署 calibre-web（端口 8083）
3. 验证 http://localhost:8083 可访问，OPDS /opds 返回正常
4. 输出访问地址、默认账号、需要改的配置项


阶段 2：书库初始化


1. 扫描 /volume1/book/library 现有书籍，统计数量与格式分布
2. 对无元数据的书，按"文件名猜书名+作者 → 查豆瓣/Open Library"补全
3. 统一打标签：类型（悬疑/历史/科幻/技术/文学）、来源（微信读书/z-library/NAS）、状态（未读/在读/已读）
4. 重复书籍（同 ISBN 或同书名+作者）列出清单，等我确认后合并
5. 输出《书库体检报告》：总数、缺封面数、缺元数据数、重复数


阶段 3：自动归档管道


监听 /volume1/book/import：
1. 新文件出现 → 识别书名作者
2. 查公开元数据补封面/简介/ISBN
3. 转成 EPUB（如为 TXT/MOBI）
4. 打标签后移入 /volume1/book/library/分类目录
5. 追加一行日志到 /volume1/book/import.log
6. 处理失败的文件移到 /import/_failed 并说明原因


阶段 4：推荐与热度


每周日 20:00 执行：
1. 读 metadata.db，筛选"未读"书籍
2. 热度分 = 豆瓣评分×0.4 + 标签匹配我的偏好×0.4 + 入库时间新近度×0.2
3. 输出《本周书单》：TOP10，每本附一句推荐理由
4. 统计：本月读完几本、在读几本、哪个分类最多
5. 结果写到 /volume1/book/weekly.md，并推送通知


阶段 5：日常问答（随时可问）


- "我有哪些东野圭吾的书没读？"
- "帮我找本 30 万字以内的悬疑，评分 8 分以上"
- "这本书我读到哪了？"
- "书库还缺哪些系列的后几部？"


六、验收标准

项 通过条件

能看 浏览器 http://NAS_IP:8083 打开书库，能翻页阅读

能同步 手机 OPDS 连上，读到第 50 页，电脑打开是第 50 页

能自动 往 import 丢一本 TXT，5 分钟内出现在书库且带封面

能推荐 收到一份带理由的 TOP10 书单

能外网 4G 网络下用域名访问正常

七、落地顺序

1. 先跑通：阶段 1 + 2（装好 + 书库体检）
2. 再自动化：阶段 3（归档管道）
3. 最后加智能：阶段 4 + 5（推荐 + 问答）
4. 可选增强：Talebook 发现页 + 反代外网

这份执行单可以直接整段粘贴给 Hermes，让它从"阶段 1：环境自检"开始逐条执行。 如果 Hermes 在执行中报错（比如 PUID 不对、端口占用），把报错原文发我，我帮你定位。
