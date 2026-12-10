# 依赖安全升级验收（2026-12-10）

本轮分支：`codex/security-dependency-upgrades`，基于迁移提交 `1300fc0`。

## 范围

仅升级 D 盘本地项目及阿里云测试应用 `materials-test`。正式应用 `materials-prod`、正式数据库、原应用和 SiCert 保持原状。正式应用继续使用原迁移版本 Next.js 16.2.6；本轮测试通过不代表正式版本已获得这些修复。

## 版本与修复

| 组件 | 升级前 | 升级后 |
|---|---|---|
| Next.js / eslint-config-next | 16.2.6 | 16.5.1 |
| PDF.js（pdfjs-dist） | 5.7.284 | 6.5.438 |
| Zod | 4.4.3 | 4.6.7 |
| ExcelJS | 4.4.0 | 4.4.0（锁定版本） |
| ExcelJS → unzipper | 0.10.14 | 0.12.5 |
| ExcelJS → uuid | 8.3.2 | 11.1.1 |
| archiver-utils → glob | 7.2.3 | 14.0.6 |

其余兼容范围内的受影响间接依赖通过 `npm audit fix` 更新，完整解析结果固定在 `package-lock.json`。未使用 `--force`，未把 ExcelJS 降到旧版。定向 overrides 限定在对应父包中，不能在日后升级时未经核对就移除。

PDF 阅读器按 PDF.js 6 类型使用 Canvas 渲染；章节切换时取消旧任务、释放 Worker，并对异步加载和绘制进行取消检查。保持现有章节、缩放和水印界面，未引入可执行 PDF 脚本的完整查看器。

ExcelJS 在服务端通过 `serverExternalPackages` 使用 Node 原生加载，避免将未使用的可选 S3 适配器打包为必需模块。保留既有 Excel 模板命名空间兼容处理。

## 安全审计结果

| 检查 | 严重 | 高危 | 中危 | 低危 | 总计 |
|---|---:|---:|---:|---:|---:|
| 升级前完整依赖 | 2 | 12 | 14 | 1 | 29 |
| 升级后 Windows 完整依赖 | 0 | 0 | 0 | 0 | 0 |
| 升级后 Windows 运行时依赖 | 0 | 0 | 0 | 0 | 0 |
| 升级后 Ubuntu 完整依赖 | 0 | 0 | 0 | 0 | 0 |

这是本次已知依赖漏洞库的检查结果，不能替代完整应用安全评估。原始审计 JSON 保存在本机忽略目录 `.codex-temp/security-audit-*.json`；Ubuntu 报告在 VPS 私有目录 `/root/.materials-migration/security-linux-audit.json`。

## 功能验证

- Windows：lint、TypeScript、生产构建通过；10 项数据库、15 项业务 HTTP、2 项 PDF 实际渲染、2 项维护保护测试通过。
- Ubuntu：按同一锁文件全新 `npm ci`、生产构建通过；10 项数据库、15 项业务 HTTP、2 项 PDF 渲染测试通过。
- 接口覆盖课程及版本、PDF 上传/同名覆盖/文件夹批量、学员 Excel 导入、重复登录会话失效、PDF 鉴权、暂停/归档、访问日志、课程目录模板下载及预览/提交、重复行拒绝、归档 Excel 导出和无效文件拒绝。
- 浏览器覆盖本地与 Ubuntu 的学员登录、PDF 画布、水印、缩放、章节切换及退出；验收浏览器未记录错误。
- Ubuntu 内部读取并核对 19 份真实教材哈希，解析共 619 页，渲染首尾共 37 页。文件与渲染图像没有导出到本机。
- 所有写入测试使用 QA 前缀合成记录，完成后清理自身数据库记录。原有 7 张测试业务表的数量和内容摘要与升级前完全一致。
- 构建追踪不包含私有 PDF、数据或环境文件；本地与 Ubuntu 依赖锁文件 SHA-256 一致。

## 测试部署与恢复

- 当前测试进程：`materials-test`，仅监听 `127.0.0.1:3002`，数据库 `db_materials_test`。
- 当前测试代码：`/opt/materials-staging/releases/20261210-security-v2`。
- 本机 SSH 测试入口：`http://127.0.0.1:13102`。数据库隧道：本机 15432 → VPS 回环 5432。
- 测试库升级前备份已恢复验证：`/var/backups/materials/test/20261210T070025Z-009a6af9`。
- 原测试代码 `/opt/materials-staging/releases/20261210-postgres-v2` 和本次中间测试构建均保留。
- 更换 PM2 测试版本目录时，只操作 `materials-test`，核对实际工作目录与环境接口；PM2 重启可能保留旧目录。禁止 `restart all` 或套用正式切换脚本。

正式与 SiCert 的 PID、重启次数、工作目录及正式构建/锁文件指纹均须与本轮开始时一致。最终证据见忽略目录的 `security-final-verification.json`，服务端测试部署说明保存在 `/root/.materials-migration/`。

## 复验命令

```powershell
npm.cmd run lint
npm.cmd run build
npm.cmd audit
node --test tests/pdf-render.test.mjs
node scripts/run-with-env.mjs --env .codex-temp/postgres-test.app.env -- node_modules/tsx/dist/cli.mjs --test tests/postgres.test.ts
```

HTTP 测试启动前必须通过测试环境健康接口核对 `APP_ENV=test` 和 `db_materials_test`。已有真实数据的测试库不运行要求空库的合成迁移测试；本轮没有修改数据库结构或迁移逻辑。

## 参考

- [Next.js 16 升级说明](https://nextjs.org/docs/app/guides/upgrading/version-16)
- [Next 服务端外部包配置](https://nextjs.org/docs/app/api-reference/config/next-config-js/serverExternalPackages)
- [PDF.js 安全通报](https://github.com/advisories/GHSA-hq66-cqwq-w95j)
- [unzipper 安全通报](https://github.com/advisories/GHSA-2756-j7rr-9464)
