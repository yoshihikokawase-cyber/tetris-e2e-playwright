/**
 * Tetris E2E テスト (Playwright)
 *
 * 重要: script.js のゲーム変数 (board, gameState, score 等) は
 * すべて `let` で宣言されているため window プロパティにならない。
 * page.evaluate / page.waitForFunction で参照する際は
 * 文字列式 (string expression) を使い、直接変数名でアクセスする。
 *
 *   ✗ (window as any).gameState  → undefined
 *   ✓ page.evaluate('gameState') → 'playing'
 *
 * UI 要素のセレクターは data-testid 属性を使用する。
 */

import { test, expect, type Page } from '@playwright/test';

// ============================================================
// ヘルパー関数
// ============================================================

/**
 * ゲームページを開き、gameState が 'ready' になるまで待つ。
 */
async function loadGame(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction('gameState === "ready"', { timeout: 5_000 });
}

/**
 * Start ボタンをクリックし、gameState が 'playing' になるまで待つ。
 */
async function startGame(page: Page): Promise<void> {
  await page.click('[data-testid="start-btn"]');
  await page.waitForFunction('gameState === "playing"', { timeout: 5_000 });
}

/**
 * JS 経由でゲームオーバー状態に強制遷移させる。
 * rAF ループを止め、gameState を GAMEOVER に変更して UI を更新する。
 *
 * 文字列式で let グローバル変数に直接アクセス・代入する。
 */
async function forceGameOver(page: Page): Promise<void> {
  await page.evaluate(`
    if (reqId !== null) {
      cancelAnimationFrame(reqId);
      reqId = null;
    }
    gameState = STATE.GAMEOVER;
    updateUI();
    drawBoard();
    drawNextPiece();
  `);
  await page.waitForFunction('gameState === "gameover"', { timeout: 2_000 });
}

/**
 * 盤面の構造（ROWS×COLS の 2 次元配列）が壊れていないか確認する。
 */
async function assertBoardIntact(page: Page): Promise<void> {
  const intact = await page.evaluate<boolean>(
    'Array.isArray(board) && board.length === ROWS && board[0].length === COLS ' +
    '&& board.every(function(row){ return Array.isArray(row) && row.length === COLS; })'
  );
  expect(intact).toBe(true);
}

// ============================================================
// テストスイート
// ============================================================

test.describe('Tetris E2E テスト', () => {

  // ============================================================
  // 1. ページロード → READY 状態
  // ============================================================

  test('ページロード後に READY 状態・初期 UI が正しいこと', async ({ page }) => {
    await loadGame(page);

    // gameState が 'ready' であること（文字列式でアクセス）
    const state = await page.evaluate<string>('gameState');
    expect(state).toBe('ready');

    // オーバーレイが表示されていること
    await expect(page.locator('[data-testid="overlay"]')).toBeVisible();
    await expect(page.locator('[data-testid="overlay-title"]')).toHaveText('TETRIS');

    // canvas / next-canvas が存在すること
    await expect(page.locator('[data-testid="board"]')).toBeVisible();
    await expect(page.locator('[data-testid="next-canvas"]')).toBeVisible();

    // ボタン状態
    await expect(page.locator('[data-testid="start-btn"]')).toBeEnabled();
    await expect(page.locator('[data-testid="pause-btn"]')).toBeDisabled();
    await expect(page.locator('[data-testid="restart-btn"]')).toBeDisabled();

    // 初期スコア・レベル・ライン
    await expect(page.locator('[data-testid="score-text"]')).toHaveText('0');
    await expect(page.locator('[data-testid="level-text"]')).toHaveText('1');
    await expect(page.locator('[data-testid="lines-text"]')).toHaveText('0');

    // 内部変数と DOM が一致していること
    const internalScore = await page.evaluate<number>('score');
    const internalLevel = await page.evaluate<number>('level');
    const internalLines = await page.evaluate<number>('lines');
    expect(internalScore).toBe(0);
    expect(internalLevel).toBe(1);
    expect(internalLines).toBe(0);
  });

  // ============================================================
  // 2. START ボタン → PLAYING 状態
  // ============================================================

  test('START ボタンでゲームが開始されること', async ({ page }) => {
    await loadGame(page);
    await startGame(page);

    // オーバーレイが非表示になっていること
    const overlayHidden = await page.evaluate<boolean>(
      'document.getElementById("overlay").classList.contains("hidden")'
    );
    expect(overlayHidden).toBe(true);

    // ボタン状態が PLAYING に対応していること
    await expect(page.locator('[data-testid="start-btn"]')).toBeDisabled();
    await expect(page.locator('[data-testid="pause-btn"]')).toBeEnabled();
    await expect(page.locator('[data-testid="restart-btn"]')).toBeEnabled();

    // currentPiece と nextPiece が生成されていること
    const piecesReady = await page.evaluate<boolean>('currentPiece !== null && nextPiece !== null');
    expect(piecesReady).toBe(true);

    // rAF が動いていること（reqId が null でない）
    const reqIdActive = await page.evaluate<boolean>('reqId !== null');
    expect(reqIdActive).toBe(true);

    await assertBoardIntact(page);
  });

  // ============================================================
  // 3. PAUSE ボタン → PAUSED 状態
  // ============================================================

  test('PAUSE ボタンでゲームが一時停止されること', async ({ page }) => {
    await loadGame(page);
    await startGame(page);

    await page.click('[data-testid="pause-btn"]');
    await page.waitForFunction('gameState === "paused"', { timeout: 2_000 });

    // オーバーレイが表示されていること
    await expect(page.locator('[data-testid="overlay"]')).toBeVisible();
    await expect(page.locator('[data-testid="overlay-title"]')).toHaveText('PAUSED');

    // ボタンラベルが RESUME に変わっていること
    await expect(page.locator('[data-testid="pause-btn"]')).toHaveText('RESUME');

    // rAF が停止していること
    const reqIdIsNull = await page.evaluate<boolean>('reqId === null');
    expect(reqIdIsNull).toBe(true);
  });

  // ============================================================
  // 4. RESUME ボタン → PLAYING 状態に復帰
  // ============================================================

  test('RESUME ボタンでゲームが再開されること', async ({ page }) => {
    await loadGame(page);
    await startGame(page);

    // ポーズ
    await page.click('[data-testid="pause-btn"]');
    await page.waitForFunction('gameState === "paused"', { timeout: 2_000 });

    // レジューム（ボタンラベルが RESUME になっているのでクリック）
    await page.click('[data-testid="pause-btn"]');
    await page.waitForFunction('gameState === "playing"', { timeout: 2_000 });

    // オーバーレイが非表示に戻っていること
    const overlayHidden = await page.evaluate<boolean>(
      'document.getElementById("overlay").classList.contains("hidden")'
    );
    expect(overlayHidden).toBe(true);

    // ボタンラベルが PAUSE に戻っていること
    await expect(page.locator('[data-testid="pause-btn"]')).toHaveText('PAUSE');

    // rAF が再開していること
    const reqIdActive = await page.evaluate<boolean>('reqId !== null');
    expect(reqIdActive).toBe(true);
  });

  // ============================================================
  // 5. P キーでポーズ・レジュームが切り替わること
  // ============================================================

  test('P キーでポーズ・レジュームが切り替わること', async ({ page }) => {
    await loadGame(page);
    await startGame(page);

    // P キーでポーズ
    await page.keyboard.press('p');
    await page.waitForFunction('gameState === "paused"', { timeout: 2_000 });

    const stateAfterPause = await page.evaluate<string>('gameState');
    expect(stateAfterPause).toBe('paused');

    // P キーで再開
    await page.keyboard.press('p');
    await page.waitForFunction('gameState === "playing"', { timeout: 2_000 });

    const stateAfterResume = await page.evaluate<string>('gameState');
    expect(stateAfterResume).toBe('playing');
  });

  // ============================================================
  // 6. 基本キー操作（矢印・スペース）
  // ============================================================

  test('矢印キー・ソフトドロップ・ハードドロップがエラーなく動作すること', async ({ page }) => {
    await loadGame(page);
    await startGame(page);

    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowUp');    // 回転
    await page.keyboard.press('ArrowDown'); // ソフトドロップ
    await page.keyboard.press('Space');     // ハードドロップ

    // ゲームが有効な状態（playing または gameover）であること
    const state = await page.evaluate<string>('gameState');
    expect(['playing', 'gameover']).toContain(state);

    await assertBoardIntact(page);
  });

  // ============================================================
  // 7. GAMEOVER 時のオーバーレイ・ボタン状態
  // ============================================================

  test('ゲームオーバー時にオーバーレイが表示されボタン状態が正しいこと', async ({ page }) => {
    await loadGame(page);
    await startGame(page);
    await forceGameOver(page);

    const state = await page.evaluate<string>('gameState');
    expect(state).toBe('gameover');

    // オーバーレイが表示されていること
    await expect(page.locator('[data-testid="overlay"]')).toBeVisible();
    await expect(page.locator('[data-testid="overlay-title"]')).toHaveText('GAME OVER');

    // ボタン状態
    await expect(page.locator('[data-testid="restart-btn"]')).toBeEnabled();
    await expect(page.locator('[data-testid="pause-btn"]')).toBeDisabled();

    // rAF が停止していること
    const reqIdIsNull = await page.evaluate<boolean>('reqId === null');
    expect(reqIdIsNull).toBe(true);
  });

  // ============================================================
  // 8. GAMEOVER → RESTART でリセット・再開
  // ============================================================

  test('RESTART ボタンでゲームがリセット・再開されること', async ({ page }) => {
    await loadGame(page);
    await startGame(page);
    await forceGameOver(page);

    // RESTART ボタンをクリック
    await page.click('[data-testid="restart-btn"]');
    await page.waitForFunction('gameState === "playing"', { timeout: 3_000 });

    // スコア・レベル・ラインがリセットされていること（DOM）
    await expect(page.locator('[data-testid="score-text"]')).toHaveText('0');
    await expect(page.locator('[data-testid="level-text"]')).toHaveText('1');
    await expect(page.locator('[data-testid="lines-text"]')).toHaveText('0');

    // 内部変数もリセットされていること
    const internalScore = await page.evaluate<number>('score');
    const internalLevel = await page.evaluate<number>('level');
    const internalLines = await page.evaluate<number>('lines');
    expect(internalScore).toBe(0);
    expect(internalLevel).toBe(1);
    expect(internalLines).toBe(0);

    // currentPiece と nextPiece が再生成されていること
    const piecesReady = await page.evaluate<boolean>('currentPiece !== null && nextPiece !== null');
    expect(piecesReady).toBe(true);

    // オーバーレイが非表示になっていること
    const overlayHidden = await page.evaluate<boolean>(
      'document.getElementById("overlay").classList.contains("hidden")'
    );
    expect(overlayHidden).toBe(true);

    await assertBoardIntact(page);
  });

  // ============================================================
  // 9. 左端・右端での境界移動
  // ============================================================

  test('左端・右端まで移動してもクラッシュしないこと', async ({ page }) => {
    await loadGame(page);
    await startGame(page);

    for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowLeft');
    for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');

    // currentPiece.x が数値であること
    const pieceXIsNumber = await page.evaluate<boolean>(
      'currentPiece !== null && typeof currentPiece.x === "number"'
    );
    expect(pieceXIsNumber).toBe(true);

    await assertBoardIntact(page);
  });

  // ============================================================
  // 10. 高速連続入力・ストレステスト
  // ============================================================

  test('高速連続入力 (100回) でフリーズ・クラッシュしないこと', async ({ page }) => {
    await loadGame(page);
    await startGame(page);

    // dispatchEvent で 100 回の高速入力をシミュレート
    await page.evaluate(() => {
      const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
      for (let i = 0; i < 100; i++) {
        document.dispatchEvent(
          new KeyboardEvent('keydown', { code: keys[i % keys.length], bubbles: true })
        );
      }
    });

    // ゲームが応答可能な状態であること
    const isValid = await page.evaluate<boolean>(
      'typeof gameState === "string" && typeof score === "number" && Array.isArray(board)'
    );
    expect(isValid).toBe(true);

    await assertBoardIntact(page);
  });

});
