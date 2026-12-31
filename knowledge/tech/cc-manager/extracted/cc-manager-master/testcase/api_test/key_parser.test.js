/**
 * 键盘组合键解析器单元测试
 *
 * 测试目标：验证 parseScriptLine() 和 getKeySequence() 函数的正确性
 * 需求来源：REQ-000, REQ-001
 */

const { expect } = require('chai');

// ============================================================
// 从 server.js 复制的测试目标函数
// ============================================================

const KEY_SEQUENCES = {
    // 特殊组合键
    'shift+tab': '\x1b[Z',

    // 方向键
    'arrow_up': '\x1b[A',
    'arrow_down': '\x1b[B',
    'arrow_right': '\x1b[C',
    'arrow_left': '\x1b[D',

    // Shift + 方向键
    'shift+arrow_up': '\x1b[1;2A',
    'shift+arrow_down': '\x1b[1;2B',
    'shift+arrow_right': '\x1b[1;2C',
    'shift+arrow_left': '\x1b[1;2D',

    // Ctrl + 方向键
    'ctrl+arrow_up': '\x1b[1;5A',
    'ctrl+arrow_down': '\x1b[1;5B',
    'ctrl+arrow_right': '\x1b[1;5C',
    'ctrl+arrow_left': '\x1b[1;5D',

    // Alt + 方向键
    'alt+arrow_up': '\x1b[1;3A',
    'alt+arrow_down': '\x1b[1;3B',
    'alt+arrow_right': '\x1b[1;3C',
    'alt+arrow_left': '\x1b[1;3D',

    // 功能键
    'enter': '\r',
    'return': '\r',
    'tab': '\t',
    'escape': '\x1b',
    'esc': '\x1b',
    'backspace': '\x08',
    'delete': '\x1b[3~',
    'insert': '\x1b[2~',
    'home': '\x1b[H',
    'end': '\x1b[F',
    'page_up': '\x1b[5~',
    'page_down': '\x1b[6~',
    'space': ' ',

    // F1-F12
    'f1': '\x1bOP',
    'f2': '\x1bOQ',
    'f3': '\x1bOR',
    'f4': '\x1bOS',
    'f5': '\x1b[15~',
    'f6': '\x1b[17~',
    'f7': '\x1b[18~',
    'f8': '\x1b[19~',
    'f9': '\x1b[20~',
    'f10': '\x1b[21~',
    'f11': '\x1b[23~',
    'f12': '\x1b[24~'
};

function getKeySequence(keyCombo) {
    // ====== 三键组合 ======
    const ctrlShiftMatch = keyCombo.match(/^ctrl\+shift\+([a-z])$/);
    if (ctrlShiftMatch) {
        const char = ctrlShiftMatch[1].toUpperCase();
        return '\x1b[' + char;
    }

    const ctrlAltMatch = keyCombo.match(/^ctrl\+alt\+([a-z])$/);
    if (ctrlAltMatch) {
        const char = ctrlAltMatch[1];
        return '\x1b' + String.fromCharCode(char.charCodeAt(0) - 'a'.charCodeAt(0) + 1);
    }

    const altShiftMatch = keyCombo.match(/^alt\+shift\+([a-z])$/);
    if (altShiftMatch) {
        const char = altShiftMatch[1].toUpperCase();
        return '\x1b' + char;
    }

    const ctrlShiftArrowMatch = keyCombo.match(/^ctrl\+shift\+(arrow_up|arrow_down|arrow_left|arrow_right)$/);
    if (ctrlShiftArrowMatch) {
        const arrowMap = { 'arrow_up': 'A', 'arrow_down': 'B', 'arrow_right': 'C', 'arrow_left': 'D' };
        return '\x1b[1;6' + arrowMap[ctrlShiftArrowMatch[1]];
    }

    const altShiftArrowMatch = keyCombo.match(/^alt\+shift\+(arrow_up|arrow_down|arrow_left|arrow_right)$/);
    if (altShiftArrowMatch) {
        const arrowMap = { 'arrow_up': 'A', 'arrow_down': 'B', 'arrow_right': 'C', 'arrow_left': 'D' };
        return '\x1b[1;4' + arrowMap[altShiftArrowMatch[1]];
    }

    const ctrlAltArrowMatch = keyCombo.match(/^ctrl\+alt\+(arrow_up|arrow_down|arrow_left|arrow_right)$/);
    if (ctrlAltArrowMatch) {
        const arrowMap = { 'arrow_up': 'A', 'arrow_down': 'B', 'arrow_right': 'C', 'arrow_left': 'D' };
        return '\x1b[1;7' + arrowMap[ctrlAltArrowMatch[1]];
    }

    // ====== 两键组合 ======
    const ctrlMatch = keyCombo.match(/^ctrl\+([a-z])$/);
    if (ctrlMatch) {
        const char = ctrlMatch[1];
        return String.fromCharCode(char.charCodeAt(0) - 'a'.charCodeAt(0) + 1);
    }

    const altMatch = keyCombo.match(/^alt\+([a-z])$/);
    if (altMatch) {
        return '\x1b' + altMatch[1];
    }

    const shiftMatch = keyCombo.match(/^shift\+([a-z])$/);
    if (shiftMatch) {
        return shiftMatch[1].toUpperCase();
    }

    if (KEY_SEQUENCES.hasOwnProperty(keyCombo)) {
        return KEY_SEQUENCES[keyCombo];
    }

    return null;
}

function parseScriptLine(line) {
    const keyPattern = /\[KEY:([a-zA-Z0-9_+]+)\]/g;
    let hasKeySyntax = false;
    let hasExplicitEnter = false;

    const content = line.replace(keyPattern, (match, keyCombo) => {
        hasKeySyntax = true;
        const sequence = getKeySequence(keyCombo.toLowerCase());

        if (sequence === null) {
            console.warn(`[ScriptParser] Unknown key: ${keyCombo}`);
            return '';
        }

        if (keyCombo.toLowerCase() === 'enter' || keyCombo.toLowerCase() === 'return') {
            hasExplicitEnter = true;
        }

        return sequence;
    });

    const hasEnter = !hasKeySyntax;
    return { content, hasEnter };
}

// ============================================================
// 测试用例
// ============================================================

describe('KeyParser - 键盘组合键解析器', function() {

    describe('Feature 1: Ctrl 键组合转换 (REQ-000, AC-000.1)', function() {

        it('Scenario 1.1.1: [KEY:ctrl+c] 应转换为 ASCII 0x03', function() {
            const result = parseScriptLine('[KEY:ctrl+c]');
            expect(result.content).to.equal('\x03');
            expect(result.hasEnter).to.equal(false);
        });

        it('Scenario 1.1.2: [KEY:ctrl+d] 应转换为 ASCII 0x04', function() {
            const result = parseScriptLine('[KEY:ctrl+d]');
            expect(result.content).to.equal('\x04');
            expect(result.hasEnter).to.equal(false);
        });

        it('Scenario 1.1.3: [KEY:ctrl+z] 应转换为 ASCII 0x1A', function() {
            const result = parseScriptLine('[KEY:ctrl+z]');
            expect(result.content).to.equal('\x1a');
            expect(result.hasEnter).to.equal(false);
        });

        it('Scenario 1.1.4: [KEY:ctrl+a] 应转换为 ASCII 0x01', function() {
            const result = parseScriptLine('[KEY:ctrl+a]');
            expect(result.content).to.equal('\x01');
            expect(result.hasEnter).to.equal(false);
        });
    });

    describe('Feature 1.2: Shift+Tab 组合转换 (REQ-000, AC-000.2)', function() {

        it('Scenario 1.2.1: [KEY:shift+tab] 应转换为 ESC[Z', function() {
            const result = parseScriptLine('[KEY:shift+tab]');
            expect(result.content).to.equal('\x1b[Z');
            expect(result.hasEnter).to.equal(false);
        });
    });

    describe('Feature 1.3: 方向键转换 (REQ-000, AC-000.9)', function() {

        it('Scenario 1.3.1: [KEY:arrow_up] 应转换为 ESC[A', function() {
            const result = parseScriptLine('[KEY:arrow_up]');
            expect(result.content).to.equal('\x1b[A');
        });

        it('Scenario 1.3.2: [KEY:arrow_down] 应转换为 ESC[B', function() {
            const result = parseScriptLine('[KEY:arrow_down]');
            expect(result.content).to.equal('\x1b[B');
        });

        it('Scenario 1.3.3: [KEY:arrow_left] 应转换为 ESC[D', function() {
            const result = parseScriptLine('[KEY:arrow_left]');
            expect(result.content).to.equal('\x1b[D');
        });

        it('Scenario 1.3.4: [KEY:arrow_right] 应转换为 ESC[C', function() {
            const result = parseScriptLine('[KEY:arrow_right]');
            expect(result.content).to.equal('\x1b[C');
        });
    });

    describe('Feature 1.4: 功能键转换 (REQ-000, AC-000.5~AC-000.8)', function() {

        it('Scenario 1.4.1: [KEY:enter] 应转换为 \\r', function() {
            const result = parseScriptLine('[KEY:enter]');
            expect(result.content).to.equal('\r');
        });

        it('Scenario 1.4.2: [KEY:return] 应转换为 \\r', function() {
            const result = parseScriptLine('[KEY:return]');
            expect(result.content).to.equal('\r');
        });

        it('Scenario 1.4.3: [KEY:tab] 应转换为 \\t', function() {
            const result = parseScriptLine('[KEY:tab]');
            expect(result.content).to.equal('\t');
        });

        it('Scenario 1.4.4: [KEY:escape] 应转换为 ESC', function() {
            const result = parseScriptLine('[KEY:escape]');
            expect(result.content).to.equal('\x1b');
        });

        it('Scenario 1.4.5: [KEY:esc] 应转换为 ESC', function() {
            const result = parseScriptLine('[KEY:esc]');
            expect(result.content).to.equal('\x1b');
        });

        it('Scenario 1.4.6: [KEY:backspace] 应转换为 ASCII 0x08', function() {
            const result = parseScriptLine('[KEY:backspace]');
            expect(result.content).to.equal('\x08');
        });

        it('Scenario 1.4.7: [KEY:space] 应转换为空格', function() {
            const result = parseScriptLine('[KEY:space]');
            expect(result.content).to.equal(' ');
        });
    });

    describe('Feature 1.5: 大小写不敏感 (REQ-001, AC-001.2)', function() {

        it('Scenario 1.5.1: 大写 [KEY:CTRL+C] 应正常工作', function() {
            const result = parseScriptLine('[KEY:CTRL+C]');
            expect(result.content).to.equal('\x03');
        });

        it('Scenario 1.5.2: 小写 [KEY:ctrl+c] 应正常工作', function() {
            const result = parseScriptLine('[KEY:ctrl+c]');
            expect(result.content).to.equal('\x03');
        });

        it('Scenario 1.5.3: 混合 [KEY:Ctrl+C] 应正常工作', function() {
            const result = parseScriptLine('[KEY:Ctrl+C]');
            expect(result.content).to.equal('\x03');
        });

        it('Scenario 1.5.4: 大写小写结果应一致', function() {
            const upper = parseScriptLine('[KEY:CTRL+C]');
            const lower = parseScriptLine('[KEY:ctrl+c]');
            const mixed = parseScriptLine('[KEY:Ctrl+C]');
            expect(upper.content).to.equal(lower.content);
            expect(lower.content).to.equal(mixed.content);
        });
    });

    describe('Feature 1.6: 多按键语法处理 (REQ-001, AC-001.4)', function() {

        it('Scenario 1.6.1: 多个按键 [KEY:ctrl+c][KEY:enter]', function() {
            const result = parseScriptLine('[KEY:ctrl+c][KEY:enter]');
            expect(result.content).to.equal('\x03\r');
            expect(result.hasEnter).to.equal(false);
        });

        it('Scenario 1.6.2: 多个方向键', function() {
            const result = parseScriptLine('[KEY:arrow_down][KEY:arrow_down][KEY:enter]');
            expect(result.content).to.equal('\x1b[B\x1b[B\r');
        });
    });

    describe('Feature 1.7: 混合文本处理 (REQ-001, AC-001.5)', function() {

        it('Scenario 1.7.1: 文本与按键混合 echo hello[KEY:space]world[KEY:enter]', function() {
            const result = parseScriptLine('echo hello[KEY:space]world[KEY:enter]');
            expect(result.content).to.equal('echo hello world\r');
            expect(result.hasEnter).to.equal(false);
        });

        it('Scenario 1.7.2: 前缀文本 cd /tmp[KEY:enter]', function() {
            const result = parseScriptLine('cd /tmp[KEY:enter]');
            expect(result.content).to.equal('cd /tmp\r');
        });
    });

    describe('Feature 1.8: 纯文本行处理 (REQ-000, AC-000.13)', function() {

        it('Scenario 1.8.1: 纯文本应标记 hasEnter=true', function() {
            const result = parseScriptLine('echo hello');
            expect(result.content).to.equal('echo hello');
            expect(result.hasEnter).to.equal(true);
        });

        it('Scenario 1.8.2: 空行处理', function() {
            const result = parseScriptLine('');
            expect(result.content).to.equal('');
            expect(result.hasEnter).to.equal(true);
        });
    });

    describe('Feature 1.9: 无效按键处理 (REQ-000, AC-000.12)', function() {

        it('Scenario 1.9.1: 无效按键应被忽略（保留文本）', function() {
            const result = parseScriptLine('test[KEY:invalid_key]');
            expect(result.content).to.equal('test');
            // 包含按键语法的行，hasEnter=false（不自动追加回车）
            expect(result.hasEnter).to.equal(false);
        });

        it('Scenario 1.9.2: 仅无效按键返回空', function() {
            const result = parseScriptLine('[KEY:unknown]');
            expect(result.content).to.equal('');
            expect(result.hasEnter).to.equal(false);
        });
    });

    describe('Feature 2: 三键组合转换 (REQ-000 扩展)', function() {

        it('Scenario 2.1.1: [KEY:ctrl+shift+a]', function() {
            const result = parseScriptLine('[KEY:ctrl+shift+a]');
            expect(result.content).to.equal('\x1b[A');
        });

        it('Scenario 2.2.1: [KEY:ctrl+alt+a]', function() {
            const result = parseScriptLine('[KEY:ctrl+alt+a]');
            expect(result.content).to.equal('\x1b\x01');
        });

        it('Scenario 2.3.1: [KEY:ctrl+shift+arrow_up]', function() {
            const result = parseScriptLine('[KEY:ctrl+shift+arrow_up]');
            expect(result.content).to.equal('\x1b[1;6A');
        });

        it('Scenario 2.3.2: [KEY:alt+shift+arrow_down]', function() {
            const result = parseScriptLine('[KEY:alt+shift+arrow_down]');
            expect(result.content).to.equal('\x1b[1;4B');
        });
    });

    describe('Feature 1.10: F键转换 (REQ-000, AC-000.11)', function() {

        it('Scenario 1.10.1: [KEY:f1]', function() {
            const result = parseScriptLine('[KEY:f1]');
            expect(result.content).to.equal('\x1bOP');
        });

        it('Scenario 1.10.2: [KEY:f12]', function() {
            const result = parseScriptLine('[KEY:f12]');
            expect(result.content).to.equal('\x1b[24~');
        });
    });

    describe('Feature 1.11: Home/End/PageUp/PageDown (REQ-000, AC-000.10)', function() {

        it('Scenario 1.11.1: [KEY:home]', function() {
            const result = parseScriptLine('[KEY:home]');
            expect(result.content).to.equal('\x1b[H');
        });

        it('Scenario 1.11.2: [KEY:end]', function() {
            const result = parseScriptLine('[KEY:end]');
            expect(result.content).to.equal('\x1b[F');
        });

        it('Scenario 1.11.3: [KEY:page_up]', function() {
            const result = parseScriptLine('[KEY:page_up]');
            expect(result.content).to.equal('\x1b[5~');
        });

        it('Scenario 1.11.4: [KEY:page_down]', function() {
            const result = parseScriptLine('[KEY:page_down]');
            expect(result.content).to.equal('\x1b[6~');
        });
    });
});
