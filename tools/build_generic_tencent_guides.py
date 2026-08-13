from pathlib import Path
import runpy
from docx import Document
from docx.shared import RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH

ROOT=Path(__file__).resolve().parents[1]
ns=runpy.run_path(str(ROOT/'tools'/'build_tencent_cloud_guides.py'))
OUT=ns['OUT']; IMG=ns['IMG']
setup,title,box,heading,step,bullets,image,code,para=(ns[x] for x in ['setup','title','box','heading','step','bullets','image','code','para'])

def release():
 d=Document();setup(d,'通用发布手册 | Codex 项目发布到腾讯云')
 title(d,'Codex 开发完成后，怎样发布到腾讯云','通用图文流程：任何静态网站都按同一套方法发布')
 box(d,'先改正一个误解：','/aladdin/、aladdin-agent、aladdin-static-deploy.tar.gz 都只是阿拉丁官网的示例名，不是固定规则。每个项目都必须有自己的“项目代号”。','FFF3E8')
 heading(d,'每次发布，只确定 3 个名称')
 bullets(d,['项目代号：只能用英文小写、数字和短横线，例如 brand-site。','压缩包：/root/项目代号.tar.gz，例如 /root/brand-site.tar.gz。','访问路径：/项目代号/，例如 http://82.156.227.3:8080/brand-site/。'])
 box(d,'三条硬规则：','项目代号不能有空格、中文或大写字母；不能和其他人重复；压缩包、目录、网址必须都使用同一个代号。','E8EEF5')
 image(d,IMG['overview'],'图 1：腾讯云实例详情页；所有操作从“文件管理”“防火墙”“执行命令”进入。')
 d.add_page_break()
 heading(d,'第一步：让 Codex 交付可发布包')
 para(d,'项目做完后，把下面这段话直接发给 Codex。Codex 要先构建，再给你一个 .tar.gz 文件。')
 code(d,'''请把当前项目构建成可部署的静态网站。
项目代号：brand-site
访问路径：/brand-site/
请确保网站资源路径适配 /brand-site/，
最后生成 brand-site.tar.gz，供腾讯云 Linux 服务器发布使用。''')
 box(d,'为什么先说访问路径：','网站里的图片、JS、CSS 路径必须与 /项目代号/ 一致，否则网页可能打开但图片、动效或样式缺失。')
 heading(d,'第二步：进入服务器，确认端口')
 step(d,1,'点击实例卡片','在“服务器”页面点“我的网站服务器”。')
 step(d,2,'点击“防火墙”','它在详情页顶部标签栏。')
 step(d,3,'确认 8080','必须看到：协议 TCP、端口 8080、策略“允许”。端口只需第一次配置。')
 image(d,IMG['firewall'],'图 2：正确状态是“TCP / 8080 / 允许”。')
 d.add_page_break()
 heading(d,'第三步：上传发布包')
 step(d,1,'点击“文件管理”','确认路径栏显示 /root。')
 step(d,2,'点击“上传”→“上传文件”','选择 Codex 给你的 brand-site.tar.gz。')
 step(d,3,'等待文件出现','列表显示 brand-site.tar.gz 和文件大小，才算上传完成。')
 image(d,IMG['files'],'图 3：文件管理页面；上方按钮为“上传”，当前目录为 /root。')
 image(d,IMG['uploaded'],'图 4：文件上传成功后，会出现在文件列表中。')
 box(d,'团队约定：','不要覆盖或删除 /root 里不属于自己的压缩包；每个人使用不同项目代号，文件名自然不会冲突。','E8EEF5')
 d.add_page_break()
 heading(d,'第四步：用“执行命令”发布')
 para(d,'不要使用 OrcaTerm 粘贴大段命令。请点详情页上方“执行命令”；它在服务器后台运行，浏览器断开也不会中断。')
 step(d,1,'点击“执行命令”','进入后点击左侧蓝色“执行命令”。')
 step(d,2,'点击“新建命令”','命令名称写：发布-brand-site；命令类型选 SHELL。')
 step(d,3,'只改下一页命令的第一行','把 PROJECT=brand-site 改成你的项目代号，其他内容原样粘贴。')
 step(d,4,'点击“保存并执行”','选择实例时只勾选“我的网站服务器”，再点“执行”。')
 image(d,IMG['commands'],'图 5：点击“执行命令”进入执行记录；绿色“命令成功”才代表发布完成。')
 d.add_page_break()
 heading(d,'团队通用发布命令（只改第一行）')
 code(d,'''set -e
PROJECT=brand-site
ARCHIVE=/root/$PROJECT.tar.gz
WEB_ROOT=/var/www/$PROJECT
URL_PATH=/$PROJECT

rm -rf "$WEB_ROOT"
mkdir -p "$WEB_ROOT"
tar -xzf "$ARCHIVE" -C "$WEB_ROOT"
test -f "$WEB_ROOT/index.html"

cat > /etc/nginx/sites-available/$PROJECT-8080 <<EOF
server {
    listen 8080;
    listen [::]:8080;
    server_name _;
    location = $URL_PATH { return 301 $URL_PATH/; }
    location $URL_PATH/ {
        alias $WEB_ROOT/;
        index index.html;
        try_files \$uri \$uri/ $URL_PATH/index.html;
    }
}
EOF
ln -sfn /etc/nginx/sites-available/$PROJECT-8080 /etc/nginx/sites-enabled/$PROJECT-8080
nginx -t
systemctl enable --now nginx
systemctl restart nginx
curl -I http://127.0.0.1:8080$URL_PATH/''')
 box(d,'发布完成后：','访问 http://82.156.227.3:8080/brand-site/。若失败，点失败记录右侧“查看执行详情”，把黑色“执行结果”截图交给 Codex。')
 heading(d,'发布前 30 秒检查')
 bullets(d,['项目代号没有空格、中文或大写字母。','压缩包名、PROJECT 名、访问路径三处完全一致。','执行状态是绿色“命令成功”。','浏览器打开的是 /项目代号/，最后带斜杠。'])
 d.save(OUT/'Codex项目发布到腾讯云_通用图文手册.docx')

def daily():
 d=Document();setup(d,'日常管理手册 | 腾讯云轻量应用服务器')
 title(d,'腾讯云服务器日常管理：保留什么，删除什么','给同事的简明规则：先分清“删项目”和“删服务器”')
 box(d,'先分清：','删除一个项目只让一个网址下线；退还/销毁服务器会最终清除整台服务器的数据。')
 heading(d,'常用操作一览')
 bullets(d,['更新项目：上传同项目的新包，再运行发布命令。','删除一个项目：只删 /var/www/项目代号 和对应 Nginx 配置。','删除上传包：在“文件管理”的 /root 中删除对应 .tar.gz。','暂时停止：点击右上角“关机”。','永久不用：在“概要”页选择“退还/销毁”。'])
 image(d,IMG['overview'],'图 1：详情页顶部入口；右上角有“关机”，标签栏有“文件管理”“执行命令”。')
 d.add_page_break()
 heading(d,'A. 更新或删除一个项目')
 step(d,1,'更新','让 Codex 用原项目代号构建新包，上传 /root/项目代号.tar.gz，再运行发布命令。')
 step(d,2,'删除','进入“执行命令”→左侧“执行命令”→“新建命令”→SHELL；只改下面第一行。')
 code(d,'''set -e
PROJECT=brand-site
rm -rf /var/www/$PROJECT
rm -f /etc/nginx/sites-enabled/$PROJECT-8080
rm -f /etc/nginx/sites-available/$PROJECT-8080
nginx -t
systemctl reload nginx''')
 box(d,'删除后的范围：','只有 /brand-site/ 这个网址下线；服务器、其它网站、其它项目和公网 IP 都保留。')
 heading(d,'B. 删除上传过的部署包')
 step(d,1,'点击“文件管理”','确认路径栏是 /root。')
 step(d,2,'勾选准确的文件','例如 brand-site.tar.gz；不要勾选不认识的文件。')
 step(d,3,'点击“删除”','确认前再次核对文件名。删除压缩包不会自动删除已经发布的网站。')
 image(d,IMG['files'],'图 2：文件管理页面。删除前必须先确认路径与文件名。')
 d.add_page_break()
 heading(d,'C. 关机与退还/销毁')
 step(d,1,'暂时不用：点“关机”','回到“概要”，点右上角“关机”并确认。网站停止，硬盘数据保留。')
 step(d,2,'永久不用：点“退还/销毁”','在“概要”页计费栏，或右上角“更多操作”中找到“退还/销毁”。')
 step(d,3,'先备份，后确认','下载需要保留的文件；阅读弹窗后再点“提交退还订单”。')
 box(d,'绝对不要混淆：','关机 = 暂停服务并保留数据；退还/销毁 = 不再使用实例，最终会清除数据。','FFF3E8')
 heading(d,'命令失败时')
 bullets(d,['不要连续重复点击“执行”。','在“执行命令”列表中点失败记录右侧“查看执行详情”。','截图黑色“执行结果”区域，发给 Codex。'])
 d.save(OUT/'腾讯云轻量服务器_日常管理和清理图文手册.docx')

release();daily();print('created')
