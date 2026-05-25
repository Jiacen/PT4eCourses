# 电子教材系统

这是一个前后台合并的 Next.js 单体项目。

- 学员端：首页 `http://localhost:3000/`
- 管理后台：`http://localhost:3000/admin`
- 后台默认密码：`admin123`

## 本地试用

```powershell
npm.cmd install --cache .\.npm-cache
npm.cmd run dev
```

如果企业网络只允许 80/443 端口，本地测试可先停用 IIS，然后运行：

```powershell
.\start-dev-80.cmd
```

此时访问：

- 学员端：`http://localhost`
- 管理后台：`http://localhost/admin`

正式云端部署仍建议让 Next.js 应用运行在内部大端口，例如 `3000` 或 `3001`，再由 Nginx、IIS 或云负载均衡代理到公网 `80/443`。

首次进入 `/admin` 后：

1. 输入课程代号新建课程，系统会根据内置 2026 课程表自动带出课程名称、天数、价格。
2. 给课程上传一个或多个 PDF 教材章节。
3. 创建 Event，设置开始时间、结束时间和固定密码。
4. 在 Event 下导入学员 Excel。
5. 学员用报名手机号和固定密码在首页登录。

Excel 请使用 `.xlsx` 格式，支持列名：

- `手机号`
- `姓名`
- `备注`

导入学员时会替换当前 Event 下的学员名单，不影响其他 Event。

## 数据库

默认未配置 Supabase 时，系统使用项目内 `data/store.json` 作为本地试用数据。

如需切换到 Supabase：

1. 复制 `.env.example` 为 `.env.local`。
2. 填写 `NEXT_PUBLIC_SUPABASE_URL` 和 `SUPABASE_SERVICE_ROLE_KEY`。
3. 在 Supabase SQL Editor 中执行 `supabase-schema.sql`。
4. 重启开发服务。

PDF 文件仍保存在服务器私有目录 `private_uploads/`，不会放在公开静态目录。

## 教材保护

- PDF 读取必须经过后端权限接口。
- 学员只能访问当前有效 Event 且已绑定手机号的教材。
- Event 未开始、已结束或手动暂停时，教材接口会拒绝访问。
- 前端 PDF 查看器不提供下载按钮，并叠加手机号和场次水印。
- 截图、拍照、录屏无法从技术上完全禁止，水印用于追踪泄露来源。
