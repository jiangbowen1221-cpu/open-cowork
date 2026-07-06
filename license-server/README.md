# 阿拉丁智能系统在线授权后台

这个后台用于你集中管理客户授权，适合“安装包可以发给客户，但必须用你发的授权码激活；客户转发安装包也不能随便使用”的交付方式。

## 已支持能力

- 新建客户，记录联系人和备注。
- 给客户生成在线授权码 `YUMA-ONL-...`。
- 限制授权有效期、允许激活机器数、离线宽限天数、功能模块。
- 查看每个授权码下已激活的机器。
- 停用/启用客户、授权码、单台机器。
- 释放机器席位，方便客户换电脑后重新激活。
- 客户端取消激活时，会尽力通知后台释放机器席位。
- 导出完整 JSON 备份。
- 审计最近事件，方便追踪“谁激活了、谁被停用了、什么时候续期”。
- 给桌面端签发短期离线凭证：客户短时间断网时，在离线宽限期内仍可使用。

## 本地启动

在项目根目录执行：

```powershell
$env:YUMA_LICENSE_ADMIN_TOKEN="请换成一串很长的管理员令牌"
$env:YUMA_LICENSE_PRIVATE_KEY_FILE="release\license-admin-keys-20260629\yuma-license-private-key-DO-NOT-SHARE.pem"
npm run license-server
```

打开：

```text
http://127.0.0.1:8787/admin
```

页面里输入 `YUMA_LICENSE_ADMIN_TOKEN`，点击“保存并刷新”，就能开始管理客户和授权码。

## 给客户发码流程

1. 打开授权后台。
2. 新建客户，填写客户公司名。
3. 在“生成授权码”里选择客户。
4. 填有效天数，例如 `365`。
5. 填允许机器数，例如 `1` 表示只能激活一台电脑。
6. 填离线宽限天数，例如 `7`。
7. 功能模块可填 `desktop`，也可以填 `desktop,knowledge,cad`。
8. 点击“生成授权码”，复制 `YUMA-ONL-...` 发给客户。
9. 客户在软件激活页粘贴授权码即可。

## 客户端连接后台

把 `resources/yuma-license-server.json` 改成公网授权后台地址：

```json
{
  "serverUrl": "https://你的授权域名"
}
```

然后重新打包客户安装包。客户安装后，会访问这个地址完成在线激活和后续校验。

## 推荐线上部署

最小可用部署：

```powershell
$env:YUMA_LICENSE_ADMIN_TOKEN="一串至少32位的随机字符串"
$env:YUMA_LICENSE_PRIVATE_KEY_FILE="C:\secure\yuma-license-private-key-DO-NOT-SHARE.pem"
$env:YUMA_LICENSE_DB="C:\secure\aladdin-license-server.json"
$env:YUMA_LICENSE_HOST="127.0.0.1"
$env:YUMA_LICENSE_PORT="8787"
node license-server\server.js
```

然后用 Nginx、宝塔、1Panel、Windows IIS 反向代理或云服务器网关，把公网 HTTPS 域名转发到 `127.0.0.1:8787`。

不要直接把后台裸跑在公网 HTTP 上。公网场景建议必须使用 HTTPS。

## 数据和密钥

- 私钥文件 `yuma-license-private-key-DO-NOT-SHARE.pem` 只能放在你的授权服务器或你自己的电脑上，不能发给客户。
- 客户端安装包里只放授权后台地址，不放私钥。
- 数据默认保存在 `license-server/data/yuma-license-server.json`。
- 正式部署时建议通过 `YUMA_LICENSE_DB` 指定到安全目录，并定期备份。

## 常用管理动作

- 客户续费：在授权码列表点“续期”，输入增加天数。
- 客户加机器：在授权码列表点“编辑”，增加允许机器数。
- 客户换电脑：在机器列表点“释放席位”，客户再到新电脑激活。
- 客户欠费：停用授权码或停用客户。
- 客户短期断网：设置离线宽限天数，例如 7 天。
- 备份：点“导出备份”，保存 JSON 文件。

## API 摘要

客户端接口：

- `POST /api/license/activate`
- `POST /api/license/check`
- `POST /api/license/deactivate`

管理员接口，需要 `Authorization: Bearer <YUMA_LICENSE_ADMIN_TOKEN>`：

- `GET /api/admin/state`
- `GET /api/admin/export`
- `POST /api/admin/customers`
- `POST /api/admin/customers/update`
- `POST /api/admin/customers/status`
- `POST /api/admin/licenses`
- `POST /api/admin/licenses/update`
- `POST /api/admin/licenses/extend`
- `POST /api/admin/licenses/revoke`
- `POST /api/admin/licenses/enable`
- `POST /api/admin/activations/revoke`
- `POST /api/admin/activations/release`
- `POST /api/admin/activations/enable`

## 重要边界

这个后台能防止普通客户“复制安装包给别人就能用”。但任何纯客户端软件都不能做到百分百防破解。真正可靠的商业控制来自三件事一起配合：

1. 客户端强制激活。
2. 在线后台绑定机器、限制数量、支持停用。
3. 核心服务、更新、模型额度、企业数据连接等价值尽量通过你可控的后台或账号体系提供。
