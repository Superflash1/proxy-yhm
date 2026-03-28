# 使用说明（服务器 Docker 部署 + Windows 客户端 EXE）

## 1. 项目结构（关键目录）

- `server/src`：服务器代理网关代码
- `server/docker`：服务器 Docker 相关文件
  - `Dockerfile`
  - `.dockerignore`
  - `docker-compose.yml`
- `client`：Windows 客户端（Electron）
- `doc`：文档目录

---

## 2. 服务器部署（Linux + Docker）

### 2.1 前置要求
- 已安装 Docker 与 Docker Compose
- 服务器开放端口（默认 `8080`）

### 2.2 配置 Token
编辑文件：`server/docker/docker-compose.yml`

将：
- `AUTH_TOKEN: "change-me"`
改为你自己的安全 Token。

### 2.3 启动服务
在服务器执行：

```bash
cd /你的项目路径/server/docker
docker compose up -d --build
```

### 2.4 查看运行状态

```bash
docker compose ps
docker compose logs -f
```

### 2.5 健康检查

```bash
curl http://127.0.0.1:8080/health
```

返回 `{"ok":true,...}` 说明服务正常。

### 2.6 端口说明（容器内端口 vs 服务器端口）

项目里会看到多个和端口有关的位置，含义如下：

1. `server/src/index.js` 中：
   - `PORT = process.env.PORT || 8080`
   - 含义：**应用进程在容器内监听的端口**（容器内端口）

2. `server/docker/Dockerfile` 中：
   - `EXPOSE 8080`
   - 含义：声明容器应用使用的端口（文档性质），对应**容器内端口**

3. `server/docker/docker-compose.yml` 中：
   - `environment: PORT: 8080`
   - 含义：传给 Node 程序的监听端口，还是**容器内端口**

4. `server/docker/docker-compose.yml` 中：
   - `ports: "8080:8080"`
   - 格式是：`服务器端口:容器内端口`
   - 左边第一个 `8080`：**服务器（宿主机）对外端口**
   - 右边第二个 `8080`：**容器内端口**

所以当前配置 `8080:8080` 的意思是：
- 容器内程序监听 8080
- 服务器也对外暴露 8080

如果你改成 `18080:8080`，则表示：
- 容器内还是 8080
- 服务器对外端口变成 18080
- 客户端就要连 `serverPort: 18080`

---

## 3. 客户端生成 EXE（Windows）

### 3.1 客户端连接配置
编辑文件：`client/app.config.json`

示例：

```json
{
  "serverHost": "你的服务器IP",
  "serverPort": 8080,
  "authToken": "与服务端一致的Token"
}
```

说明：`serverPort` 填的是**服务器对外端口**（也就是 compose `ports` 左边那个端口）。

### 3.2 安装依赖
在项目根目录执行：

```bash
npm install
```

### 3.3 打包 EXE
在项目根目录执行：

```bash
npm run build:client:win
```

### 3.4 产物位置
打包完成后，在：
- `client/dist/` 下找到安装包（`.exe`）

把该 `.exe` 发给用户安装即可，用户打开就能直接使用。

---

## 4. 用户数据与书签规则

- 书签：应用内共享
- 用户网站登录态：本地保存、按 `--profile=xxx` 隔离

如需不同用户互不干扰，可创建不同启动参数的快捷方式：

```bash
服务器网络浏览器.exe --profile=userA
服务器网络浏览器.exe --profile=userB
```

---

## 5. 常见问题

### 5.1 客户端显示“服务器未连接”
- 检查 `client/app.config.json` 的 `serverHost/serverPort/authToken`
- 检查服务器容器是否正常运行
- 检查服务器防火墙是否放行服务器对外端口（如 8080 或 18080）

### 5.2 页面打不开
- 先访问 `https://ipinfo.io/ip`，确认能返回服务器出口 IP
- 检查服务器公网网络是否可访问目标网站

### 5.3 登录态串号
- 确认是否用了相同 profile
- 需要隔离时用不同 `--profile=` 启动参数
