# 專案計畫：索洛夫托爾尼斯暨瓦爾德里亞聯合帝國國立圖書館

## 產品與實作

建立一個繁體中文、白色典藏風格的線上圖書館，使用者提供的帝國徽章作為網站標誌。首頁提供書籍目錄、搜尋、公開／機密典藏狀態，以及 Discord 登入入口。公開書籍可供任何訪客瀏覽；登入成功但未具特殊權限的一般使用者只看到簡潔的訪客狀態。管理員的 Discord 使用者 ID 由伺服器端環境設定比對，符合者可上傳 PDF、填寫書名與書籍描述並發佈。具機密瀏覽權限的 Discord 使用者 ID 才能取得機密書籍的清單與下載連結。

網站使用目前的 React、Express、tRPC、Drizzle、MySQL 範本。Discord 使用 OAuth2 authorization-code 流程，僅向 Discord 要求 `identify`，由後端交換授權碼並查詢 Discord 使用者 ID。登入 state 以單次 nonce 綁定短效 HttpOnly cookie；站內會話以獨立簽章 cookie 管理，並設 `HttpOnly`、`Secure`、`SameSite=None` 以支援 HTTPS Preview iframe。OAuth client secret 和 ID 權限清單僅存在伺服器環境，不送入前端。管理員和機密讀者清單以環境設定為準，不以資料庫 UI 欄位取代授權判斷。

書籍資料以資料庫保存標題、描述、機密分類、檔案物件 key、檔案大小與發布時間。所有上傳 PDF 先放在 `private/` 物件儲存路徑，即使是公開書籍也只透過後端授權後下載，避免直連 URL 繞過機密規則。管理員以授權後端取得短效上傳 URL，瀏覽器傳送 PDF，再由後端完成書目發佈；下載時重新檢查公開／機密及 Discord ID 權限。限制副檔名與 MIME 為 PDF、設定合理大小上限及隨機檔名。未設定 OAuth 憑證時，首頁仍可瀏覽；登入端點明確說明尚未完成設定，不以假登入代替。

主程式與重要職責：`client/src/pages/Home.tsx` 提供首頁、目錄、登入狀態與管理員上傳互動；`client/src/index.css` 管理響應式白底、深墨色字體與帝國暗紅／金色點綴；`server/_core/index.ts` 註冊 Discord OAuth、上傳簽名、完成發佈和授權下載 HTTP 端點；`server/library-auth.ts` 管理 OAuth state、Discord 使用者查詢、session 簽章與角色授權；`server/library-storage.ts` 管理物件儲存簽名；`server/library-db.ts` 管理書籍持久化；`drizzle/schema.ts` 與遷移定義書籍資料；`public/manus-routes.json` 列出網站頁面；根目錄 `app.config.ts` 設定專案徽章的固定 HTTPS URL。

## 設計方向

**設計運動：** 現代帝國典藏館，將十九世紀國立典藏機構的秩序感轉譯為清爽數位閱覽室。**核心原則：** 留白優先、徽章作為唯一主視覺、權限狀態清楚、手機閱讀友善。**色彩哲學：** 白與暖灰建立明亮閱讀感，墨黑承載正式資訊，少量深酒紅與淡金呼應皇室印記；不以黑底遮蔽使用者提供的黑色圖章。**版面：** 頂端細線導覽列與窄版內容欄，首頁以左右錯位的編目標題與大尺寸徽章形成主景，書籍採清晰的目錄列而非密集卡片牆。**識別元素：** 帝國徽章、細金色分隔線、帶編目編號感的標籤。**互動：** 登入、搜尋與上傳按鈕採明確文字標籤和狀態提示；機密內容僅在後端授權後出現。**動態：** 僅用輕微淡入或 hover 色彩轉換，尊重典藏資料的沉穩。**字體：** 中文使用系統繁體黑體作內文，標題採系統宋體／明體堆疊，英文小標使用系統襯線字。標題、正文、狀態標籤三級層次清楚。**品牌定位：** 帝國公民可在線檢索的正式典藏入口；氣質為莊重、清晰、克制。**品牌語氣：** 標題使用「典藏，向所有時代敞開。」；提示使用「登入後，您的訪客身分已確認。」**字標：** 簡潔的雙行全名配使用者徽章，不另造與徽章競爭的符號。**品牌色：** 帝國酒紅 `#7B2638`。

## 資料結構

- `users`：Discord ID、顯示名稱、頭像 URL、首次登入與最近登入時間。權限每次依伺服器環境清單重新判定。
- `books`：唯一 ID、標題、說明、機密旗標、`private/` 檔案 key、檔案大小、發布者 Discord ID、建立與發布時間、軟刪除時間。

## 依賴與交付限制

- 需由使用者在 Webdev 安全輸入卡設定 Discord OAuth client ID、client secret、管理員 Discord ID 清單、機密閱讀者 Discord ID 清單；正式 OAuth redirect URL 需登錄於 Discord Developer Portal。
- 私有 PDF 使用平台物件儲存與應用程式端短效簽名下載；資料庫與已發佈版本共用，開發時僅套用必要的新增表遷移。
- 圖書館實際 PDF 需由管理員登入後上傳；不在目錄中預填虛構書目。
- GitHub `library` 儲存庫尚不存在，完成首個 Manus checkpoint 後使用平台授權流程建立新的私有 GitHub 儲存庫並切換，保留主分支既有紀錄，不以一般 `gh repo create` 取代平台流程。
