# Book PostgreSQL 第一轮迁移

本轮在 `codex/book-postgres-migration` 实施。2026-12-10 正式应用已切换到阿里云 PostgreSQL，原应用、Supabase、环境配置和 PDF 保留。既有学员端 `/`、后台 `/admin` 与操作流程保持一致。

## 范围

- 共享教材库 `library`：教材主档、阅读版/印刷版独立版本、版本对应关系、私有文件元数据及文件修订关系。
- 平台业务 `ebook`：课程目录覆盖项、课程版本、章节、课程事件、学员、会话、访问日志。
- 印刷供应商界面后续建设；本轮不含纸张、装订、单双面等印刷规格。
- PDF 实体存私有文件目录；数据库不保存 PDF 二进制，不使用 Supabase Storage。

## 环境与权限

| 环境 | 数据库 | 运行账号 | 私有目录 |
|---|---|---|---|
| 测试 | db_materials_test | ebook_test | /var/lib/materials/test/private_uploads |
| 正式 | db_materials | ebook_prod | /var/lib/materials/production/private_uploads |

每个环境有独立的 owner 账号用于建表/迁移。应用不使用数据库所有者或超级用户。

`ebook_app` 只操作平台业务和阅读版记录；共享库 RLS 和复合外键禁止将印刷文件绑定为学员章节。`materials_print_app` 是 NOLOGIN 权限组，只读已发布印刷版及其当前文件，无权访问学员或日志。实际供应商账号以后按具体平台授权。

新模式必须显式设置 `DATA_STORE_MODE=postgres`、`APP_ENV`、`DATABASE_URL`，数据库名称与库内环境标记必须一致。失败时不会退回 JSON。Supabase 与本地模式通过 `store.legacy.ts` 保留，用于原有环境和切换前回退。

## 文件约定

数据库只保存 `reading/<文件名>` 或 `print/<文件名>`。`PRIVATE_UPLOAD_ROOT` 由环境指定。读取同时核对路径边界、真实路径与用途，阻止目录越界和指向私有目录之外的链接。

文件名使用新生成的唯一标识；章节覆盖保留旧文件和旧版关联。删除课程只删除相关业务记录并归档共享阅读版本，不删除实际 PDF。

## 初始化与数据迁移

1. `scripts/bootstrap-postgres.py --create` 仅允许创建/配置 `db_materials_test`、`db_materials`，并应用 `database/roles.sql`、`database/schema.sql`。密码保存在 VPS `/root/.materials-migration/`，不输出到控制台。
2. 数据优先从源数据库直接导出：在 VPS 私有环境文件中配置 `SOURCE_DATABASE_URL`，运行 `scripts/export-postgres.mjs --output <私有快照文件>`。该导出使用只读一致性快照。
3. 若源 REST 接口可用，可用 `scripts/export-supabase.py --source-env <线上私有 env> ...` 导出。在线 REST 跨表导出只作测试副本；正式导出应暂停全部业务写入。
4. 已有一致性 JSON 快照可通过 `export-supabase.py --input-snapshot <文件> --source-uploads <原 PDF 根目录> --destination-uploads <目标 PDF 根目录> --output <带文件清单的快照>` 生成并校验文件副本。源文件不修改，目标同名不同内容时拒绝覆盖。
5. 用目标 owner 配置运行 `scripts/import-snapshot.mjs --snapshot <快照>`；只向空目标导入。同一快照可重复校验，已有不同业务数据时拒绝覆盖。全部导入与共享库映射在一个事务内完成。
6. `--verify-only` 比对全部原业务字段、ID、关系、PDF 大小及 SHA-256。正式导入还要求 `writes_paused` 快照和 `--confirm-production db_materials`。

完整快照含学员信息、课程密码和日志，只保存在私有目录，不提交 Git、不在聊天或控制台输出记录正文。

## 本地测试

先通过 SSH/MobaXterm 建立 `127.0.0.1:15432 -> VPS 127.0.0.1:5432` 的本地隧道。使用私有测试配置，例如 `.codex-temp/postgres-test.app.env`；测试 owner 配置单独保存在 `.codex-temp/postgres-test.owner.env`。

```powershell
node scripts/run-with-env.mjs --env .codex-temp/postgres-test.app.env -- node_modules/tsx/dist/cli.mjs --test tests/postgres.test.ts
node scripts/run-with-env.mjs --env .codex-temp/postgres-test.app.env -- --test tests/migration.test.mjs
node scripts/run-with-env.mjs --env .codex-temp/postgres-test.app.env -- node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3100
```

迁移测试要求目标为空，并只清理自身的合成数据库记录。真实副本导入以后，不再对该库运行要求空库的迁移测试；业务测试仍使用独立的 QA 前缀记录。

```powershell
$env:TEST_BASE_URL='http://127.0.0.1:3100'
node scripts/run-with-env.mjs --env .codex-temp/postgres-test.app.env -- --test tests/http-postgres.test.mjs
npm.cmd run lint
npm.cmd run build
```

HTTP 测试在任何业务写入前，先用后台鉴权接口 `/api/admin/environment` 确认数据源与目标库，防止误测线上。

## Ubuntu 预发布

- 独立目录：`/opt/materials-staging/releases/20261210-postgres-v2`。
- 独立进程：`materials-test`，仅监听 `127.0.0.1:3002`。
- 使用官方校验过的独立 Node 24 LTS，路径记录在 `/opt/materials-runtime/selected-runtime.json`；系统 Node 与原 Book/SiCert 不变。
- `deploy/staging.config.js` 从 VPS 私有配置加载参数，不包含密码字面量。
- 部署只上传代码、静态资源和模板，排除 PDF、数据、`.env`、Git 元数据和本地测试文件。
- 私有 PDF、数据及配置同样排除在 Next 构建追踪之外。

## 备份、恢复与切换

`scripts/backup-materials.py --environment test --restore-check` 同时生成数据库归档和私有文件归档，在临时隔离库执行真实恢复，并核对记录及被引用文件。临时库只由该次验证创建和移除。备份文件不自动批量删除。

`--prune-old-logs` 只清理指定教材库中 90 天以前的 `ebook.access_logs`，不涉及 PDF。

正式切换步骤：确认测试结果 -> 安排维护窗口并暂停写入 -> 最新源快照及 PDF 校验 -> 初始化正式数据 -> 预热新正式应用 -> 功能验收 -> 开放写入。正式数据从最新源快照生成，测试操作数据不进入正式库。

开放写入前可以退回原应用和 Supabase。开放写入后若需回退，先处理新产生的数据，不能直接切换旧连接地址。

## 本轮验证记录（2026-12-10）

- 数据库集成测试 10 项通过：事务回滚、并发登录、版本/文件历史、阅读与印刷隔离、跨环境权限等。
- HTTP 测试 10 项通过：课程/章节、Excel 导入、选课登录、旧会话失效、PDF 鉴权、暂停和归档等。
- 合成迁移测试 6 项通过：完整回滚、ID/字段保留、幂等、拒绝覆盖、PDF 校验、正式导入保护。
- 维护模式 HTTP 测试 2 项通过，直接业务访问另有独立保护。
- 本地 lint、TypeScript、Windows/Ubuntu 生产构建通过；构建追踪中不包含私有文件。
- 原始依赖基线存在 29 个 npm 审计项，本轮新增依赖没有新增审计包。完整对比保存在忽略目录；这些既有依赖审计项未在本轮升级处理，仍需后续单独评估。

真实源测试导入、Ubuntu HTTP 验收、正式最新快照导入、正式备份恢复以及线上切换均已完成，详见 MIGRATION-ACCEPTANCE.md。

维护脚本 `scripts/cutover-production.py` 的无参数方式只做切换前预检，`--execute` 用于本次一次性空库切换。正式库已有数据后将拒绝再次执行，不用于日常发版。普通 PM2 重启可能保留旧工作目录；更换版本目录时必须核对 `pm_cwd`、实际脚本路径和 `/proc/<pid>/cwd`，不能只看进程在线。

服务 `materials-backup.timer` 每日北京时间 03:45 执行备份；周日额外恢复校验。使用 `scripts/scheduled-backup.py --check` 可只读验证环境；正式激活标记存在且数据库标记匹配后才运行维护。90 天日志清理在备份成功之后执行，不删除 PDF 或备份。

本地并未下载全部真实 PDF。完整真实文件测试通过 SSH 访问 Ubuntu 测试进程；本地开发可用独立合成 PDF 验证上传与阅读。

2026-12-10 后续仅对本地与阿里云测试应用进行依赖安全升级，当前测试目录和测试结果见 SECURITY-UPGRADE.md；正式迁移构建未更新。
