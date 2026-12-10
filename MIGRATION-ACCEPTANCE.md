# 第一轮迁移验收：2026-12-10

项目：`D:\_Codex项目\ebook platform`；分支：`codex/book-postgres-migration`。

## 已完成

- 从 C 盘迁到 D 盘，保留项目文件和 Git 历史。
- 对照原线上版本实施；24 个既有界面、接口及组件/静态文件内容一致（忽略跨平台换行差异）。新增数据源健康接口和维护保护。
- 阿里云 PostgreSQL 中隔离创建 `db_materials_test`、`db_materials`，与 SiCert 数据库分别授权。
- 建立共享教材主档、阅读/印刷版本、PDF 元数据及修订关系。未加入印刷规格或供应商界面。
- 测试库真实副本、合成隔离回归、正式最新源快照迁移和线上切换全部完成。

## 正式导入结果

| 数据 | 数量 |
|---|---:|
| 课程目录覆盖项 | 1 |
| 教材课程版本 | 4 |
| PDF 章节 / 文件 | 19 / 19 |
| 课程事件 | 5 |
| 学员报名记录 | 79 |
| 访问日志 | 386 |
| 登录会话 | 20 |

以上是切换时点数量，后续正常使用或 90 天日志维护会改变业务数量。旧 ID、原业务字段、关联关系、文件大小与 SHA-256 均已核对。

6 个历史 PDF 引用仍为 Windows 路径，已从本地原件恢复到 VPS 并逐个校验；其余 13 个直接来自原线上私有目录。原目录没有删除或覆盖。

正式快照来自原 Book 停止写入后重新导出的 Supabase 数据，未把测试库数据提升为正式数据。敏感快照仅在 VPS 私有目录；聊天、Git 和本机仓库不包含真实数据快照。

## 验证证据

- 数据库集成 10 项、HTTP 端到端 10 项、合成迁移 6 项、维护 HTTP 2 项通过。
- Windows 与 Ubuntu 生产构建通过，lint/TypeScript 通过。
- 浏览器验证合成学员登录、章节、PDF 渲染与动态水印。
- 测试库和正式库均实际执行 `pg_restore` 到临时隔离库，记录数量与 19 个被引用 PDF 哈希校验通过。
- 正式后台密码与旧会话兼容；切换后健康接口确认 `postgres / production / db_materials`，3000 首页返回 200。
- 正式与测试应用均返回 200；原端口 3000 可用，未改公网转发路径。SiCert PID 443057、重启次数 0，与迁移前相同。

## 运行与恢复

- 正式进程：`materials-prod`，原端口 3000；路径 `/opt/materials-production/releases/20261210-postgres-v2`。
- 测试进程：`materials-test`，仅回环 3002；路径 `/opt/materials-staging/releases/20261210-postgres-v2`。
- 原进程 `onlinecourse` 已停止；原代码 `/var/www/onlinecourse_wibesite`、原 Supabase 与文件保留。
- 正式配置：`/root/.materials-migration/production.server.json`（私有，不提交）。
- 切换记录：`/root/.materials-migration/cutover-20261210T055114Z-01daef58.json`。
- 暂停写入源快照：`/var/backups/materials/baseline/supabase-production-20261210T055114Z-01daef58.json`。
- 正式首份已恢复验证备份：`/var/backups/materials/production/20261210T055124Z-696bb4d3`。
- 新正式库已开放写入，不能直接重启旧应用回退；需先冻结新写入并处理增量数据。

正式库每日北京时间 03:45 备份数据库与私有文件，周日恢复校验；备份成功后按既有规则清理超过 90 天的访问日志。PDF 和备份不自动删除。

## 保留事项

- 印刷版目前是数据库和权限基础，供应商平台尚未建设。
- 既有 npm 审计基线有 29 项（含高危/严重项）；新依赖没有新增受影响包。本轮未做框架或 PDF 库大版本升级，需要另行评估修复。
- 本机未镜像整套真实 PDF；完整文件验收走 Ubuntu 测试应用，SSH 隧道本机入口为 `http://127.0.0.1:13102`。隧道由本机后台 SSH 进程维持，重启电脑后须重新连接。
