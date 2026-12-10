# 电子教材系统

前后台合并的 Next.js 项目，用于教材版本、章节、课程事件、学员及 PDF 在线阅读管理。

- 学员端：`/`；管理后台：`/admin`。
- 主工作目录：`D:\_Codex项目\ebook platform`。
- 本轮分支：`codex/book-postgres-migration`。
- 2026-12-10 已将正式 Book 切换到阿里云 PostgreSQL。原 Supabase 和旧应用保留。

## 本地运行

需要 Node.js 24 或更高版本。

```powershell
npm.cmd install --cache .\.npm-cache
npm.cmd run dev
```

默认访问 `http://localhost:3000`。本地试用密码默认 `admin123`，正式应用从私有配置加载原有密码和会话密钥。

连接阿里云测试库时先建立 SSH 隧道，并使用本机忽略目录中的私有配置：

```powershell
npm.cmd run dev:postgres
```

该命令启动 `127.0.0.1:3100`，数据库必须是 `db_materials_test`。本机未镜像全部真实 PDF；完整真实文件验收使用 Ubuntu 测试应用，通过 SSH 隧道访问 `http://127.0.0.1:13102`。

## 当前部署

| 用途 | 数据库 | 应用进程 | 端口 |
|---|---|---|---|
| 正式 | db_materials | materials-prod | 原有 3000 |
| 测试 | db_materials_test | materials-test | 仅回环 3002 |

正式版本位于 `/opt/materials-production/releases/20261210-postgres-v2`。原 `/var/www/onlinecourse_wibesite` 和停止的 `onlinecourse` 进程保留。原公网转发路径、系统 Node 和 SiCert 均未改动。

共享 `library` 保存教材主档、阅读版/印刷版独立版本、文件元数据和修订关联；`ebook` 保存现有平台业务。印刷版不含印刷规格，本轮没有供应商界面。

PDF 实体保存在 `/var/lib/materials/<环境>/private_uploads/{reading,print}`，不进入数据库，不使用 Supabase Storage，也不放入 `public/`。

## 数据源配置

```text
DATA_STORE_MODE=postgres
APP_ENV=production
DATABASE_URL=postgresql://<应用账号>:<密码>@127.0.0.1:5432/db_materials
PRIVATE_UPLOAD_ROOT=/var/lib/materials/production/private_uploads
ADMIN_PASSWORD=<后台密码>
SESSION_SECRET=<会话密钥>
```

正式私有参数存放在 VPS `/root/.materials-migration/production.server.json`，由 PM2 配置加载。示例见 `.env.postgres.example`。密码、数据库 URL 和快照不得提交 Git。

同时保留显式 `local` 与 `supabase` 模式。PostgreSQL 缺少配置、环境标记不符或连接失败时会报错，不会转回 JSON；生产运行禁止隐式使用本地试用数据。

## 安全升级状态

本地与阿里云测试环境已升级依赖，审计结果为 0；正式应用仍保留原迁移版本。版本、测试与部署边界见 [SECURITY-UPGRADE.md](SECURITY-UPGRADE.md)。

## 验证与维护

迁移步骤、测试保护、备份和回退边界见 [POSTGRES-MIGRATION.md](POSTGRES-MIGRATION.md)，本次实际结果见 [MIGRATION-ACCEPTANCE.md](MIGRATION-ACCEPTANCE.md)。

每日北京时间 03:45 备份正式数据库和私有 PDF，周日执行恢复校验。备份成功后只清理 90 天以前的访问日志；PDF 与备份不自动删除。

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
