# AGENTS.md

本项目是培训电子教材系统，前后台合并在一个 Next.js 单体项目中。

## 项目入口

- 学员端：首页 `/`
- 管理后台：`/admin`
- 后端接口：`/api/...`

本地常用启动方式：

```powershell
npm.cmd run dev
```

默认访问：

- 学员端：`http://localhost:3000`
- 管理后台：`http://localhost:3000/admin`

项目内保留 `start-dev-80.cmd`，仅用于本机临时占用 80 端口测试。端口访问异常通常是服务没有常驻运行、80 端口被占用或反向代理未配置好，不应默认判断为企业网络封端口。

正式云端部署时，不要让 Next.js 直接占用公网 80/443。当前确定方案是：Next.js 在 Ubuntu 内部端口运行，例如 `3000`，外层用 Nginx 代理到公网 `80/443`。

## 技术栈

- Next.js App Router
- React
- TypeScript
- 本地试用数据：`data/store.json`
- PDF 私有文件目录：`private_uploads/`
- 正式数据库：Supabase 免费版 Postgres
- Excel 解析：`exceljs`
- PDF 查看：`pdfjs-dist`

未配置 Supabase 环境变量时，系统会自动使用本地 JSON 数据。

当前项目不支持直接配置普通 PostgreSQL `DATABASE_URL`。如果以后要使用自建 PostgreSQL，需要改造 `lib/store.ts` 数据访问层。

Supabase 建表脚本在：

```text
supabase-schema.sql
```

## 最终部署方案

当前初版上线方案已经确定：

- 云服务器使用阿里云 Ubuntu，无图形界面不影响后台上传 PDF。
- Next.js 应用在服务器内部端口常驻运行，例如 `3000`。
- 公网 `80/443` 由 Nginx 反向代理到 Next.js。
- 数据库使用 Supabase 免费版 Postgres。
- PDF 文件保存在服务器本地 `private_uploads/`，绝不放入数据库。
- 当前代码不使用 Supabase Storage。
- 未配置 Supabase 时，仅用于本地试用的 `data/store.json` 会自动接管数据读写。

生产环境 `.env.local` 至少需要：

```text
ADMIN_PASSWORD=生产后台密码
SESSION_SECRET=一串足够长的随机字符串
NEXT_PUBLIC_SUPABASE_URL=Supabase Project URL
SUPABASE_SERVICE_ROLE_KEY=Supabase service role key
```

`SUPABASE_SERVICE_ROLE_KEY` 只能保存在服务器环境变量中，不要写入公开文档、前端代码或客户端。

Nginx 需要允许 PDF 上传体积，例如：

```nginx
client_max_body_size 200m;
```

`private_uploads/` 是业务数据目录，不是构建产物。部署、迁移或清理时不要删除该目录。

## 重要业务规则

### 教材管理

- 后台只输入 `课程代号`，课程名称、天数、价格来自内置课程表 `lib/course-catalog.json`。
- 内置课程表只保留教室课程；课程代号以 `CP` 结尾的认证考试不纳入教材课程库。
- 课程目录批量维护必须使用后台提供的标准 Excel 模板，固定列为：课程代号、课程名称、课程天数、课程价格、启用状态、备注。
- 课程教材按 `课程代号 + 版本` 管理。
- `版本` 必填，因为同一课程代号可能存在多个教材版本。
- 上传课件时选择单个或多个 PDF。
- PDF 文件名会作为章节标题。
- 同名 PDF 章节会提示是否覆盖。
- 后台课程列表显示：课程、版本、天数、价格、课件数量、章节标题。
- 删除课程版本时只删除系统记录，不批量删除实际 PDF 文件，避免误删。

### 课程事件

- 课程事件名称使用类似 `A7811260715BJ` 的格式。
- 根据课程事件名称前缀自动过滤对应课程教材版本。
- 城市为下拉选择：北京、上海、沈阳、成都、武汉、广州。
- 开始日期默认当天，可修改。
- 结束日期按 `开始日期 + 课程天数 + 7 天` 自动带出，可修改。
- 保存时结束时间自动设为所选结束日期当天 `23:59:59`。
- 固定密码为 8 位大小写字母和数字，可点击按钮生成。
- 课程事件列表要显示教材版本和固定密码。
- 操作只保留：
  - `查看/修改`：回填到上方表单，修改保存前需要确认。
  - `归档`：确认后归档，归档后不出现在当前后台列表，但保留在数据库。

### 学员导入

- 学员导入以课程事件为单位。
- 上传的是标准课程信息表。
- 系统只读取：
  - E 列：`学员姓名`
  - G 列：`参培人员手机`
- 其他列不导入。
- 导入会替换当前课程事件下的学员名单。
- 学员列表与访问记录合并展示：姓名、手机号、最近访问时间、最近动作、IP。

### 学员端

- 学员用 `报名手机号 + 课程事件固定密码` 登录。
- 只能访问手机号绑定的有效课程事件。
- 未开始、已结束、手动暂停或已归档的课程事件不能访问。
- 同一个手机号在同一个课程事件下只能同时保留一个有效登录。
- 同手机号再次登录会挤掉旧登录；旧页面继续访问教材时需要重新登录。
- PDF 不放公开目录，必须通过鉴权接口读取。
- 学员端允许截图，但页面有动态水印。
- 不提供 PDF 下载按钮。

### 访问日志

- `access_logs` 只需要保留最近 90 天。
- 后续新增维护脚本或定时任务时，只能清理 90 天以前的访问日志。
- 日志清理只针对数据库记录，不得删除 PDF 文件。

## 关键文件

- `app/page.tsx`：学员端首页和 PDF 查看入口
- `app/admin/page.tsx`：管理后台
- `app/api/student/*`：学员登录、身份、教材访问接口
- `app/api/admin/*`：后台课程、课件、课程事件、学员导入接口
- `lib/store.ts`：本地 JSON / Supabase 数据访问抽象
- `lib/session.ts`：登录 session
- `lib/courseCatalog.ts`：课程代号匹配
- `lib/course-catalog.json`：内置 2026 课程表
- `lib/files.ts`：PDF 私有文件保存和读取
- `supabase-schema.sql`：Supabase / Postgres 建表脚本

## 验证命令

改动后至少运行：

```powershell
npm.cmd run lint
npm.cmd run build
```

如果涉及前端体验，启动服务后用浏览器验证：

```powershell
npm.cmd run dev
```

## 开发约束

- 不要把 PDF 放到 `public/` 或任何可直接下载的静态目录。
- 不要把 PDF 放入 Supabase 数据库或其他数据库字段。
- 不要在当前阶段改用 Supabase Storage，除非用户明确要求。
- 不要在当前阶段改成自建 PostgreSQL，除非用户明确要求并接受改造数据访问层。
- 不要绕过后端鉴权接口读取教材。
- 不要把学员端改成 `/student`，学员端就是首页 `/`。
- 不要把后台拆成单独项目，当前阶段前后台合并在同一项目。
- 不要把课程事件显示为英文 `Event`，界面文案统一使用“课程事件”。
- 不要批量删除文件或目录。
- 禁止使用：
  - `del /S`
  - `rd /S`
  - `rmdir /S`
  - `Remove-Item -Recurse`
  - `rm -rf`
- 如确实需要删除文件，只能一次删除一个明确路径的文件，例如：

```powershell
Remove-Item "C:\path\to\file.txt"
```

如确实需要批量删除文件，应停止操作并让用户手动删除。

## 当前默认后台密码

本地默认后台密码：

```text
admin123
```

可通过 `.env.local` 中的 `ADMIN_PASSWORD` 修改。
