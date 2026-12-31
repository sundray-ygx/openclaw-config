#!/bin/bash
#
# 从 OpenClaw 迁移到 Hermes Agent 的完整脚本
# 用途：自动安装 Hermes 并迁移 OpenClaw 配置
#

set -e  # 遇到错误立即退出

# 颜色输出
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# 打印带颜色的消息
print_info() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

print_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

print_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# 检查是否以 root 运行
check_root() {
    if [ "$EUID" -eq 0 ]; then
        print_warning "以 root 用户运行，建议使用普通用户"
        read -p "是否继续？(y/n) " -n 1 -r
        echo
        if [[ ! $REPLY =~ ^[Yy]$ ]]; then
            exit 1
        fi
    fi
}

# 检查 OpenClaw 是否存在
check_openclaw() {
    print_info "检查 OpenClaw 安装..."
    if [ ! -d "$HOME/.openclaw" ]; then
        print_error "未找到 OpenClaw 安装目录: $HOME/.openclaw"
        exit 1
    fi
    print_success "找到 OpenClaw 安装目录"
}

# 备份 OpenClaw 配置
backup_openclaw() {
    print_info "备份 OpenClaw 配置..."

    BACKUP_DIR="$HOME/.openclaw-backup-$(date +%Y%m%d-%H%M%S)"
    mkdir -p "$BACKUP_DIR"

    # 备份关键配置文件
    cp -r "$HOME/.openclaw/openclaw.json" "$BACKUP_DIR/" 2>/dev/null || true
    cp -r "$HOME/.openclaw/workspace" "$BACKUP_DIR/" 2>/dev/null || true
    cp -r "$HOME/.openclaw/.scripts-backup" "$BACKUP_DIR/" 2>/dev/null || true

    print_success "OpenClaw 配置已备份到: $BACKUP_DIR"
}

# 检查磁盘空间
check_disk_space() {
    print_info "检查磁盘空间..."
    REQUIRED_SPACE=500  # MB
    AVAILABLE_SPACE=$(df -m "$HOME" | tail -1 | awk '{print $4}')

    if [ "$AVAILABLE_SPACE" -lt "$REQUIRED_SPACE" ]; then
        print_error "磁盘空间不足！需要至少 ${REQUIRED_SPACE}MB，可用 ${AVAILABLE_SPACE}MB"
        exit 1
    fi
    print_success "磁盘空间充足（可用: ${AVAILABLE_SPACE}MB）"
}

# 安装 Hermes Agent
install_hermes() {
    print_info "开始安装 Hermes Agent..."

    # 检查是否已安装
    if command -v hermes &> /dev/null; then
        print_warning "Hermes Agent 已安装"
        hermes --version
        read -p "是否重新安装？(y/n) " -n 1 -r
        echo
        if [[ ! $REPLY =~ ^[Yy]$ ]]; then
            return
        fi
    fi

    # 下载并执行安装脚本
    print_info "下载 Hermes 安装脚本..."
    curl -fsSL https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.sh -o /tmp/hermes-install.sh

    print_info "执行安装..."
    bash /tmp/hermes-install.sh

    # 重新加载 shell
    print_info "重新加载 shell..."
    export PATH="$HOME/.local/bin:$PATH"

    # 验证安装
    if command -v hermes &> /dev/null; then
        print_success "Hermes Agent 安装成功"
        hermes --version
    else
        print_error "Hermes Agent 安装失败"
        exit 1
    fi
}

# 预览迁移
preview_migration() {
    print_info "预览迁移内容..."
    print_warning "此操作不会实际修改任何文件"

    # 确保 PATH 包含 hermes
    export PATH="$HOME/.local/bin:$PATH"

    hermes claw migrate --dry-run || {
        print_error "迁移预览失败"
        exit 1
    }

    print_success "迁移预览完成"
}

# 执行迁移
do_migration() {
    print_info "准备执行迁移..."
    print_warning "此操作将修改 Hermes 配置"

    read -p "是否继续迁移？(y/n) " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        print_warning "已取消迁移"
        exit 0
    fi

    # 确保 PATH 包含 hermes
    export PATH="$HOME/.local/bin:$PATH"

    # 交互式迁移
    print_info "开始迁移 OpenClaw 配置到 Hermes..."
    hermes claw migrate || {
        print_error "迁移失败"
        exit 1
    }

    print_success "迁移完成！"
}

# 验证迁移结果
verify_migration() {
    print_info "验证迁移结果..."

    # 确保 PATH 包含 hermes
    export PATH="$HOME/.local/bin:$PATH"

    # 检查配置
    print_info "检查 Hermes 配置..."
    hermes config list | head -20

    # 检查技能
    print_info "检查迁移的技能..."
    hermes skills list | head -20

    # 检查记忆文件
    print_info "检查迁移的记忆文件..."
    ls -lh ~/.hermes/memory/ 2>/dev/null || print_warning "未找到记忆文件"

    # 检查技能目录
    print_info "检查技能目录..."
    ls -lh ~/.hermes/skills/ 2>/dev/null || print_warning "未找到技能目录"

    print_success "验证完成"
}

# 安装 Hermes Web UI（可选）
install_web_ui() {
    print_info "是否安装 Hermes Web UI？"
    read -p "安装 Web UI 可以提供图形化管理界面 (y/n) " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        print_info "跳过 Web UI 安装"
        return
    fi

    print_info "安装 Hermes Web UI..."
    npm install -g hermes-web-ui || {
        print_warning "Web UI 安装失败，但不影响核心功能"
        return
    }

    print_success "Hermes Web UI 安装成功"
    print_info "启动 Web UI: hermes-web-ui start"
    print_info "访问地址: http://localhost:8648"
}

# 生成迁移报告
generate_report() {
    REPORT_FILE="$HOME/hermes-migration-report-$(date +%Y%m%d-%H%M%S).txt"

    print_info "生成迁移报告: $REPORT_FILE"

    {
        echo "======================================"
        echo "Hermes 迁移报告"
        echo "======================================"
        echo "迁移时间: $(date)"
        echo ""
        echo "OpenClaw 版本:"
        openclaw --version 2>/dev/null || echo "未安装"
        echo ""
        echo "Hermes 版本:"
        hermes --version 2>/dev/null || echo "未安装"
        echo ""
        echo "备份位置: $BACKUP_DIR"
        echo ""
        echo "Hermes 配置目录: ~/.hermes"
        echo ""
        echo "迁移的技能:"
        hermes skills list 2>/dev/null || echo "无"
        echo ""
        echo "======================================"
    } > "$REPORT_FILE"

    print_success "迁移报告已生成"
}

# 主函数
main() {
    echo "======================================"
    echo "  从 OpenClaw 迁移到 Hermes Agent"
    echo "======================================"
    echo ""

    # 检查 root
    check_root

    # 检查 OpenClaw
    check_openclaw

    # 检查磁盘空间
    check_disk_space

    # 备份 OpenClaw
    backup_openclaw

    # 安装 Hermes
    install_hermes

    # 预览迁移
    preview_migration

    # 执行迁移
    do_migration

    # 验证迁移
    verify_migration

    # 可选：安装 Web UI
    install_web_ui

    # 生成报告
    generate_report

    echo ""
    echo "======================================"
    print_success "迁移完成！"
    echo "======================================"
    echo ""
    echo "后续步骤："
    echo "1. 重新加载 shell: source ~/.bashrc"
    echo "2. 启动 Hermes: hermes"
    echo "3. 配置模型: hermes model"
    echo "4. 启动网关: hermes gateway start"
    echo ""
    echo "如需 Web UI，运行: hermes-web-ui start"
    echo "访问地址: http://localhost:8648"
    echo ""
    echo "备份位置: $BACKUP_DIR"
    echo "迁移报告: $REPORT_FILE"
    echo ""
}

# 执行主函数
main
