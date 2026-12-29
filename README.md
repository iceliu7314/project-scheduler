# 專案管理總覽

多人專案排程網站：**資料夾 → 專案 → 任務**，含摘要任務、前置作業、自訂欄位、甘特圖與引線。
網頁放在 GitHub Pages（`docs/`），資料存在 Firebase Firestore，不需要建置步驟。

## 使用

1. 用 Google 帳號登入，進入自己的專案環境；或輸入名字與對方當天的邀請碼，加入對方分享的資料夾。
2. 建立資料夾，進去後建立專案，再進去編排任務。
3. 拖曳列編號可移動任務（連同子任務）；列編號旁的「＋」或右鍵選單可插入任務。
4. 在資料夾按「分享」取得那個資料夾今天的邀請碼，也在同一個視窗移除成員。

總覽分成「我的專案」和「與我共享」；不要的共享資料夾按「離開」。

前置作業寫列編號，例如 `3`、`3FS+2`（完成後隔 2 個工作天）、`4SS`（同時開始）。工期 0 是里程碑。

每個 Google 帳號有一個自己的環境，別人看不到。邀請碼以資料夾為單位：加入後只看得到那個資料夾，能檢視裡面全部專案並開立自己的，但不能改別人的。管理者可在專案的「改名」視窗把專案轉給別人。

邀請碼每天台灣時間午夜失效，當天第一次按「分享」時產生新的；已加入的人不受影響。

只用邀請碼進入的人，身分記在瀏覽器裡；按「連結 Google 帳號」後，換裝置也能登入，原本的資料會保留。

## 自行架設

1. 在 [Firebase 主控台](https://console.firebase.google.com) 建立專案、Firestore 資料庫和網頁應用程式，並在 Authentication 啟用「匿名」與「Google」登入，再到 Authentication 的「設定 → 已授權網域」加入網站網域（例如 `iceliu7314.github.io`）。
2. 把網頁應用程式的設定填入 `docs/firebase-config.js`。
3. `npm install`
4. `firebase deploy --only firestore:rules --project <專案 ID>`
5. GitHub 儲存庫的 Settings → Pages 選 `main` 分支的 `/docs`。

`firebase-config.js` 的內容本來就是公開的；真正的防護在 `firestore.rules`。邀請碼只存在資料庫。

## 國定假日

資料是行政院人事行政總處的「政府行政機關辦公日曆表」，經公開鏡像 [ruyut/TaiwanCalendar](https://github.com/ruyut/TaiwanCalendar)（jsDelivr）查詢，只送出年份。查到的假日存在各專案的 `gov` 欄位，之後鏡像停用也不影響已帶入的年份。

## 開發

改完 `docs/` 後，提交前先執行 `npm run release` 換版本編號，開著網站的人才會收到更新。

- `npm test`：排程計算測試
- `node dev/live-test.mjs <環境 id> <有分享的資料夾> <它今天的邀請碼> <沒分享的資料夾> <沒分享資料夾裡的專案>`：對真的 Firebase 測試安全規則與同步，結束會清掉測試資料（規則剛部署的幾分鐘內可能時過時不過）
- `npm run dev`：開 http://localhost:4173 ，用瀏覽器內的模擬資料庫（`?u=xxx` 換使用者，u1 已登入）；`/two` 可並排測同步
