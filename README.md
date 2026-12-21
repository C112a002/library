# 索洛夫托爾尼斯暨瓦爾德里亞聯合帝國國立圖書館

繁體中文線上典藏網站，採用 React、Express、tRPC 與 Drizzle。網站以 Discord OAuth 登入，權限依伺服器端 Discord ID 名單檢查；所有上傳 PDF 均保存在私有物件儲存空間。

## 健康檢查與部署版本

`GET /api/health` 回傳服務健康狀態與目前 Railway Git 部署的 commit 短 SHA，例如 `{"status":"ok","revision":"d0beb8f5c55b"}`。此回應設為 `no-store`；非 Git 觸發的部署或未提供有效 SHA 時，`revision` 為 `null`。

## Discord OAuth 設定

在 Discord Developer Portal 建立或選擇 OAuth2 Application，於 OAuth2 Redirects 加入網站來源加上 `/api/library/auth/callback` 的完整網址。例如目前 Railway 部署使用：

`https://library-production-f02b4a4f.up.railway.app/api/library/auth/callback`

若日後更換 Railway 網域或使用正式網域，需在 Discord Developer Portal 加入實際網域的相同 callback path。網站只要求 `identify` scope，不需要 Bot Token 或 Discord 伺服器成員權限。

在部署平台的受保護環境變數設定下列值。請勿把真實憑證或 ID 寫入 Git、前端設定或聊天訊息。
可在 Discord 設定中開啟 Developer Mode，再從使用者個人資料複製 ID；名單內只填數字 ID，不要填使用者名稱。

| 變數 | 用途 |
| --- | --- |
| `LIBRARY_DISCORD_CLIENT_ID` | Discord OAuth Application 的 Client ID |
| `LIBRARY_DISCORD_CLIENT_SECRET` | Discord OAuth Application 的 Client Secret |
| `LIBRARY_ADMIN_DISCORD_IDS` | 可上傳 PDF 並發佈書籍的 Discord 使用者 ID；管理員也會自動取得機密典藏閱覽權；可用逗號或空白分隔多個 ID |
| `LIBRARY_CONFIDENTIAL_DISCORD_IDS` | 額外可檢索及下載機密書籍的 Discord 使用者 ID；不會因此取得上傳權；可用逗號或空白分隔多個 ID |

## Railway Storage Bucket

在 Railway 專案畫布選擇 **Create → Bucket**，建立 Bucket 並選擇 production 環境和區域。Bucket 建立後無法更換區域；保持私有，不要設定公開存取。接著到 Bucket 的 **Credentials**，用 Railway Variables 的 **Add Reference** 把它的 S3 值接到圖書館服務下列變數，不要把 Secret Access Key 寫進 Git。

| 圖書館服務變數 | Railway Bucket Credentials 來源 | 用途 |
| --- | --- | --- |
| `STORAGE_ENDPOINT` | `ENDPOINT` | S3 API endpoint，例如 `https://t3.storageapi.dev` |
| `STORAGE_REGION` | `REGION` | S3 region，例如 `auto` |
| `STORAGE_BUCKET_NAME` | `BUCKET` | S3 API bucket name（不是 `RAILWAY_BUCKET_NAME`） |
| `STORAGE_ACCESS_KEY_ID` | `ACCESS_KEY_ID` | Bucket S3 access key |
| `STORAGE_SECRET_ACCESS_KEY` | `SECRET_ACCESS_KEY` | Bucket S3 secret key |
| `STORAGE_FORCE_PATH_STYLE` | 手動設定 | 新建 Bucket 通常用 `false`；僅在 Credentials 指示使用 path-style 時設為 `true` |

新建 Railway Bucket 使用 virtual-hosted URL。若 Credentials 頁面指出使用 path-style URL，才把 `STORAGE_FORCE_PATH_STYLE` 設為 `true`。資料庫另需 `DATABASE_URL` 指向 Railway MySQL。`MANUS_API_URL` 和 `MANUS_API_KEY` 仍只供未使用於圖書館主要流程的 Manus 範本整合（例如生成公開圖片）使用；PDF 上傳及下載不再依賴它們。

Railway Storage Bucket 目前按儲存量以 US$0.015/GB-month 計費；Bucket API 操作和 Bucket egress 不另收費。Railway 目前未提供 Bucket 自動備份，請另行保留備份。若資料庫內已有指向 Manus 儲存空間或舊 R2 的書籍，需先把物件搬到 Railway Bucket 並保留資料庫中的 object key（例如 `private/books/...`），否則舊書目會保留但 PDF 無法下載。

若權限名單沒有設定，該名單視為空。管理員名單中的帳號可上傳及發佈，並自動取得機密閱覽權；`LIBRARY_CONFIDENTIAL_DISCORD_IDS` 可另外授權非管理員閱覽機密典藏，但不會給予上傳權。

## 書籍與檔案

登入只確認 Discord 帳號。一般使用者登入後不會自動取得管理或機密閱覽權限。只有管理員名單中的帳號可上傳及發佈 PDF，檔案上限為 20 MiB；管理員與機密閱覽名單中的帳號可檢索及下載機密書籍。伺服器會檢查 PDF 標頭，然後保存到私有 Railway Storage Bucket。每次下載都會再次檢查公開／機密分類與 Discord ID 權限，再簽發短效下載 URL。資料庫保存書目、發布者 ID 與檔案物件 key；session cookie 使用隨機 token，資料庫只保存 token 的 SHA-256 雜湊，最長有效 14 天，登出會撤銷 session。

## 開發命令

```sh
pnpm dev
pnpm check
pnpm test
pnpm build
pnpm db:migrate
```

變更資料庫 schema 時，使用 Drizzle 的新增遷移流程。這個專案的開發資料庫與正式網站共用，請勿為測試清除資料表或刪除書目。網站正式發布和自訂網域需於 Webdev 專案設定中另行完成。
