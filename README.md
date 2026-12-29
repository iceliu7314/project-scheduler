# 專案管理總覽

用邀請碼進入的多人專案排程網站：**資料夾 → 專案 → 任務**，含摘要任務、前置作業、自訂欄位、甘特圖與引線。
網頁放在 GitHub Pages（`docs/`），資料存在 Firebase Firestore，不需要建置步驟。

## 使用

1. 輸入名字與邀請碼，進入總覽。
2. 建立資料夾，進去後建立專案，再進去編排任務。
3. 拖曳列編號可移動任務（連同子任務）；列編號旁的「＋」或右鍵選單可插入任務。
4. 管理者按右上角自己的名字，可以更換邀請碼或移除成員。

前置作業寫列編號，例如 `3`、`3FS+2`（完成後隔 2 個工作天）、`4SS`（同時開始）。工期 0 是里程碑。

所有成員都能檢視全部專案，但只有專案擁有者和管理者能編輯。管理者可在專案的「改名」視窗把專案轉給別人。

身分記在瀏覽器裡：換裝置或清除瀏覽資料後，需要重新輸入邀請碼，並會被視為新的成員。

## 自行架設

1. 在 [Firebase 主控台](https://console.firebase.google.com) 建立專案、Firestore 資料庫和網頁應用程式，並在 Authentication 啟用「匿名」登入。
2. 把網頁應用程式的設定填入 `docs/firebase-config.js`。
3. `npm install`
4. `firebase deploy --only firestore:rules,auth --project <專案 ID>`，接著**立刻**執行 `npm run setup` 產生邀請碼。
5. GitHub 儲存庫的 Settings → Pages 選 `main` 分支的 `/docs`。

`firebase-config.js` 的內容本來就是公開的；真正的防護在 `firestore.rules`。邀請碼只存在資料庫，請勿寫進程式碼。

## 國定假日

資料是行政院人事行政總處的「政府行政機關辦公日曆表」，經公開鏡像 [ruyut/TaiwanCalendar](https://github.com/ruyut/TaiwanCalendar)（jsDelivr）查詢，只送出年份。查到的假日存在各專案的 `gov` 欄位，之後鏡像停用也不影響已帶入的年份。

## 開發

改完 `docs/` 後，提交前先執行 `npm run release` 換版本編號，開著網站的人才會收到更新。

- `npm test`：排程計算測試
- `node dev/live-test.mjs <成員碼> <管理者碼>`：對真的 Firebase 測試安全規則與同步，結束會清掉測試資料（規則剛部署的幾分鐘內可能時過時不過）
- `npm run dev`：開 http://localhost:4173 ，用瀏覽器內的模擬資料庫（邀請碼 `member-code`、`admin-code`）；`/two` 可並排測同步
