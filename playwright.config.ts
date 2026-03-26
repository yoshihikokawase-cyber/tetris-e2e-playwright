import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright E2E 設定
 *
 * - ローカルサーバー: http-server で app/ ディレクトリを配信
 * - ブラウザ: Chromium のみ
 * - 全テストでスクリーンショットを自動保存
 * - 失敗時に動画・trace を保存
 * - HTML レポートを自動生成（playwright-report/ に出力）
 */
export default defineConfig({
  // テストファイルの場所
  testDir: './tests',

  // テストを並列実行しない（Canvas ゲームはシングルスレッドで動くため直列が安全）
  fullyParallel: false,
  workers: 1,

  // CI 環境では test.only を禁止（誤コミット防止）
  forbidOnly: !!process.env.CI,

  // リトライ設定（CI: 2回 / ローカル: 1回）
  retries: process.env.CI ? 2 : 1,

  // レポーター設定
  // - html: テスト結果の HTML レポートを playwright-report/ に生成
  // - list: ターミナルにリアルタイムで結果を表示
  reporter: [
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['list'],
  ],

  // 全テスト共通設定
  use: {
    // ローカルサーバーの URL（webServer と合わせる）
    baseURL: 'http://127.0.0.1:3000',

    // 失敗時の最初のリトライで trace を記録（Steps・Network・Console を含む）
    trace: 'on-first-retry',

    // 全テストで実行後にスクリーンショットを自動保存
    // test-results/<テスト名>/ 以下に PNG で出力される
    screenshot: 'on',

    // 失敗したテストの動画を保存
    // test-results/<テスト名>/ 以下に webm で出力される
    video: 'on-first-retry',

    // ヘッドレスモード（CI でも動作するように）
    headless: true,
  },

  // テスト全体のタイムアウト
  timeout: 30_000,

  // expect のデフォルトタイムアウト
  expect: {
    timeout: 5_000,
  },

  // テスト対象ブラウザ（Chromium のみ）
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  // テスト実行前に http-server でアプリを起動する
  webServer: {
    // app/ ディレクトリを 3000 番ポートで配信
    // -c-1: キャッシュ無効 / --cors: クロスオリジン許可 / -s: ログ抑制
    command: 'npx http-server app -p 3000 -c-1 --cors -s',
    url: 'http://127.0.0.1:3000',

    // ローカルでは既存サーバーを再利用（CI では毎回起動）
    reuseExistingServer: !process.env.CI,

    // サーバー起動待ちのタイムアウト
    timeout: 15_000,
  },
});
