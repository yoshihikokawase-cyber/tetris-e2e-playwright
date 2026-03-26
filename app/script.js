// ============================================================
// 定数定義
// ============================================================

const COLS       = 10;   // 盤面の列数
const ROWS       = 20;   // 盤面の行数
const BLOCK_SIZE = 30;   // メイン盤面の1ブロック(px)
const NEXT_BLOCK = 20;   // NEXTプレビューの1ブロック(px)

// テトリミノの色（インデックス 1〜7 に対応）
const COLORS = [
    null,        // 0: 空白（未使用）
    '#00FFFF',   // 1: I ピース（シアン）
    '#0000FF',   // 2: J ピース（青）
    '#FFA500',   // 3: L ピース（オレンジ）
    '#FFFF00',   // 4: O ピース（黄）
    '#00FF00',   // 5: S ピース（緑）
    '#800080',   // 6: T ピース（紫）
    '#FF0000',   // 7: Z ピース（赤）
];

// テトリミノの形状定義（値はカラーインデックス。0は空白）
// board[y][x] と同じ y-major 順で定義する
const PIECES = [
    [],  // インデックス0は使用しない（ダミー）

    // 1: I ピース（4×4 で定義）
    [[0, 0, 0, 0],
     [1, 1, 1, 1],
     [0, 0, 0, 0],
     [0, 0, 0, 0]],

    // 2: J ピース（3×3）
    [[2, 0, 0],
     [2, 2, 2],
     [0, 0, 0]],

    // 3: L ピース（3×3）
    [[0, 0, 3],
     [3, 3, 3],
     [0, 0, 0]],

    // 4: O ピース（2×2）
    [[4, 4],
     [4, 4]],

    // 5: S ピース（3×3）
    [[0, 5, 5],
     [5, 5, 0],
     [0, 0, 0]],

    // 6: T ピース（3×3）
    [[0, 6, 0],
     [6, 6, 6],
     [0, 0, 0]],

    // 7: Z ピース（3×3）
    [[7, 7, 0],
     [0, 7, 7],
     [0, 0, 0]],
];

// ライン消去数に応じた基本スコア（レベル倍率適用前）
const LINE_SCORES = [0, 100, 300, 500, 800];

// ゲーム状態の識別子
const STATE = {
    READY   : 'ready',
    PLAYING : 'playing',
    PAUSED  : 'paused',
    GAMEOVER: 'gameover',
};

// ============================================================
// Canvas / Context の取得
// ============================================================

const canvas     = document.getElementById('board');
const ctx        = canvas.getContext('2d');
const nextCanvas = document.getElementById('next-canvas');
const nextCtx    = nextCanvas.getContext('2d');

// ============================================================
// ゲーム状態変数（initGameVars() で全て初期化される）
// ============================================================

let board;          // 固定済み盤面: board[y][x] で管理する 20×10 の2次元配列
let currentPiece;   // 落下中のピース: { matrix: number[][], x: number, y: number }
let nextPiece;      // 次のピース: 同上

let score;          // 累計スコア
let level;          // 現在レベル（1〜）
let lines;          // 累計消去ライン数

let gameState;      // STATE.READY / PLAYING / PAUSED / GAMEOVER

let dropCounter;    // 前回落下からの経過時間(ms)
let dropInterval;   // 現在の自動落下間隔(ms)
let lastTime;       // 前フレームの時刻(ms)
let reqId;          // requestAnimationFrame の ID（二重起動防止に使用）

let bag;            // 7-bag: シャッフル済みピースタイプのキュー

// ============================================================
// 7-bag 方式によるピース生成
// ============================================================

/**
 * bag を [1, 2, 3, 4, 5, 6, 7] でリセットし Fisher-Yates シャッフルを行う。
 */
function refillBag() {
    bag = [1, 2, 3, 4, 5, 6, 7];
    for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
    }
}

/**
 * bag からピースタイプを1つ取り出す。
 * bag が空になったら自動的に補充する。
 * @returns {number} 1〜7 のピースタイプ
 */
function drawFromBag() {
    if (bag.length === 0) refillBag();
    return bag.pop();
}

// ============================================================
// ピース・盤面の生成
// ============================================================

/**
 * 指定タイプのピースオブジェクトを生成する。
 * x 座標は盤面中央に配置。y 座標は 0（最上部）。
 * @param {number} type - 1〜7 のピースタイプ
 * @returns {{ matrix: number[][], x: number, y: number }}
 */
function createPiece(type) {
    const matrix = PIECES[type].map(row => [...row]); // 深コピー
    const x = Math.floor(COLS / 2) - Math.floor(matrix[0].length / 2);
    const y = 0;
    return { matrix, x, y };
}

/**
 * ROWS × COLS の全ゼロ2次元配列（盤面）を生成する。
 * @returns {number[][]}
 */
function createBoard() {
    return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}

// ============================================================
// 衝突判定
// ============================================================

/**
 * 指定位置 (px, py) にピース行列を置いたとき衝突するか判定する。
 *
 * 判定ルール:
 *   - 行列内の空白セル (0) は無視する
 *   - 盤面の左端・右端・下端を越えたら衝突
 *   - 上端より上 (by < 0) は衝突なしとする【仕様】
 *       スポーン直後やウォールキックで一時的に盤面上に出ることを許容する。
 *   - 盤面に固定済みブロックがあれば衝突
 *
 * @param {number[][]} matrix
 * @param {number} px
 * @param {number} py
 * @returns {boolean}
 */
function collide(matrix, px, py) {
    for (let ry = 0; ry < matrix.length; ry++) {
        for (let rx = 0; rx < matrix[ry].length; rx++) {
            if (matrix[ry][rx] === 0) continue;

            const bx = rx + px;
            const by = ry + py;

            if (bx < 0 || bx >= COLS || by >= ROWS) return true;
            if (by < 0) continue;
            if (board[by][bx] !== 0) return true;
        }
    }
    return false;
}

// ============================================================
// ピース固定
// ============================================================

/**
 * currentPiece の内容を board に書き込む（固定処理）。
 */
function mergePiece() {
    const { matrix, x, y } = currentPiece;
    matrix.forEach((row, ry) => {
        row.forEach((value, rx) => {
            if (value === 0) return;
            const bx = rx + x;
            const by = ry + y;
            if (by >= 0 && by < ROWS && bx >= 0 && bx < COLS) {
                board[by][bx] = value;
            }
        });
    });
}

// ============================================================
// ライン消去とスコア・レベル更新
// ============================================================

/**
 * 埋まった行をすべて消去し、スコア・レベル・落下速度を更新する。
 *
 * filter で満行でない行だけを残し、
 * 不足した分だけ先頭に空行を補充する。
 */
function clearLines() {
    const surviving = board.filter(row => row.some(cell => cell === 0));
    const cleared = ROWS - surviving.length;

    if (cleared === 0) return;

    const emptyRows = Array.from({ length: cleared }, () => new Array(COLS).fill(0));
    board = [...emptyRows, ...surviving];

    lines += cleared;
    score += LINE_SCORES[Math.min(cleared, 4)] * level;

    const newLevel = Math.floor(lines / 10) + 1;
    if (newLevel !== level) {
        level = newLevel;
        dropInterval = Math.max(100, 1000 - (level - 1) * 80);
    }

    updateUI();
}

// ============================================================
// ピースの移動・回転・落下
// ============================================================

/**
 * 左右移動。衝突判定を通過した場合のみ移動する。
 * @param {number} dir - -1(左) / +1(右)
 */
function moveHorizontal(dir) {
    const nx = currentPiece.x + dir;
    if (!collide(currentPiece.matrix, nx, currentPiece.y)) {
        currentPiece.x = nx;
    }
}

/**
 * 1マス落下（ソフトドロップ・自動落下の共用関数）。
 * 落下できなければ lockPiece() を呼んでピースを固定する。
 */
function drop() {
    const ny = currentPiece.y + 1;
    if (!collide(currentPiece.matrix, currentPiece.x, ny)) {
        currentPiece.y = ny;
    } else {
        lockPiece();
    }
    dropCounter = 0;
}

/**
 * ハードドロップ: 衝突するまで一気に落下させて即固定する。
 * drop() を経由しない独立処理。
 */
function hardDrop() {
    while (!collide(currentPiece.matrix, currentPiece.x, currentPiece.y + 1)) {
        currentPiece.y++;
    }
    mergePiece();
    clearLines();
    spawnNextPiece();
    dropCounter = 0;
}

/**
 * 時計回り90度回転 + ウォールキック。
 *
 * キック: [dx, dy] の組み合わせを順に試みる。
 * [0, -1] は天井付近での上方向補正。
 * 全て失敗した場合は回転をキャンセルする。
 */
function rotate() {
    const original = currentPiece.matrix;
    const n = original.length;

    const rotated = Array.from({ length: n }, (_, y) =>
        Array.from({ length: n }, (_, x) => original[n - 1 - x][y])
    );

    const kicks = [
        [0, 0], [1, 0], [-1, 0], [2, 0], [-2, 0],
        [0, -1],
    ];
    for (const [dx, dy] of kicks) {
        if (!collide(rotated, currentPiece.x + dx, currentPiece.y + dy)) {
            currentPiece.matrix = rotated;
            currentPiece.x += dx;
            currentPiece.y += dy;
            return;
        }
    }
}

// ============================================================
// 固定後の一連処理
// ============================================================

/**
 * ピースを盤面に固定し、ライン消去 → 次ピース生成 の順に処理する。
 * drop() からのみ呼ばれる（hardDrop は独立して各関数を呼ぶ）。
 */
function lockPiece() {
    mergePiece();
    clearLines();
    spawnNextPiece();
}

/**
 * nextPiece を currentPiece に昇格し、新たな nextPiece を生成する。
 * スポーン位置で衝突していた場合は GAMEOVER に移行する。
 */
function spawnNextPiece() {
    currentPiece = nextPiece;
    nextPiece    = createPiece(drawFromBag());

    if (collide(currentPiece.matrix, currentPiece.x, currentPiece.y)) {
        gameState = STATE.GAMEOVER;
        updateUI();
    }
}

// ============================================================
// 描画
// ============================================================

/**
 * 1つのブロックを描画する（立体感のあるハイライト付き）。
 */
function drawBlock(context, colorIndex, px, py, size) {
    context.fillStyle = COLORS[colorIndex];
    context.fillRect(px, py, size, size);

    context.strokeStyle = 'rgba(0, 0, 0, 0.5)';
    context.lineWidth = 1;
    context.strokeRect(px, py, size, size);

    context.fillStyle = 'rgba(255, 255, 255, 0.2)';
    context.fillRect(px, py, size, size / 4);

    context.fillStyle = 'rgba(0, 0, 0, 0.2)';
    context.fillRect(px, py + size * 0.75, size, size / 4);
}

/**
 * ピース行列を指定オフセット（ブロック単位）で描画する汎用関数。
 */
function drawMatrix(context, matrix, offsetX, offsetY, size) {
    matrix.forEach((row, ry) => {
        row.forEach((value, rx) => {
            if (value === 0) return;
            const px = (rx + offsetX) * size;
            const py = (ry + offsetY) * size;
            drawBlock(context, value, px, py, size);
        });
    });
}

/**
 * メイン盤面を描画する。
 * オーバーレイ（READY / PAUSED / GAMEOVER）は HTML 側で表示するため
 * Canvas には描画しない。
 */
function drawBoard() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // グリッド線
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 1;
    for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
            ctx.strokeRect(x * BLOCK_SIZE, y * BLOCK_SIZE, BLOCK_SIZE, BLOCK_SIZE);
        }
    }

    // 固定済みブロック
    drawMatrix(ctx, board, 0, 0, BLOCK_SIZE);

    // 落下中ピース（PLAYING 状態のときのみ）
    if (currentPiece && gameState === STATE.PLAYING) {
        drawMatrix(ctx, currentPiece.matrix, currentPiece.x, currentPiece.y, BLOCK_SIZE);
    }
}

/**
 * NEXT ピースプレビューキャンバスを描画する。
 */
function drawNextPiece() {
    nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
    if (!nextPiece) return;

    const m = nextPiece.matrix;
    const offsetX = (nextCanvas.width  - m[0].length * NEXT_BLOCK) / 2 / NEXT_BLOCK;
    const offsetY = (nextCanvas.height - m.length    * NEXT_BLOCK) / 2 / NEXT_BLOCK;
    drawMatrix(nextCtx, m, offsetX, offsetY, NEXT_BLOCK);
}

// ============================================================
// UI 更新
// ============================================================

/**
 * STATUS テキストを gameState に合わせて更新する。
 */
function updateStatus() {
    const labels = {
        [STATE.READY]   : 'READY',
        [STATE.PLAYING] : 'PLAYING',
        [STATE.PAUSED]  : 'PAUSED',
        [STATE.GAMEOVER]: 'GAME OVER',
    };
    document.getElementById('statusText').textContent = labels[gameState] || '';
}

/**
 * HTML オーバーレイを gameState に合わせて表示/非表示にする。
 */
function updateOverlay() {
    const overlay = document.getElementById('overlay');
    const titleEl = document.getElementById('overlay-title');
    const msgEl   = document.getElementById('overlay-message');

    const cfg = {
        [STATE.READY]   : { title: 'TETRIS',    message: 'Press START or Enter'    },
        [STATE.PAUSED]  : { title: 'PAUSED',    message: 'Press P or Resume'       },
        [STATE.GAMEOVER]: { title: 'GAME OVER', message: 'Press RESTART or Enter'  },
    };

    if (cfg[gameState]) {
        titleEl.textContent = cfg[gameState].title;
        msgEl.textContent   = cfg[gameState].message;
        overlay.classList.remove('hidden');
    } else {
        overlay.classList.add('hidden');
    }
}

/**
 * ボタンの enabled / disabled とラベルを gameState に合わせて更新する。
 */
function updateButtons() {
    const startBtn   = document.getElementById('startBtn');
    const pauseBtn   = document.getElementById('pauseBtn');
    const restartBtn = document.getElementById('restartBtn');

    startBtn.disabled   = (gameState !== STATE.READY);
    pauseBtn.disabled   = (gameState !== STATE.PLAYING && gameState !== STATE.PAUSED);
    restartBtn.disabled = (gameState === STATE.READY);

    pauseBtn.textContent = (gameState === STATE.PAUSED) ? 'RESUME' : 'PAUSE';
}

/**
 * スコア・レベル・ライン数 DOM を更新し、STATUS / オーバーレイ / ボタンも同期する。
 * 状態変化が起きたら必ずこの関数を呼ぶこと。
 */
function updateUI() {
    document.getElementById('scoreText').textContent = score;
    document.getElementById('levelText').textContent = level;
    document.getElementById('linesText').textContent = lines;
    updateStatus();
    updateOverlay();
    updateButtons();
}

// ============================================================
// ゲームループ
// ============================================================

/**
 * メインゲームループ（requestAnimationFrame で毎フレーム呼ばれる）。
 *
 * PLAYING 以外の状態（PAUSED / GAMEOVER）ではループを停止する。
 *
 * @param {number} time - requestAnimationFrame が渡す現在時刻(ms)
 */
function update(time = performance.now()) {
    // PLAYING 以外はループ終了
    if (gameState !== STATE.PLAYING) {
        drawBoard();
        drawNextPiece();
        reqId = null;
        return;
    }

    const deltaTime = time - lastTime;
    lastTime = time;

    dropCounter += deltaTime;
    if (dropCounter >= dropInterval) {
        drop(); // 自動落下（内部で dropCounter リセット）
    }

    drawBoard();
    drawNextPiece();

    // drop() 後に GAMEOVER になった場合はループ終了
    if (gameState === STATE.PLAYING) {
        reqId = requestAnimationFrame(update);
    } else {
        drawBoard(); // GAMEOVER オーバーレイを即時反映
        drawNextPiece();
        reqId = null;
    }
}

// ============================================================
// ゲーム状態管理
// ============================================================

/**
 * ゲーム変数を初期値に設定する。rAF は起動しない。
 * READY 状態に対応する。
 */
function initGameVars() {
    board        = createBoard();
    score        = 0;
    level        = 1;
    lines        = 0;
    dropCounter  = 0;
    dropInterval = 1000;

    bag = [];
    refillBag();

    // READY 中は currentPiece なし、nextPiece だけプレビュー表示
    currentPiece = null;
    nextPiece    = createPiece(drawFromBag());
}

/**
 * READY → PLAYING: Start ボタン / Enter キーで呼ばれる。
 */
function startGame() {
    if (gameState !== STATE.READY) return;

    // NEXT に表示していたピースを currentPiece に昇格
    currentPiece = nextPiece;
    nextPiece    = createPiece(drawFromBag());

    gameState   = STATE.PLAYING;
    dropCounter = 0;

    updateUI();
    drawBoard();
    drawNextPiece();

    lastTime = performance.now();
    reqId = requestAnimationFrame(update);
}

/**
 * 任意状態 → PLAYING: Restart ボタン / GAMEOVER 中の Enter キーで呼ばれる。
 * 全変数を初期化してゲームを再スタートする。
 */
function restartGame() {
    if (reqId !== null) {
        cancelAnimationFrame(reqId);
        reqId = null;
    }

    board        = createBoard();
    score        = 0;
    level        = 1;
    lines        = 0;
    dropCounter  = 0;
    dropInterval = 1000;

    bag = [];
    refillBag();

    currentPiece = createPiece(drawFromBag());
    nextPiece    = createPiece(drawFromBag());

    gameState = STATE.PLAYING;

    updateUI();
    drawBoard();
    drawNextPiece();

    lastTime = performance.now();
    reqId = requestAnimationFrame(update);
}

/**
 * PLAYING ↔ PAUSED: Pause/Resume ボタン / P キーで呼ばれる。
 */
function togglePause() {
    if (gameState === STATE.PLAYING) {
        if (reqId !== null) {
            cancelAnimationFrame(reqId);
            reqId = null;
        }
        gameState = STATE.PAUSED;
        updateUI();
        drawBoard();
        drawNextPiece();

    } else if (gameState === STATE.PAUSED) {
        gameState = STATE.PLAYING;
        updateUI();
        drawBoard();
        drawNextPiece();
        lastTime = performance.now();
        reqId = requestAnimationFrame(update);
    }
}

// ============================================================
// キー入力ハンドラ
// ============================================================

document.addEventListener('keydown', event => {
    // スクロール等のブラウザデフォルト動作を抑制
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) {
        event.preventDefault();
    }

    switch (gameState) {
        case STATE.READY:
            if (event.code === 'Enter') startGame();
            break;

        case STATE.PLAYING:
            switch (event.code) {
                case 'ArrowLeft':  moveHorizontal(-1); drawBoard(); drawNextPiece(); break;
                case 'ArrowRight': moveHorizontal(1);  drawBoard(); drawNextPiece(); break;
                case 'ArrowDown':  drop();             drawBoard(); drawNextPiece(); break;
                case 'ArrowUp':    rotate();           drawBoard(); drawNextPiece(); break;
                case 'Space':      hardDrop();         drawBoard(); drawNextPiece(); break;
                case 'KeyP':       togglePause();      break;
            }
            break;

        case STATE.PAUSED:
            if (event.code === 'KeyP') togglePause();
            break;

        case STATE.GAMEOVER:
            if (event.code === 'Enter') restartGame();
            break;
    }
});

// ============================================================
// ボタンイベントリスナー
// ============================================================

document.getElementById('startBtn').addEventListener('click',   () => startGame());
document.getElementById('pauseBtn').addEventListener('click',   () => togglePause());
document.getElementById('restartBtn').addEventListener('click', () => restartGame());

// ============================================================
// 起動: READY 状態で初期化
// ============================================================

reqId     = null;
gameState = STATE.READY;
initGameVars();
updateUI();
drawBoard();
drawNextPiece();
