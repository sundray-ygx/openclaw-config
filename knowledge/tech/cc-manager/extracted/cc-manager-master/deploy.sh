#!/bin/bash

# CC Manager 部署脚本
# 端口由 config.json 配置，不再硬编码

set -e

APP_NAME="cc_manager"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
LOG_FILE="$SCRIPT_DIR/deploy.log"

# 从 config.json 读取端口
if [ -f "$SCRIPT_DIR/config.json" ]; then
    PORT=$(grep -o '"port"[[:space:]]*:[[:space:]]*[0-9]*' "$SCRIPT_DIR/config.json" | grep -o '[0-9]*' | head -1)
fi
PORT=${PORT:-3344}  # 默认端口

# 解析命令行参数（可覆盖配置文件端口）
while [[ $# -gt 0 ]]; do
    case $1 in
        -p|--port)
            PORT="$2"
            shift 2
            ;;
        -h|--help)
            echo "用法: $0 [选项]"
            echo ""
            echo "选项:"
            echo "  -p, --port <port>   指定端口（默认从 config.json 读取）"
            echo "  -h, --help          显示帮助"
            exit 0
            ;;
        *)
            echo "未知参数: $1"
            exit 1
            ;;
    esac
done

PID_FILE="$SCRIPT_DIR/app_${PORT}.pid"

# 日志函数
log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

# 查找并杀死占用端口的进程
kill_port_process() {
    local port=$1
    log "检查端口 $port ..."

    # Windows Git Bash: 使用 netstat 查找端口占用
    if command -v netstat &> /dev/null; then
        local pid=$(netstat -ano 2>/dev/null | grep ":$port " | grep LISTENING | awk '{print $5}' | head -1)
        if [ -n "$pid" ] && [ "$pid" != "0" ]; then
            log "发现端口 $port 被进程 $pid 占用，正在终止..."
            taskkill //F //PID $pid 2>/dev/null || true
            sleep 1
            log "进程已终止"
        else
            log "端口 $port 未被占用"
        fi
    # Linux/macOS: 使用 lsof
    elif command -v lsof &> /dev/null; then
        local pid=$(lsof -ti:$port 2>/dev/null || true)
        if [ -n "$pid" ]; then
            log "发现端口 $port 被进程 $pid 占用，正在终止..."
            kill -9 $pid 2>/dev/null || true
            sleep 1
            log "进程已终止"
        else
            log "端口 $port 未被占用"
        fi
    else
        log "警告: 无法检查端口占用，尝试直接启动"
    fi

    # 清理可能残留的 PID 文件
    if [ -f "$PID_FILE" ]; then
        rm -f "$PID_FILE"
    fi
}

# 1. 安装依赖
log "=== 步骤 1: 安装依赖 ==="
cd "$SCRIPT_DIR"
if [ -f "package.json" ]; then
    log "正在安装 npm 依赖..."
    npm install --production 2>&1 | tee -a "$LOG_FILE"
    log "依赖安装完成"
fi

# 2. 检查并杀死端口占用进程
log "=== 步骤 2: 检查端口 $PORT ==="
kill_port_process $PORT

# 3. 启动服务
log "=== 步骤 3: 启动服务 ==="

log "端口: $PORT (from config.json)"

# 启动服务
nohup node server.js >> "$LOG_FILE" 2>&1 &

# 等待启动（服务需要恢复会话，增加等待时间）
sleep 8

# 通过端口获取真实 PID（更可靠）
if command -v netstat &> /dev/null; then
    # Windows
    NODE_PID=$(netstat -ano 2>/dev/null | grep ":$PORT " | grep LISTENING | awk '{print $5}' | head -1)
elif command -v lsof &> /dev/null; then
    # Linux/macOS
    NODE_PID=$(lsof -ti:$PORT 2>/dev/null || true)
fi

# 检查是否成功启动
if [ -n "$NODE_PID" ] && [ "$NODE_PID" != "0" ]; then
    log "服务启动成功!"
    log "PID: $NODE_PID"
    log "端口: $PORT"
    log "访问地址: http://localhost:$PORT/index.html"

    # 保存 PID
    echo $NODE_PID > "$PID_FILE"

    echo ""
    echo "=========================================="
    echo "  CC Manager 已启动"
    echo "  地址: http://localhost:$PORT/index.html"
    echo "  PID:  $NODE_PID"
    echo "=========================================="
else
    log "错误: 服务启动失败，请检查日志"
    exit 1
fi

log "部署完成"
