# 托爾尼斯暨瓦爾德里亞聯合帝國國立圖書館

繁體中文線上典藏網站，採用 React、Express、tRPC 與 Drizzle。網站以 Discord OAuth 登入，權限依伺服器端 Discord ID 名單檢查；所有上傳 PDF 均保存在私有物件儲存空間。

## Discord OAuth 設定

在 Discord Developer Portal 建立或選擇 OAuth2 Application，於 OAuth2 Redirects 加入網站來源加上 `/api/library/auth/callback` 的完整網址。例如目前預覽來源使用：

`https://8328-ih767r8d6wrox4nfpizib-ef2f88a8.sg1.manus.computer/api/library/auth/callback`

若日後使用正式網域，也須加入該正式網域的相同 callback path。網站只要求 `identify` scope，不需要 Bot Token 或 Discord 伺服器成員權限。

在 Webdev 專案的受保護環境變數設定下列值。請勿把真實憑證或 ID 寫入 Git、前端設定或聊天訊息。
可在 Discord 設定中開啟 Developer Mode，再從使用者個人資料複製 ID；名單內只填數字 ID，不要填使用者名稱。

| 變數 | 用途 |
| --- | --- |
| `LIBRARY_DISCORD_CLIENT_ID` | Discord OAuth Application 的 Client ID |
| `LIBRARY_DISCORD_CLIENT_SECRET` | Discord OAuth Application 的 Client Secret |
| `LIBRARY_ADMIN_DISCORD_IDS` | 可上傳 PDF 並發佈書籍的 Discord 使用者 ID；可用逗號或空白分隔多個 ID |
| `LIBRARY_CONFIDENTIAL_DISCORD_IDS` | 可檢索及下載機密書籍的 Discord 使用者 ID；可用逗號或空白分隔多個 ID |

若權限名單沒有設定，該名單視為空，任何帳號都不會取得該項權限。管理員身分不會自動取得機密閱覽權限，兩份名單彼此獨立。

## 書籍與檔案

登入只確認 Discord 帳號。一般使用者登入後不會自動取得管理或機密閱覽權限。只有管理員名單中的帳號可上傳及發佈 PDF，檔案上限為 20 MiB。伺服器會檢查 PDF 標頭，然後保存到私有物件儲存。每次下載都會再次檢查公開／機密分類與 Discord ID 權限。資料庫保存書目、發布者 ID 與檔案物件 key；session cookie 使用隨機 token，資料庫只保存 token 的 SHA-256 雜湊，最長有效 14 天，登出會撤銷 session。

## 開發命令

```sh
pnpm dev
pnpm check
pnpm test
pnpm build
pnpm db:migrate
```

變更資料庫 schema 時，使用 Drizzle 的新增遷移流程。這個專案的開發資料庫與正式網站共用，請勿為測試清除資料表或刪除書目。網站正式發布和自訂網域需於 Webdev 專案設定中另行完成。
