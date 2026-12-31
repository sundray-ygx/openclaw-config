/**
 * Node.js SEA (Single Executable Application) 打包脚本
 * 将项目打包成单个可执行文件
 */

const { execSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const PROJECT_DIR = __dirname;
const DIST_DIR = path.join(PROJECT_DIR, 'dist');
const NODE_PATH = 'D:/node_js/node.exe';

console.log('='.repeat(50));
console.log('  CC Remote Control - SEA 打包工具');
console.log('='.repeat(50));
console.log();

// 1. 创建输出目录
console.log('[1/6] 创建输出目录...');
if (!fs.existsSync(DIST_DIR)) {
    fs.mkdirSync(DIST_DIR, { recursive: true });
}

// 2. 创建配置文件
console.log('[2/6] 创建 SEA 配置...');
const seaConfig = {
    main: path.join(PROJECT_DIR, 'server.js'),
    output: path.join(DIST_DIR, 'sea-prep.blob'),
    disableExperimentalSEAWarning: true,
    useSnapshot: false,
    useCodeCache: true,
    assets: {
        'public/index.html': path.join(PROJECT_DIR, 'public/index.html'),
        'public/mobile.html': path.join(PROJECT_DIR, 'public/mobile.html'),
        'public/log-viewer.html': path.join(PROJECT_DIR, 'public/log-viewer.html'),
        'public/session.html': path.join(PROJECT_DIR, 'public/session.html'),
        'public/todo.html': path.join(PROJECT_DIR, 'public/todo.html'),
    }
};

// 添加 lib 目录
const libDir = path.join(PROJECT_DIR, 'public/lib');
if (fs.existsSync(libDir)) {
    const libFiles = fs.readdirSync(libDir);
    libFiles.forEach(file => {
        seaConfig.assets['public/lib/' + file] = path.join(libDir, file);
    });
}

fs.writeFileSync(path.join(DIST_DIR, 'sea-config.json'), JSON.stringify(seaConfig, null, 2));

// 3. 生成 blob
console.log('[3/6] 生成 SEA blob...');
try {
    execSync(`"${NODE_PATH}" --experimental-sea-config "${path.join(DIST_DIR, 'sea-config.json')}"`, {
        stdio: 'inherit',
        cwd: PROJECT_DIR
    });
} catch (e) {
    console.error('[警告] SEA blob 生成失败，使用备用方案...');
    console.error(e.message);
}

// 4. 复制 node.exe
console.log('[4/6] 复制 Node.js 可执行文件...');
const outputExe = path.join(DIST_DIR, 'cc-remote-ctrl.exe');
fs.copyFileSync(NODE_PATH, outputExe);

// 5. 注入 blob (Windows)
console.log('[5/6] 注入 SEA blob...');
if (fs.existsSync(path.join(DIST_DIR, 'sea-prep.blob'))) {
    try {
        // Windows: 使用 postject 注入
        const postjectPath = path.join(PROJECT_DIR, 'node_modules/postject');
        if (fs.existsSync(postjectPath)) {
            execSync(`npx postject "${outputExe}" NODE_SEA_BLOB "${path.join(DIST_DIR, 'sea-prep.blob')}" --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2`, {
                stdio: 'inherit',
                cwd: PROJECT_DIR
            });
        } else {
            console.log('[信息] postject 未安装，跳过 blob 注入');
            console.log('[信息] 将创建便携式打包方案...');
        }
    } catch (e) {
        console.log('[警告] blob 注入失败:', e.message);
    }
}

// 6. 创建资源包
console.log('[6/6] 创建资源包...');

// 复制必要文件到 dist
const filesToCopy = ['config.json', 'package.json'];
filesToCopy.forEach(file => {
    const src = path.join(PROJECT_DIR, file);
    if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(DIST_DIR, file));
    }
});

// 复制 cert 目录
const certDir = path.join(PROJECT_DIR, 'cert');
if (fs.existsSync(certDir)) {
    const destCertDir = path.join(DIST_DIR, 'cert');
    if (!fs.existsSync(destCertDir)) {
        fs.mkdirSync(destCertDir, { recursive: true });
    }
    fs.readdirSync(certDir).forEach(file => {
        fs.copyFileSync(path.join(certDir, file), path.join(destCertDir, file));
    });
}

console.log();
console.log('='.repeat(50));
console.log('  打包完成！');
console.log('='.repeat(50));
console.log();
console.log('  输出目录:', DIST_DIR);
console.log();
