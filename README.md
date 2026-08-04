# 电子教材系统

这是一个前后台合并的 Next.js 单体项目，用于培训课程电子教材管理、课程事件管理、学员名单导入和学员端在线阅读 PDF。

## 项目入口

- 学员端：首页 `/`
- 管理后台：`/admin`
- 后端接口：`/api/...`
- 本地默认地址：`http://localhost:3000`
- 本地默认后台密码：`admin123`

生产环境必须通过 `.env.local` 修改后台密码和 session 密钥。

## 本地运行

```powershell
npm.cmd install --cache .\.npm-cache
npm.cmd run dev
```

访问：

- 学员端：`http://localhost:3000`
- 管理后台：`http://localhost:3000/admin`

项目里保留了 `start-dev-80.cmd`，用于本机临时占用 80 端口测试。但正式部署不建议让 Next.js 直接占用公网 80/443。推荐在 Ubuntu 上让 Next.js 常驻运行在内部端口，例如 `3000`，再由 Nginx 反向代理到公网 `80/443`。

之前端口访问异常的根因不是企业网络封端口，而是服务没有常驻运行或没有正确反代。

## 最终部署方案

当前确定的初版部署方案：

- 云服务器：阿里云 Ubuntu，无图形界面不影响使用。
- Web 服务：Next.js 运行在内部端口，例如 `3000`。
- 公网访问：Nginx 代理到 `80/443`。
- 数据库：Supabase 免费版 Postgres。
- PDF 文件：保存在 Ubuntu 本地私有目录 `private_uploads/`。
- 本地试用数据：未配置 Supabase 时使用 `data/store.json`。

PDF 不进入数据库，也不使用 Supabase Storage。上传 PDF 是浏览器通过后台页面上传到服务器，Ubuntu 是否有图形界面不影响上传。

Nginx 需要允许较大的上传体积，例如：

```nginx
client_max_body_size 200m;
```

## 环境变量

复制 `.env.example` 为 `.env.local`，生产环境至少配置：

```text
ADMIN_PASSWORD=改成生产后台密码
SESSION_SECRET=一串足够长的随机字符串
NEXT_PUBLIC_SUPABASE_URL=你的 Supabase Project URL
SUPABASE_SERVICE_ROLE_KEY=你的 Supabase service role key
```

`SUPABASE_SERVICE_ROLE_KEY` 只能放在服务器环境变量里，不要暴露给前端页面、公开仓库或客户端。

## 数据库

本项目当前支持两种数据模式：

- 本地 JSON：未配置 Supabase 时，使用 `data/store.json`，仅适合本地试用。
- Supabase Postgres：配置 Supabase 环境变量后，正式使用 Supabase 数据库。

当前项目不支持直接配置普通 PostgreSQL `DATABASE_URL`。如果以后要改为自建 PostgreSQL，需要调整 `lib/store.ts` 的数据访问层。

Supabase 初始化步骤：

1. 创建 Supabase 项目。
2. 在 Supabase SQL Editor 执行 `supabase-schema.sql`。
3. 在服务器 `.env.local` 填写 Supabase URL 和 service role key。
4. 重启 Next.js 服务。

Supabase 免费版对当前初版够用，因为数据库只存课程、教材记录、课程事件、学员名单、访问日志和登录会话。PDF 文件存服务器本地磁盘，不占 Supabase 数据库空间。

访问日志 `access_logs` 只需要保留最近 90 天，后续应增加定期清理任务或维护脚本。

## 后台使用流程

1. 进入 `/admin` 登录后台。
2. 在课程管理中输入课程代号，系统根据课程库带出课程名称、天数和价格；课程库只包含教室课程，不包含以 `CP` 结尾的考试项目。
3. 填写教材版本，上传一个或多个 PDF 课件。
4. 创建课程事件，设置课程事件名称、城市、开始日期、结束日期和固定密码。
5. 导入当前课程事件的学员名单。
6. 学员用报名手机号和课程事件固定密码在首页登录。

## 学员导入

学员导入使用标准课程信息表 `.xlsx`，系统只读取：

- E 列：`学员姓名`
- G 列：`参培人员手机`

导入会替换当前课程事件下的学员名单，不影响其他课程事件。

## 教材保护

- PDF 文件保存在 `private_uploads/`，不放入 `public/`。
- PDF 读取必须经过后端鉴权接口。
- 学员只能访问手机号绑定的有效课程事件。
- 未开始、已结束、暂停或归档的课程事件不能访问。
- 同一手机号在同一课程事件下只保留一个有效登录。
- PDF 查看器不提供下载按钮。
- 学员端页面有动态水印；截图、拍照、录屏无法从技术上完全禁止，水印用于追踪泄露来源。
