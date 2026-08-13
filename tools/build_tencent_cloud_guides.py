from pathlib import Path
from PIL import Image
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'deliverables'; OUT.mkdir(exist_ok=True)
AS=OUT/'_guide_assets'; AS.mkdir(exist_ok=True)
TMP=Path(r'C:\Users\HONOR\AppData\Local\Temp')
RAW={
 'instances':TMP/'codex-clipboard-9c104840-e9e3-4e7f-8bec-2f3d08105ab3.png',
 'overview':TMP/'codex-clipboard-2141b5dd-81ac-4736-953e-52d84153029d.png',
 'firewall':TMP/'codex-clipboard-96a1bcb8-d53e-42b7-b671-aa9af64475da.png',
 'files':TMP/'codex-clipboard-07c78bf0-1178-4c4b-82d1-011a7b601c04.png',
 'uploaded':TMP/'codex-clipboard-f9a36047-812c-49a8-bf03-1fcfb483632d.png',
 'commands':TMP/'codex-clipboard-6daa523a-2022-4a94-9478-356217f3ffe8.png'}
BOX={'instances':(250,300,1920,1030),'overview':(270,250,1980,1075),'firewall':(270,350,1980,1010),'files':(270,260,1980,980),'uploaded':(270,250,1980,990),'commands':(0,300,1750,1050)}
for k,p in RAW.items():
 im=Image.open(p).convert('RGB').crop(BOX[k]); im.save(AS/(k+'.png'))
IMG={k:AS/(k+'.png') for k in RAW}
NAVY=RGBColor(11,37,69); BLUE=RGBColor(46,116,181); MUTED=RGBColor(92,107,125); ORANGE=RGBColor(203,111,50)

def font(r,size=11,bold=False,color=NAVY,name='Microsoft YaHei'):
 r.font.name=name; r._element.rPr.rFonts.set(qn('w:eastAsia'),name); r._element.rPr.rFonts.set(qn('w:ascii'),name); r.font.size=Pt(size); r.bold=bold; r.font.color.rgb=color

def para(doc,text='',size=11,bold=False,color=NAVY,before=0,after=6,align=None):
 p=doc.add_paragraph(); p.paragraph_format.space_before=Pt(before); p.paragraph_format.space_after=Pt(after); p.paragraph_format.line_spacing=1.2
 if align is not None:p.alignment=align
 font(p.add_run(text),size,bold,color); return p

def shade(cell,fill):
 e=OxmlElement('w:shd');e.set(qn('w:fill'),fill);cell._tc.get_or_add_tcPr().append(e)

def box(doc,title,text,fill='FFF3E8'):
 t=doc.add_table(rows=1,cols=1); c=t.cell(0,0);shade(c,fill)
 p=c.paragraphs[0];p.paragraph_format.space_after=Pt(0)
 font(p.add_run(title+'  '),10.5,True,ORANGE);font(p.add_run(text),10.5,False,NAVY)
 para(doc,'',after=1)

def heading(doc,text,level=1):
 p=doc.add_paragraph();p.paragraph_format.space_before=Pt(16 if level==1 else 10);p.paragraph_format.space_after=Pt(6)
 font(p.add_run(text),16 if level==1 else 13,True,BLUE if level==1 else NAVY);return p

def image(doc,path,cap):
 p=doc.add_paragraph();p.alignment=WD_ALIGN_PARAGRAPH.CENTER;p.add_run().add_picture(str(path),width=Inches(6.1))
 para(doc,cap,9,False,MUTED,after=8,align=WD_ALIGN_PARAGRAPH.CENTER)

def code(doc,text):
 t=doc.add_table(rows=1,cols=1);c=t.cell(0,0);shade(c,'182437');p=c.paragraphs[0];p.paragraph_format.space_after=Pt(0)
 font(p.add_run(text),8,False,RGBColor(235,242,250),'Consolas');para(doc,'',after=1)

def bullets(doc,items):
 for x in items:
  p=doc.add_paragraph(style='List Bullet');p.paragraph_format.space_after=Pt(3);font(p.add_run(x),10.5,False,NAVY)

def step(doc,n,title,detail):
 p=doc.add_paragraph();p.paragraph_format.space_before=Pt(4);p.paragraph_format.space_after=Pt(3)
 font(p.add_run(f'{n}. '),12,True,BLUE);font(p.add_run(title+'：'),11,True,NAVY);font(p.add_run(detail),11,False,NAVY)

def setup(doc,label):
 s=doc.sections[0]
 for a in ('top_margin','bottom_margin','left_margin','right_margin'):setattr(s,a,Inches(.8 if a in ('top_margin','bottom_margin') else .9))
 st=doc.styles['Normal'];st.font.name='Microsoft YaHei';st._element.rPr.rFonts.set(qn('w:eastAsia'),'Microsoft YaHei');st.font.size=Pt(11)
 hp=s.header.paragraphs[0];font(hp.add_run(label),8.5,True,MUTED)
 fp=s.footer.paragraphs[0];fp.alignment=WD_ALIGN_PARAGRAPH.RIGHT;font(fp.add_run('腾讯云轻量应用服务器操作手册 | 2026-07-31'),8,False,MUTED)

def title(doc,a,b):
 para(doc,a,27,True,NAVY,after=3);para(doc,b,12,False,MUTED,after=16)

def deploy_doc():
 d=Document();setup(d,'发布指南 | 静态网站发布到腾讯云')
 title(d,'把一个网站发布到腾讯云','给第一次操作服务器的人：页面上的每一个按钮都按控制台实际名称写出')
 box(d,'本指南适用：','腾讯云轻量应用服务器；示例实例为“我的网站服务器”，访问网址为 http://82.156.227.3:8080/aladdin/。','E8EEF5')
 heading(d,'先看全流程')
 bullets(d,['打开“服务器”，点击自己的实例卡片。','在“防火墙”确认 TCP 端口 8080 是“允许”。','在“文件管理”上传网站包到 /root。','在“执行命令”后台发布，不再使用容易断线的 OrcaTerm。','看到绿色“命令成功”后，打开公网网址。'])
 image(d,IMG['instances'],'图 1：在“服务器”页面找到实例卡片；点击“我的网站服务器”。')
 d.add_page_break()
 heading(d,'第一步：进入实例，并检查端口')
 step(d,1,'打开详情页','点击实例卡片“我的网站服务器”。')
 step(d,2,'点击“防火墙”','这是详情页上方的标签。')
 step(d,3,'看 8080 这一行','必须看到：协议 TCP、端口 8080、策略 允许。')
 image(d,IMG['overview'],'图 2：详情页上方有“防火墙”“文件管理”“执行命令”等入口。')
 image(d,IMG['firewall'],'图 3：正确示例：TCP / 8080 / 允许。')
 box(d,'没有 8080 时：','点“添加规则”→ 应用类型“自定义”→ 来源“全部 IPv4 地址”→ 协议 TCP → 端口 8080 → 策略“允许”→ 确定。')
 d.add_page_break()
 heading(d,'第二步：上传网站包')
 step(d,1,'点击“文件管理”','确认路径栏显示 /root。')
 step(d,2,'点击“上传”','在下拉菜单中点“上传文件”。')
 step(d,3,'选择部署包','当前阿拉丁项目上传 aladdin-static-deploy.tar.gz；不要上传旧的 .zip。')
 step(d,4,'等待文件出现','列表出现文件名和大小后，才算上传完成。')
 image(d,IMG['files'],'图 4：文件管理页面；上方按钮为“上传”，当前目录为 /root。')
 image(d,IMG['uploaded'],'图 5：上传成功后，部署包会显示在文件列表中。')
 box(d,'为什么是 .tar.gz：','Windows 制作的旧 ZIP 使用反斜杠路径，Linux 解压后可能找不到 index.html；.tar.gz 可直接正常发布。')
 d.add_page_break()
 heading(d,'第三步：使用“执行命令”发布')
 para(d,'不要使用 OrcaTerm 粘贴大段命令。请在详情页点击“执行命令”标签。它在服务器后台运行，即使浏览器断开也能继续。')
 step(d,1,'点左侧蓝色“执行命令”','进入执行记录页。')
 step(d,2,'点“新建命令”','命令名称：部署阿拉丁网站-修复版；命令类型：SHELL。')
 step(d,3,'粘贴下一页的命令','粘贴在“命令内容”输入框。')
 step(d,4,'点“保存并执行”或“执行命令”','出现实例选择时，勾选“我的网站服务器”，再点“执行”。')
 image(d,IMG['commands'],'图 6：“执行命令”入口和执行记录。绿色“命令成功”才表示发布完成。')
 d.add_page_break()
 heading(d,'本项目的发布命令')
 cmd='''set -e
rm -rf /var/www/aladdin-agent
mkdir -p /var/www/aladdin-agent
tar -xzf /root/aladdin-static-deploy.tar.gz -C /var/www/aladdin-agent
test -f /var/www/aladdin-agent/index.html
cat > /etc/nginx/sites-available/aladdin-agent-8080 <<'EOF'
server {
    listen 8080;
    listen [::]:8080;
    server_name _;
    location = /aladdin { return 301 /aladdin/; }
    location /aladdin/ {
        alias /var/www/aladdin-agent/;
        index index.html;
        try_files $uri $uri/ /aladdin/index.html;
    }
}
EOF
ln -sfn /etc/nginx/sites-available/aladdin-agent-8080 /etc/nginx/sites-enabled/aladdin-agent-8080
nginx -t
systemctl enable --now nginx
systemctl restart nginx
curl -I http://127.0.0.1:8080/aladdin/'''
 code(d,cmd)
 box(d,'这段命令的范围：','只会清理并重建 /var/www/aladdin-agent 这个阿拉丁网站目录，不会删除服务器里的其它项目。','E8EEF5')
 heading(d,'最后验证')
 bullets(d,['在执行记录中看到绿色“命令成功”。','点击该记录右侧“查看执行详情”，最后应有 HTTP/1.1 200 OK 或 301。','在浏览器打开 http://82.156.227.3:8080/aladdin/。'])
 box(d,'如果失败：','不要重复执行。先点失败记录右侧“查看执行详情”，截取黑色“执行结果”区域；那里才有准确原因。')
 d.save(OUT/'腾讯云静态网站发布流程_阿拉丁官网.docx')

def daily_doc():
 d=Document();setup(d,'日常管理 | 腾讯云轻量应用服务器')
 title(d,'腾讯云服务器日常操作','更新、删除、关机、退还：先分清“删网站”和“删服务器”')
 box(d,'先记住：','删网站文件 ≠ 销毁服务器。删网站只让网址下线；退还/销毁会最终清除整台服务器的数据。')
 heading(d,'你想做什么，就选哪一种')
 bullets(d,['更新网站：上传新包，再执行发布命令。','暂时停止网站：点“关机”，数据仍保留。','删除阿拉丁网站：执行删除网站命令，只影响 /var/www/aladdin-agent。','删除上传的压缩包：在“文件管理”里删除 ZIP 或 TAR.GZ。','永久不要服务器：在“概要”页选择“退还/销毁”。'])
 image(d,IMG['overview'],'图 1：详情页顶部入口；右上角有“关机”“重启”，上方标签有“文件管理”“执行命令”。')
 d.add_page_break()
 heading(d,'A. 更新网站版本')
 step(d,1,'点“文件管理”','在 /root 上传新的 .tar.gz 部署包。')
 step(d,2,'点“执行命令”','点“新建命令”，复制发布流程文档中的发布命令。')
 step(d,3,'只改压缩包文件名','把 /root/aladdin-static-deploy.tar.gz 改成你新上传的文件名；/var/www/aladdin-agent 和 /aladdin/ 保持不变。')
 box(d,'不需要做的事：','更新静态网站不需要新建服务器、不需要重新放行端口、不需要更换公网 IP。','E8EEF5')
 heading(d,'B. 只删除阿拉丁网站，不删除服务器')
 para(d,'进入详情页 → “执行命令” → 左侧“执行命令” → “新建命令” → SHELL → 粘贴下面命令 → “保存并执行”。')
 code(d,'''set -e
rm -rf /var/www/aladdin-agent
rm -f /etc/nginx/sites-enabled/aladdin-agent-8080
rm -f /etc/nginx/sites-available/aladdin-agent-8080
nginx -t
systemctl reload nginx''')
 box(d,'删除后的效果：','/aladdin/ 网站会下线；服务器、其它网站、其它目录和公网 IP 都保留。')
 d.add_page_break()
 heading(d,'C. 删除上传到 /root 的部署包')
 step(d,1,'点击“文件管理”','确认顶部路径栏显示 /root。')
 step(d,2,'勾选要删的包','例如 aladdin-static-deploy.zip 或 aladdin-static-deploy.tar.gz。不要勾选不认识的文件。')
 step(d,3,'点击“删除”并确认','这只删除压缩包，不会自动删除已经发布的网站。')
 image(d,IMG['files'],'图 2：文件管理里能看到路径栏、文件列表与“上传”按钮。删除前先核对文件名。')
 box(d,'安全原则：','想节约磁盘空间，只删除旧压缩包；不要删除 /var、/etc、/root 下不认识的目录。')
 d.add_page_break()
 heading(d,'D. 暂时停止服务器：关机')
 step(d,1,'点“概要”','详情页顶部最左侧标签。')
 step(d,2,'点右上角“关机”','它在“登录”的右边。')
 step(d,3,'确认“确定”','状态会从“运行中”变为“关机中”，最后变为“已关机”。')
 box(d,'关机意味着：','网站不能访问，但硬盘文件和公网 IP 会保留。关机不是退还，也不等于不再计费。')
 heading(d,'E. 永久不需要服务器：退还/销毁')
 para(d,'这是不可逆风险最高的操作。先下载保留文件，再进入“概要”。',11,True,RGBColor(155,28,28))
 bullets(d,['在“概要”页的计费栏中找“退还/销毁”，或点击右上角“更多操作”→“退还/销毁”。','阅读弹窗内容，勾选“已阅读并同意”，点击“提交退还订单”。','实例会先变为“待回收”；继续“销毁资源”后，数据不可恢复。'])
 box(d,'不要混淆：','关机 = 暂停服务并保留数据；退还/销毁 = 不再使用实例，最终会清除数据。')
 heading(d,'命令失败时怎么办')
 bullets(d,['不要连续重复点击“执行”。','在“执行命令”列表中，点击红色失败记录右侧“查看执行详情”。','截图黑色“执行结果”区域；那一段才是正确的报错信息。'])
 d.save(OUT/'腾讯云轻量服务器日常管理与删除指南.docx')

deploy_doc();daily_doc()
print('created')

