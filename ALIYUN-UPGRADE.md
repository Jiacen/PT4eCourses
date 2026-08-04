# 阿里云线上升级：课程库管理

本次升级只新增课程目录表和后台功能，不迁移、不删除现有教材、课程事件或 PDF。

## 1. 备份线上业务数据

- 在 Supabase Dashboard 确认项目可用；重要数据可先导出。
- 在阿里云服务器备份项目中的 `.env.local` 和 `private_uploads/`。
- 不要删除或覆盖 `private_uploads/`。

## 2. 先升级 Supabase

进入 Supabase Dashboard → SQL Editor，新建查询，完整执行项目文件：

```text
supabase-course-catalog-upgrade.sql
```

最后一条查询应返回：

```text
table_name = course_catalog
override_count = 0
```

`0` 是正常的：现有 103 门内置课程仍由代码提供；以后手工新增、修改或 Excel 导入的数据才写入新表。

## 3. 更新阿里云项目代码

进入服务器上的项目目录，按当前实际发布方式上传或拉取新代码。更新时必须保留：

```text
.env.local
private_uploads/
```

如果线上是 Git 部署，可在项目目录执行：

```bash
git pull
npm ci
npm run build
```

## 4. 重启 Next.js

按线上已有的进程管理方式选择一条，不要同时执行：

```bash
pm2 restart <现有应用名称>
```

或：

```bash
sudo systemctl restart <现有服务名称>
```

Nginx 配置无需因本功能修改，仍然代理到 Next.js 内部端口（通常是 3000）。

## 5. 验收

1. 打开公网 `/admin` 并登录。
2. 进入“课程库管理”，应能看到原有内置课程。
3. 手工创建一门测试课程，确认能在教材管理中通过课程代号查到。
4. 下载 Excel 模板，删除示例行后填写课程并导入。
5. 确认原有教材、课程事件和 PDF 阅读均正常。

如果新页面提示 `permission denied for table course_catalog`，说明 SQL 中的 `grant ... to service_role` 没有成功执行；回到 Supabase SQL Editor 重新执行升级脚本。
