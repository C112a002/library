import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUpRight,
  BookMarked,
  BookOpen,
  Check,
  CircleAlert,
  Crown,
  FileText,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  LogIn,
  LogOut,
  Search,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";

type LibraryBook = {
  id: string;
  title: string;
  description: string;
  isConfidential: boolean;
  fileSizeBytes: number;
  publishedAt: string;
};

type AuthState = {
  authenticated: boolean;
  username?: string;
  avatarUrl?: string | null;
  isAdmin: boolean;
  canReadConfidential: boolean;
  csrfToken?: string;
};

type ApiPayload = {
  error?: string;
  authorizationUrl?: string;
  books?: LibraryBook[];
  success?: boolean;
  title?: string;
};

const initialAuth: AuthState = {
  authenticated: false,
  isAdmin: false,
  canReadConfidential: false,
};

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "日期未詳";
  return new Intl.DateTimeFormat("zh-Hant-TW", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "PDF 文件";
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 1024 * 1024 ? 2 : 1)} MiB PDF`;
}

function encodeMetadata(value: object) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  bytes.forEach((byte) => (binary += String.fromCharCode(byte)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export default function Home() {
  const [auth, setAuth] = useState<AuthState>(initialAuth);
  const [books, setBooks] = useState<LibraryBook[]>([]);
  const [query, setQuery] = useState("");
  const [authLoading, setAuthLoading] = useState(true);
  const [booksLoading, setBooksLoading] = useState(true);
  const [loginLoading, setLoginLoading] = useState(false);
  const [uploadLoading, setUploadLoading] = useState(false);
  const [status, setStatus] = useState<{ kind: "info" | "success" | "error"; text: string } | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [isConfidential, setIsConfidential] = useState(false);
  const [pdf, setPdf] = useState<File | null>(null);

  const refreshAuth = useCallback(async () => {
    try {
      const response = await fetch("/api/library/auth/me", { credentials: "include", cache: "no-store" });
      const data = (await response.json()) as AuthState & ApiPayload;
      if (!response.ok) throw new Error(data.error || "無法讀取登入狀態。");
      setAuth(data);
    } catch {
      setAuth(initialAuth);
      setStatus({ kind: "error", text: "登入狀態暫時無法讀取，請重新整理頁面。" });
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const visibleBooks = useMemo(() => books, [books]);

  const loadBooks = useCallback(async (searchText: string) => {
    setBooksLoading(true);
    try {
      const params = new URLSearchParams();
      if (searchText.trim()) params.set("q", searchText.trim());
      const response = await fetch(`/api/library/books${params.size ? `?${params}` : ""}`, {
        credentials: "include",
        cache: "no-store",
      });
      const data = (await response.json()) as ApiPayload;
      if (!response.ok) throw new Error(data.error || "館藏目錄載入失敗。");
      setBooks(data.books ?? []);
    } catch {
      setBooks([]);
      setStatus({ kind: "error", text: "館藏目錄暫時無法載入，請稍後重試。" });
    } finally {
      setBooksLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadBooks(query), query ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [query, auth.authenticated, auth.canReadConfidential, loadBooks]);

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        document.getElementById("library-search")?.focus();
      }
    };
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  async function startDiscordLogin() {
    setLoginLoading(true);
    setStatus(null);
    try {
      const response = await fetch("/api/library/auth/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ origin: window.location.origin }),
      });
      const data = (await response.json()) as ApiPayload;
      if (!response.ok || !data.authorizationUrl) {
        throw new Error(data.error || "Discord 登入目前無法使用。");
      }
      window.location.assign(data.authorizationUrl);
    } catch (error) {
      setStatus({ kind: "error", text: error instanceof Error ? error.message : "Discord 登入目前無法使用。" });
      setLoginLoading(false);
    }
  }

  async function logout() {
    setStatus(null);
    try {
      const response = await fetch("/api/library/auth/logout", {
        method: "POST",
        credentials: "include",
        headers: { "x-library-csrf": auth.csrfToken ?? "" },
      });
      const data = (await response.json()) as ApiPayload;
      if (!response.ok) throw new Error(data.error || "登出失敗。");
      setAuth(initialAuth);
      await loadBooks(query);
      setStatus({ kind: "success", text: "已安全登出。" });
    } catch (error) {
      setStatus({ kind: "error", text: error instanceof Error ? error.message : "登出失敗，請重試。" });
    }
  }

  async function publishPdf(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pdf) {
      setStatus({ kind: "error", text: "請先選擇 PDF 文件。" });
      return;
    }
    if (pdf.size > 20 * 1024 * 1024) {
      setStatus({ kind: "error", text: "檔案超過 20 MiB 上限，請選擇較小的 PDF。" });
      return;
    }
    if (pdf.type && pdf.type !== "application/pdf") {
      setStatus({ kind: "error", text: "只接受 PDF 格式。" });
      return;
    }
    setUploadLoading(true);
    setStatus(null);
    try {
      const response = await fetch("/api/library/books/upload", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/pdf",
          "x-library-csrf": auth.csrfToken ?? "",
          "x-library-metadata": encodeMetadata({ title, description, isConfidential }),
        },
        body: pdf,
      });
      const data = (await response.json()) as ApiPayload;
      if (!response.ok) throw new Error(data.error || "發佈失敗，請稍後再試。");
      setTitle("");
      setDescription("");
      setIsConfidential(false);
      setPdf(null);
      const input = document.getElementById("book-pdf") as HTMLInputElement | null;
      if (input) input.value = "";
      await loadBooks(query);
      setStatus({ kind: "success", text: `《${data.title ?? title}》已加入圖書館目錄。` });
    } catch (error) {
      setStatus({ kind: "error", text: error instanceof Error ? error.message : "發佈失敗，請稍後再試。" });
    } finally {
      setUploadLoading(false);
    }
  }

  return (
    <div className="library-site">
      <div className="top-line" />
      <header className="site-header">
        <a className="brand-lockup" href="#top" aria-label="索洛夫托爾尼斯暨瓦爾德里亞聯合帝國國立圖書館首頁">
          <span className="brand-mark"><img src="/imperial-crest.png" alt="索洛夫托爾尼斯暨瓦爾德里亞聯合帝國國立圖書館徽章" /></span>
          <span className="brand-copy">
            <span className="brand-name">索洛夫托爾尼斯暨瓦爾德里亞</span>
            <span className="brand-subtitle">聯合帝國國立圖書館</span>
          </span>
        </a>
        <nav className="header-nav" aria-label="主導覽">
          <a href="#catalog">館藏目錄</a>
          <a href="#reading">閱覽說明</a>
          {auth.authenticated ? (
            <div className="account-pill">
              {auth.avatarUrl ? <img className="account-avatar" src={auth.avatarUrl} alt="" /> : <span className="avatar-fallback">{auth.username?.slice(0, 1) ?? "讀"}</span>}
              <span className="account-name">{auth.username ?? "Discord 讀者"}</span>
              <button className="icon-button" onClick={() => void logout()} aria-label="登出" title="登出"><LogOut size={16} /></button>
            </div>
          ) : (
            <button className="button button-dark header-login" onClick={() => void startDiscordLogin()} disabled={authLoading || loginLoading}>
              {loginLoading ? <LoaderCircle className="spin" size={16} /> : <LogIn size={16} />}
              Discord 登入
            </button>
          )}
        </nav>
      </header>

      <main id="top">
        <section className="hero-section" aria-labelledby="hero-title">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-rule" /> 線上典藏 · 國立閱覽室</div>
            <h1 id="hero-title">典藏，向<br /><em>所有時代敞開。</em></h1>
            <p className="hero-description">索洛夫托爾尼斯暨瓦爾德里亞聯合帝國國立圖書館，為帝國的記憶、知識與文獻，保存一處安靜而長久的所在。</p>
            <div className="hero-actions">
              <a className="button button-dark" href="#catalog">閱覽館藏 <ArrowDown size={16} /></a>
              {!auth.authenticated && <button className="button button-outline" onClick={() => void startDiscordLogin()} disabled={loginLoading}><LogIn size={16} />以 Discord 登入</button>}
            </div>
            <div className="hero-note"><span className="status-dot" />純線上典藏 · 無實體閱覽地址</div>
          </div>
          <div className="hero-emblem" aria-label="索洛夫托爾尼斯暨瓦爾德里亞聯合帝國國立圖書館徽章">
            <div className="emblem-orbit orbit-one" /><div className="emblem-orbit orbit-two" />
            <img src="/imperial-crest.png" alt="" />
            <span className="emblem-caption">ARCHIVVM · IMPERII</span>
          </div>
          <div className="hero-footer-line"><span>國立典藏機構</span><span>數位閱覽 · 公元二〇二六年</span></div>
        </section>

        <section className="collection-banner" aria-label="館藏概覽">
          <div className="collection-mark"><BookMarked size={17} /></div>
          <div className="collection-copy"><span className="collection-label">館藏目錄</span><strong>{visibleBooks.length.toString().padStart(2, "0")}</strong><span>項可閱館藏</span></div>
          <div className="collection-divider" />
          <p>以書名或內容關鍵字，檢索已公開的帝國文獻。</p>
          <span className="collection-index">REGISTRA · 01</span>
        </section>

        {auth.authenticated && <div className="login-state"><span><ShieldCheck size={16} /></span><p>{auth.isAdmin ? "Discord 身分已確認；管理員發佈與機密典藏閱覽權限已啟用。" : auth.canReadConfidential ? "Discord 身分已確認；已授予機密典藏閱覽權限。" : "已以 Discord 訪客身分登入；目前沒有額外的管理或機密閱覽權限。"}</p></div>}

        {status && <div className={`status-message status-${status.kind}`} role="status"><span>{status.kind === "success" ? <Check size={17} /> : status.kind === "error" ? <CircleAlert size={17} /> : <ShieldCheck size={17} />}</span><p>{status.text}</p><button aria-label="關閉訊息" onClick={() => setStatus(null)}>×</button></div>}

        <section className="catalog-section" id="catalog" aria-labelledby="catalog-title">
          <div className="section-heading">
            <div>
              <div className="eyebrow"><span className="eyebrow-rule" /> INDEX OF COLLECTIONS</div>
              <h2 id="catalog-title">館藏目錄</h2>
              <p>收錄於索洛夫托爾尼斯暨瓦爾德里亞聯合帝國國立圖書館的數位典藏。</p>
            </div>
            <label className="search-field">
              <Search size={18} aria-hidden="true" />
              <input id="library-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜尋書名或內容" aria-label="搜尋館藏" />
              <kbd>⌘ K</kbd>
            </label>
          </div>

          <div className="catalog-table-head"><span>編目項目</span><span>典藏分類</span><span>登錄日期</span><span>閱覽</span></div>
          {booksLoading ? (
            <div className="catalog-empty loading-state"><LoaderCircle className="spin" size={22} /><span>正在檢索典藏目錄…</span></div>
          ) : visibleBooks.length ? (
            <div className="book-list">
              {visibleBooks.map((book, index) => (
                <article className="book-row" key={book.id}>
                  <div className="book-title-cell">
                    <span className="book-index">{String(index + 1).padStart(3, "0")}</span>
                    <span className="book-glyph"><BookOpen size={21} strokeWidth={1.5} /></span>
                    <div className="book-copy"><h3>{book.title}</h3><p>{book.description || "本書尚無簡介。"}</p></div>
                  </div>
                  <div className="book-category">{book.isConfidential ? <span className="tag tag-secret"><LockKeyhole size={12} />機密典藏</span> : <span className="tag tag-public">公開典藏</span>}</div>
                  <div className="book-date"><span>{formatDate(book.publishedAt)}</span><small>{formatBytes(book.fileSizeBytes)}</small></div>
                  <div className="book-action"><a className="read-link" href={`/api/library/books/${book.id}/download`} rel="noreferrer">開啟 PDF <ArrowUpRight size={15} /></a></div>
                </article>
              ))}
            </div>
          ) : (
            <div className="catalog-empty">
              <div className="empty-icon">{query ? <Search size={25} /> : <BookOpen size={27} />}</div>
              <div><h3>{query ? "未尋得相符的書目" : "典藏尚待入庫"}</h3><p>{query ? "請更換關鍵字，或清除搜尋條件。" : "目前尚無已發佈書籍。敬請稍後再訪，或由管理員登入後新增典藏。"}</p></div>
            </div>
          )}
          <div className="catalog-footnote"><span>顯示最多 100 筆相關典藏</span><span>本目錄依最近登錄日期排序</span></div>
        </section>

        {auth.authenticated && auth.isAdmin && (
          <section className="admin-section" aria-labelledby="admin-title">
            <div className="admin-heading"><span className="admin-icon"><Crown size={20} /></span><div><div className="eyebrow"><span className="eyebrow-rule" /> ARCHIVIST ACCESS</div><h2 id="admin-title">管理員 · 新增典藏</h2><p>PDF 將存入私有儲存空間，只有符合書籍閱覽權限的讀者才能下載。</p></div></div>
            <form className="upload-form" onSubmit={(event) => void publishPdf(event)}>
              <div className="form-grid">
                <label className="form-field"><span>書名 <b>必填</b></span><input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={180} placeholder="輸入完整書名" required /></label>
                <label className="form-field"><span>簡介 <small>選填</small></span><textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={1200} rows={3} placeholder="簡述本書內容與來源" /></label>
              </div>
              <label className="file-picker" htmlFor="book-pdf"><UploadCloud size={20} /><span><strong>{pdf ? pdf.name : "選擇 PDF 文件"}</strong><small>{pdf ? formatBytes(pdf.size) : "PDF 格式 · 上限 20 MiB"}</small></span><span className="file-browse">瀏覽檔案</span><input id="book-pdf" type="file" accept="application/pdf,.pdf" onChange={(event) => setPdf(event.target.files?.[0] ?? null)} /></label>
              <div className="upload-actions"><label className="secret-toggle"><input type="checkbox" checked={isConfidential} onChange={(event) => setIsConfidential(event.target.checked)} /><span className="toggle-visual" /><span><strong>標記為機密典藏</strong><small>僅授權的 Discord 帳號可檢索與下載</small></span></label><button className="button button-dark" type="submit" disabled={uploadLoading || !title.trim() || !pdf}>{uploadLoading ? <LoaderCircle className="spin" size={17} /> : <UploadCloud size={17} />}{uploadLoading ? "正在發佈…" : "發佈書籍"}</button></div>
            </form>
          </section>
        )}

        <section className="reading-section" id="reading">
          <div className="reading-seal"><KeyRound size={19} /></div>
          <div className="reading-copy"><div className="eyebrow"><span className="eyebrow-rule" /> 閱覽與典藏</div><h2>知識公開，權限分明。</h2><p>公開典藏供所有訪客閱覽。機密書籍只向已獲授權的 Discord 帳號開放；登入本身不會自動取得管理或機密閱覽權限。</p></div>
          <div className="reading-aside"><div><ShieldCheck size={16} /><span>身分由 Discord 驗證</span></div><div><LockKeyhole size={16} /><span>機密 PDF 私有保存</span></div></div>
        </section>
      </main>

      <footer className="site-footer"><div className="footer-brand"><img src="/imperial-crest.png" alt="" /><span>索洛夫托爾尼斯暨瓦爾德里亞聯合帝國<br /><strong>國立圖書館</strong></span></div><p>此為純線上典藏機構，不設實體閱覽地址。</p><a className="footer-request-link" href="https://docs.google.com/forms/d/e/1FAIpQLSfBiAKxuKn0o0IF9rqFliPm_GtJDk-jFy6k-hM_msm2qk_qrw/viewform?usp=header" target="_blank" rel="noopener noreferrer">申請機密典藏存取權限</a><span className="footer-seal">FIAT LUX · LET THERE BE LIGHT</span></footer>
      {auth.authenticated && authLoading && <span className="sr-only">正在讀取登入狀態</span>}
      {!auth.authenticated && !authLoading && <span className="sr-only">{authLoading ? "" : "訪客閱覽模式"}</span>}
    </div>
  );
}
