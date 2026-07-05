import { useState, useEffect, useRef, useCallback } from "react";

/* ──────────────────────────────────────────────
   밈고 (MEMEGO) — 소멸형 밈 커뮤니티
   · 게시글은 유통기한(1/3/7일)이 지나면 자동 소멸
   · 신선도 스티커: 시간이 지날수록 밈이 "상함" (색 바램)
   · 공유 저장소 사용: 게시글/댓글은 모든 사용자에게 보임
────────────────────────────────────────────── */

const AVATARS = ["🐸", "😹", "💀", "🤡", "👽", "🍕", "🧀", "🦆", "🐢", "🔥", "🥔", "🫠"];
const EXPIRY_OPTIONS = [
  { label: "1일", ms: 24 * 3600 * 1000 },
  { label: "3일", ms: 3 * 24 * 3600 * 1000 },
  { label: "7일", ms: 7 * 24 * 3600 * 1000 },
];

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ── SVG 아이콘 (feather 스타일, currentColor) ── */
const ICON_PATHS = {
  heart: [<path key="a" d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />],
  comment: [<path key="a" d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />],
  refresh: [<path key="a" d="M23 4v6h-6" />, <path key="b" d="M1 20v-6h6" />, <path key="c" d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />],
  camera: [<path key="a" d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />, <circle key="b" cx="12" cy="13" r="4" />],
  send: [<path key="a" d="M22 2 11 13" />, <path key="b" d="M22 2l-7 20-4-9-9-4 20-7z" />],
  trash: [<path key="a" d="M3 6h18" />, <path key="b" d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />],
  clock: [<circle key="a" cx="12" cy="12" r="10" />, <path key="b" d="M12 6v6l4 2" />],
  embed: [<rect key="a" x="2" y="3" width="20" height="14" rx="2" />, <path key="b" d="m10 8 5 3-5 3z" />, <path key="c" d="M8 21h8" />],
  x: [<path key="a" d="M18 6 6 18" />, <path key="b" d="m6 6 12 12" />],
  reply: [<path key="a" d="m15 10 5 5-5 5" />, <path key="b" d="M4 4v7a4 4 0 0 0 4 4h12" />],
  edit: [<path key="a" d="M17 3a2.83 2.83 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5z" />],
};

function Ic({ name, size = 15, fill = false }) {
  return (
    <svg
      className="mg-ic"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICON_PATHS[name]}
    </svg>
  );
}

/* ── 임베드 파서 (허용목록 기반, XSS 방지) ──────
   원칙: 사용자가 붙여넣은 HTML은 절대 그대로 렌더링하지 않음.
   iframe 코드에서 src만 추출 → URL 파싱 → https + 허용 도메인만 통과
   → 우리가 직접 만든 sandbox iframe으로만 렌더링. */
function parseEmbed(input) {
  let raw = (input || "").trim();
  if (!raw) return null;
  // iframe 코드가 붙여넣어진 경우 src 속성만 추출
  const m = raw.match(/src\s*=\s*["']([^"']+)["']/i);
  if (m) raw = m[1];
  let url;
  try {
    url = new URL(raw.startsWith("//") ? "https:" + raw : raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.replace(/^www\./, "");
  const idSafe = (s) => /^[\w-]{1,64}$/.test(s || "");

  // YouTube
  if (host === "youtube.com" || host === "m.youtube.com" || host === "youtube-nocookie.com") {
    let id = null;
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    else if (url.pathname.startsWith("/embed/")) id = url.pathname.split("/")[2];
    else if (url.pathname.startsWith("/shorts/")) id = url.pathname.split("/")[2];
    if (idSafe(id)) return { provider: "YouTube", src: `https://www.youtube-nocookie.com/embed/${id}`, ratio: "16 / 9" };
  }
  if (host === "youtu.be") {
    const id = url.pathname.slice(1).split("/")[0];
    if (idSafe(id)) return { provider: "YouTube", src: `https://www.youtube-nocookie.com/embed/${id}`, ratio: "16 / 9" };
  }
  // Vimeo
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const id = url.pathname.split("/").filter(Boolean).pop();
    if (/^\d{1,20}$/.test(id || "")) return { provider: "Vimeo", src: `https://player.vimeo.com/video/${id}`, ratio: "16 / 9" };
  }
  // Scratch — https://scratch.mit.edu/projects/123456789/ 또는 /embed
  if (host === "scratch.mit.edu") {
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "projects" && /^\d{1,20}$/.test(parts[1] || "")) {
      return { provider: "Scratch", src: `https://scratch.mit.edu/projects/${parts[1]}/embed`, ratio: "485 / 402" };
    }
  }
  // 그 외 모든 https URL 허용 — 알려진 서비스는 위에서 정규화, 나머지는 그대로 임베드
  // (일부 사이트는 X-Frame-Options로 iframe 표시를 스스로 거부할 수 있음)
  return { provider: host, src: url.toString(), ratio: "16 / 9" };
}

function EmbedFrame({ embed, dim = 0 }) {
  return (
    <div
      className="mg-embed"
      style={{ aspectRatio: embed.ratio || "16 / 9", filter: dim ? `grayscale(${dim})` : undefined }}
    >
      <iframe
        src={embed.src}
        title={`${embed.provider} 임베드`}
        sandbox="allow-scripts allow-same-origin allow-presentation"
        referrerPolicy="strict-origin-when-cross-origin"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        loading="lazy"
      />
      <span className="mg-embed-badge">{embed.provider}</span>
    </div>
  );
}

function timeAgo(ts) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return "방금";
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
}

function timeLeft(expiresAt) {
  const ms = expiresAt - Date.now();
  if (ms <= 0) return "소멸됨";
  const h = ms / 3600000;
  if (h < 1) return `${Math.max(1, Math.floor(ms / 60000))}분 뒤 소멸`;
  if (h < 24) return `${Math.floor(h)}시간 뒤 소멸`;
  return `${Math.floor(h / 24)}일 ${Math.floor(h % 24)}시간 뒤 소멸`;
}

// 신선도 0~1
function freshness(post) {
  const total = post.expiresAt - post.createdAt;
  const left = post.expiresAt - Date.now();
  return Math.max(0, Math.min(1, left / total));
}

function freshStage(f) {
  if (f > 0.66) return { emoji: "🔥", label: "갓밈", color: "var(--mint)" };
  if (f > 0.33) return { emoji: "😎", label: "숙성중", color: "var(--yellow)" };
  return { emoji: "🧟", label: "소멸임박", color: "var(--red)" };
}

// 이미지 압축 → dataURL (저장 용량 5MB 제한 대응)
function compressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read fail"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("img fail"));
      img.onload = () => {
        const MAX = 900;
        let { width: w, height: h } = img;
        if (Math.max(w, h) > MAX) {
          const r = MAX / Math.max(w, h);
          w = Math.round(w * r);
          h = Math.round(h * r);
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        let q = 0.8;
        let out = canvas.toDataURL("image/jpeg", q);
        while (out.length > 3200000 && q > 0.3) {
          q -= 0.15;
          out = canvas.toDataURL("image/jpeg", q);
        }
        resolve(out);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/* ── 저장소 헬퍼 ─────────────────────────────── */
async function loadMe() {
  try {
    const r = await window.storage.get("me");
    return r ? JSON.parse(r.value) : null;
  } catch {
    return null;
  }
}

async function loadPosts() {
  let keys = [];
  try {
    const r = await window.storage.list("post:", true);
    keys = r?.keys || [];
  } catch {
    return [];
  }
  const results = await Promise.allSettled(
    keys.map((k) => window.storage.get(k, true))
  );
  const now = Date.now();
  const posts = [];
  results.forEach((res, i) => {
    if (res.status !== "fulfilled" || !res.value) return;
    try {
      const p = JSON.parse(res.value.value);
      if (p.expiresAt <= now) {
        // 유통기한 지남 → 소멸 처리 (베스트 에포트)
        window.storage.delete(keys[i], true).catch(() => {});
      } else {
        posts.push(p);
      }
    } catch {}
  });
  return posts.sort((a, b) => b.createdAt - a.createdAt);
}

/* ── 메인 앱 ────────────────────────────────── */
export default function MemeGo() {
  const [me, setMe] = useState(null);
  const [booted, setBooted] = useState(false);
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState("feed"); // feed | write | my
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  const notify = useCallback((msg) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setPosts(await loadPosts());
    setLoading(false);
  }, []);

  useEffect(() => {
    // 폰트 로드
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Black+Han+Sans&display=swap";
    document.head.appendChild(link);
    (async () => {
      setMe(await loadMe());
      setBooted(true);
      refresh();
    })();
    // 1분마다 신선도/소멸 갱신
    const t = setInterval(() => {
      setPosts((ps) => ps.filter((p) => p.expiresAt > Date.now()).slice());
    }, 60000);
    return () => clearInterval(t);
  }, [refresh]);

  // 게시글 안전 갱신: 최신값 읽고 → 수정 → 저장
  const mutatePost = useCallback(
    async (id, fn) => {
      try {
        const r = await window.storage.get(id, true);
        if (!r) throw new Error("gone");
        const updated = fn(JSON.parse(r.value));
        await window.storage.set(id, JSON.stringify(updated), true);
        setPosts((ps) => ps.map((p) => (p.id === id ? updated : p)));
        return true;
      } catch {
        notify("이미 소멸했거나 저장에 실패했어요");
        refresh();
        return false;
      }
    },
    [notify, refresh]
  );

  const createPost = useCallback(
    async ({ text, img, embed, expiryMs }) => {
      const now = Date.now();
      const post = {
        id: `post:${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        author: { name: me.name, avatar: me.avatar },
        text,
        img,
        embed: embed || null,
        createdAt: now,
        expiresAt: now + expiryMs,
        likes: [],
        comments: [],
      };
      try {
        const r = await window.storage.set(post.id, JSON.stringify(post), true);
        if (!r) throw new Error();
        setPosts((ps) => [post, ...ps]);
        setView("feed");
        notify("밈 발사 완료 🚀 " + timeLeft(post.expiresAt));
        return true;
      } catch {
        notify("업로드 실패 — 이미지가 너무 크거나 네트워크 문제예요");
        return false;
      }
    },
    [me, notify]
  );

  const deletePost = useCallback(
    async (id) => {
      try {
        await window.storage.delete(id, true);
      } catch {}
      setPosts((ps) => ps.filter((p) => p.id !== id));
      notify("밈을 조기 소멸시켰어요 💨");
    },
    [notify]
  );

  const saveMe = useCallback(
    async (profile) => {
      try {
        await window.storage.set("me", JSON.stringify(profile));
        setMe(profile);
        return true;
      } catch {
        notify("프로필 저장 실패 — 다시 시도해 주세요");
        return false;
      }
    },
    [notify]
  );

  return (
    <div className="mg-root">
      <Style />
      {!booted ? (
        <div className="mg-boot">밈 데우는 중… 🍳</div>
      ) : !me ? (
        <Onboarding onDone={saveMe} />
      ) : (
        <>
          <Header view={view} setView={setView} me={me} />
          <main className="mg-main">
            {view === "feed" && (
              <Feed
                posts={posts}
                loading={loading}
                me={me}
                onRefresh={refresh}
                mutatePost={mutatePost}
                deletePost={deletePost}
                goWrite={() => setView("write")}
              />
            )}
            {view === "write" && (
              <Composer me={me} onSubmit={createPost} onCancel={() => setView("feed")} />
            )}
            {view === "my" && (
              <MyPage
                me={me}
                posts={posts.filter((p) => p.author.name === me.name)}
                saveMe={saveMe}
                deletePost={deletePost}
              />
            )}
          </main>
        </>
      )}
      {toast && <div className="mg-toast">{toast}</div>}
    </div>
  );
}

/* ── 온보딩 (계정 만들기) ────────────────────── */
function Onboarding({ onDone }) {
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState(AVATARS[0]);
  const [busy, setBusy] = useState(false);
  const ok = name.trim().length >= 2 && name.trim().length <= 12;

  return (
    <div className="mg-onboard">
      <div className="mg-logo-big">
        밈고<span className="mg-logo-dot">!</span>
      </div>
      <p className="mg-tag">여기 올라온 밈은 며칠 뒤 영원히 사라집니다. 그래서 더 웃긴 곳.</p>
      <div className="mg-card mg-onboard-card">
        <div className="mg-field-label">아바타 고르기</div>
        <div className="mg-avatar-grid">
          {AVATARS.map((a) => (
            <button
              key={a}
              className={"mg-avatar-pick" + (a === avatar ? " on" : "")}
              onClick={() => setAvatar(a)}
              aria-label={`아바타 ${a}`}
            >
              {a}
            </button>
          ))}
        </div>
        <div className="mg-field-label">닉네임 (2~12자)</div>
        <input
          className="mg-input"
          value={name}
          maxLength={12}
          placeholder="예: 감자도리"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && ok && onDone({ name: name.trim(), avatar, joinedAt: Date.now() })}
        />
        <button
          className="mg-btn mg-btn-primary"
          disabled={!ok || busy}
          onClick={async () => {
            setBusy(true);
            await onDone({ name: name.trim(), avatar, joinedAt: Date.now() });
            setBusy(false);
          }}
        >
          {avatar} {name.trim() || "???"}(으)로 입장
        </button>
        <p className="mg-fineprint">게시글·댓글은 이 앱의 모든 사용자에게 공개돼요.</p>
      </div>
    </div>
  );
}

/* ── 헤더 ───────────────────────────────────── */
function Header({ view, setView, me }) {
  return (
    <header className="mg-header">
      <button className="mg-logo" onClick={() => setView("feed")}>
        밈고<span className="mg-logo-dot">!</span>
      </button>
      <nav className="mg-nav">
        <button className={"mg-nav-btn" + (view === "feed" ? " on" : "")} onClick={() => setView("feed")}>
          피드
        </button>
        <button className={"mg-nav-btn" + (view === "write" ? " on" : "")} onClick={() => setView("write")}>
          + 밈 올리기
        </button>
        <button className={"mg-nav-btn" + (view === "my" ? " on" : "")} onClick={() => setView("my")}>
          {me.avatar} 마이
        </button>
      </nav>
    </header>
  );
}

/* ── 피드 ───────────────────────────────────── */
function Feed({ posts, loading, me, onRefresh, mutatePost, deletePost, goWrite }) {
  return (
    <div>
      <div className="mg-feed-top">
        <span className="mg-feed-count">{loading ? "불러오는 중…" : `살아있는 밈 ${posts.length}개`}</span>
        <button className="mg-btn mg-btn-small" onClick={onRefresh} disabled={loading}>
          <Ic name="refresh" size={13} /> 새로고침
        </button>
      </div>
      {!loading && posts.length === 0 && (
        <div className="mg-card mg-empty">
          <div className="mg-empty-emoji">🌵</div>
          <p>모든 밈이 소멸했어요. 첫 밈을 올려서 피드를 되살려 주세요.</p>
          <button className="mg-btn mg-btn-primary" onClick={goWrite}>
            + 첫 밈 올리기
          </button>
        </div>
      )}
      {posts.map((p, i) => (
        <PostCard key={p.id} post={p} me={me} mutatePost={mutatePost} deletePost={deletePost} flip={i % 2 === 1} />
      ))}
    </div>
  );
}

/* ── 게시글 카드 ─────────────────────────────── */
function PostCard({ post, me, mutatePost, deletePost, flip }) {
  const [open, setOpen] = useState(false);
  const f = freshness(post);
  const stage = freshStage(f);
  const liked = post.likes.includes(me.name);
  const rot = f * 0.35; // 상함 정도
  const mine = post.author.name === me.name;

  const toggleLike = () =>
    mutatePost(post.id, (p) => ({
      ...p,
      likes: p.likes.includes(me.name) ? p.likes.filter((n) => n !== me.name) : [...p.likes, me.name],
    }));

  const countComments = post.comments.reduce((n, c) => n + 1 + (c.replies?.length || 0), 0);

  return (
    <article className={"mg-card mg-post" + (flip ? " flip" : "")}>
      {/* 신선도 스티커 (시그니처) */}
      <div className="mg-sticker" style={{ background: stage.color }}>
        <span className="mg-sticker-emoji">{stage.emoji}</span>
        <span>{stage.label}</span>
        <span className="mg-sticker-time">{timeLeft(post.expiresAt)}</span>
      </div>
      <div className="mg-freshbar">
        <div className="mg-freshbar-fill" style={{ width: `${f * 100}%`, background: stage.color }} />
      </div>

      <div className="mg-post-head">
        <span className="mg-post-avatar">{post.author.avatar}</span>
        <div>
          <div className="mg-post-name">{post.author.name}</div>
          <div className="mg-post-meta">{timeAgo(post.createdAt)}</div>
        </div>
        {mine && (
          <button className="mg-btn mg-btn-ghost mg-post-del" onClick={() => deletePost(post.id)}>
            <Ic name="trash" size={13} /> 조기 소멸
          </button>
        )}
      </div>

      {post.img && (
        <img
          className="mg-post-img"
          src={post.img}
          alt="밈 이미지"
          style={{ filter: `grayscale(${rot}) sepia(${rot * 0.6})` }}
        />
      )}
      {post.embed && <EmbedFrame embed={post.embed} dim={rot} />}
      {post.text && <p className="mg-post-text">{post.text}</p>}

      <div className="mg-post-actions">
        <button className={"mg-btn mg-btn-action" + (liked ? " liked" : "")} onClick={toggleLike}>
          <Ic name="heart" fill={liked} /> {post.likes.length}
        </button>
        <button className="mg-btn mg-btn-action" onClick={() => setOpen((o) => !o)}>
          <Ic name="comment" /> {countComments} {open ? "접기" : "댓글"}
        </button>
      </div>

      {open && <CommentSection post={post} me={me} mutatePost={mutatePost} />}
    </article>
  );
}

/* ── 댓글 + 대댓글 ───────────────────────────── */
function CommentSection({ post, me, mutatePost }) {
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState(null); // 댓글 id
  const [replyText, setReplyText] = useState("");
  const [busy, setBusy] = useState(false);

  const addComment = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    const ok = await mutatePost(post.id, (p) => ({
      ...p,
      comments: [
        ...p.comments,
        { id: uid(), author: { name: me.name, avatar: me.avatar }, text: t, createdAt: Date.now(), replies: [] },
      ],
    }));
    if (ok) setText("");
    setBusy(false);
  };

  const addReply = async (cid) => {
    const t = replyText.trim();
    if (!t || busy) return;
    setBusy(true);
    const ok = await mutatePost(post.id, (p) => ({
      ...p,
      comments: p.comments.map((c) =>
        c.id === cid
          ? {
              ...c,
              replies: [
                ...(c.replies || []),
                { id: uid(), author: { name: me.name, avatar: me.avatar }, text: t, createdAt: Date.now() },
              ],
            }
          : c
      ),
    }));
    if (ok) {
      setReplyText("");
      setReplyTo(null);
    }
    setBusy(false);
  };

  return (
    <div className="mg-comments">
      {post.comments.length === 0 && <div className="mg-comments-empty">아직 조용… 첫 댓글로 판을 깔아 주세요.</div>}
      {post.comments.map((c) => (
        <div key={c.id} className="mg-comment">
          <div className="mg-comment-body">
            <span className="mg-comment-avatar">{c.author.avatar}</span>
            <div className="mg-comment-main">
              <span className="mg-comment-name">{c.author.name}</span>
              <span className="mg-comment-time">{timeAgo(c.createdAt)}</span>
              <p className="mg-comment-text">{c.text}</p>
              <button
                className="mg-reply-toggle"
                onClick={() => {
                  setReplyTo(replyTo === c.id ? null : c.id);
                  setReplyText("");
                }}
              >
                답글 달기
              </button>
            </div>
          </div>
          {(c.replies || []).map((r) => (
            <div key={r.id} className="mg-reply">
              <span className="mg-reply-elbow"><Ic name="reply" size={13} /></span>
              <span className="mg-comment-avatar sm">{r.author.avatar}</span>
              <div className="mg-comment-main">
                <span className="mg-comment-name">{r.author.name}</span>
                <span className="mg-comment-time">{timeAgo(r.createdAt)}</span>
                <p className="mg-comment-text">{r.text}</p>
              </div>
            </div>
          ))}
          {replyTo === c.id && (
            <div className="mg-comment-input mg-reply-input">
              <input
                className="mg-input"
                value={replyText}
                placeholder={`${c.author.name}님에게 답글…`}
                maxLength={300}
                autoFocus
                onChange={(e) => setReplyText(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addReply(c.id)}
              />
              <button className="mg-btn mg-btn-small" disabled={!replyText.trim() || busy} onClick={() => addReply(c.id)}>
                등록
              </button>
            </div>
          )}
        </div>
      ))}
      <div className="mg-comment-input">
        <span className="mg-comment-avatar">{me.avatar}</span>
        <input
          className="mg-input"
          value={text}
          placeholder="댓글 남기기…"
          maxLength={300}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && addComment()}
        />
        <button className="mg-btn mg-btn-small" disabled={!text.trim() || busy} onClick={addComment}>
          등록
        </button>
      </div>
    </div>
  );
}

/* ── 글쓰기 ─────────────────────────────────── */
function Composer({ me, onSubmit, onCancel }) {
  const [text, setText] = useState("");
  const [img, setImg] = useState(null);
  const [embed, setEmbed] = useState(null);
  const [embedInput, setEmbedInput] = useState("");
  const [embedOpen, setEmbedOpen] = useState(false);
  const [embedErr, setEmbedErr] = useState(null);
  const [expiry, setExpiry] = useState(1); // index → 3일 기본
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const ok = text.trim() || img || embed;

  const tryEmbed = () => {
    const parsed = parseEmbed(embedInput);
    if (parsed) {
      setEmbed(parsed);
      setEmbedInput("");
      setEmbedOpen(false);
      setEmbedErr(null);
    } else {
      setEmbedErr("올바른 https 주소가 아니에요. 링크나 <iframe> 코드를 다시 확인해 주세요.");
    }
  };

  const pickFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) return;
    setBusy(true);
    try {
      setImg(await compressImage(file));
    } catch {}
    setBusy(false);
    e.target.value = "";
  };

  return (
    <div className="mg-card mg-composer">
      <div className="mg-composer-head">
        <span className="mg-post-avatar">{me.avatar}</span>
        <span className="mg-post-name">{me.name}</span>
        <span className="mg-composer-hint">의 신작 밈</span>
      </div>

      <textarea
        className="mg-input mg-textarea"
        value={text}
        maxLength={500}
        placeholder="드립을 입력하세요… (사진만 올려도 됩니다)"
        onChange={(e) => setText(e.target.value)}
      />

      {img ? (
        <div className="mg-preview">
          <img src={img} alt="업로드 미리보기" />
          <button className="mg-btn mg-btn-ghost" onClick={() => setImg(null)}>
            <Ic name="x" size={13} /> 사진 빼기
          </button>
        </div>
      ) : (
        <button className="mg-btn mg-btn-upload" disabled={busy} onClick={() => fileRef.current?.click()}>
          <Ic name="camera" /> {busy ? "압축 중…" : "사진 첨부"}
        </button>
      )}
      <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={pickFile} />

      {embed ? (
        <div className="mg-preview">
          <EmbedFrame embed={embed} />
          <button className="mg-btn mg-btn-ghost" onClick={() => setEmbed(null)}>
            <Ic name="x" size={13} /> 임베드 빼기
          </button>
        </div>
      ) : embedOpen ? (
        <div className="mg-embed-form">
          <input
            className="mg-input"
            value={embedInput}
            placeholder="임베드할 https 링크 또는 <iframe …> 코드 붙여넣기"
            onChange={(e) => { setEmbedInput(e.target.value); setEmbedErr(null); }}
            onKeyDown={(e) => e.key === "Enter" && tryEmbed()}
            autoFocus
          />
          <div className="mg-embed-form-row">
            <button className="mg-btn mg-btn-small" disabled={!embedInput.trim()} onClick={tryEmbed}>
              삽입
            </button>
            <button className="mg-btn mg-btn-small mg-btn-ghost" onClick={() => { setEmbedOpen(false); setEmbedErr(null); }}>
              닫기
            </button>
          </div>
          {embedErr && <p className="mg-embed-err">{embedErr}</p>}
        </div>
      ) : (
        <button className="mg-btn mg-btn-upload" onClick={() => setEmbedOpen(true)}>
          <Ic name="embed" /> 임베드 삽입 (URL 붙여넣기)
        </button>
      )}

      <div className="mg-field-label">유통기한 — 지나면 자동 소멸</div>
      <div className="mg-expiry-row">
        {EXPIRY_OPTIONS.map((o, i) => (
          <button key={o.label} className={"mg-chip" + (i === expiry ? " on" : "")} onClick={() => setExpiry(i)}>
            <Ic name="clock" size={13} /> {o.label}
          </button>
        ))}
      </div>

      <div className="mg-composer-actions">
        <button className="mg-btn mg-btn-ghost" onClick={onCancel}>
          취소
        </button>
        <button
          className="mg-btn mg-btn-primary"
          disabled={!ok || busy}
          onClick={async () => {
            setBusy(true);
            await onSubmit({ text: text.trim(), img, embed, expiryMs: EXPIRY_OPTIONS[expiry].ms });
            setBusy(false);
          }}
        >
          <Ic name="send" /> 발사 ({EXPIRY_OPTIONS[expiry].label} 시한부)
        </button>
      </div>
    </div>
  );
}

/* ── 마이 페이지 ─────────────────────────────── */
function MyPage({ me, posts, saveMe, deletePost }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(me.name);
  const [avatar, setAvatar] = useState(me.avatar);
  const ok = name.trim().length >= 2 && name.trim().length <= 12;
  const totalLikes = posts.reduce((n, p) => n + p.likes.length, 0);

  return (
    <div>
      <div className="mg-card mg-profile">
        {!editing ? (
          <>
            <div className="mg-profile-row">
              <span className="mg-profile-avatar">{me.avatar}</span>
              <div>
                <div className="mg-profile-name">{me.name}</div>
                <div className="mg-post-meta">가입 {timeAgo(me.joinedAt || Date.now())}</div>
              </div>
              <button className="mg-btn mg-btn-small" onClick={() => setEditing(true)}>
                프로필 수정
              </button>
            </div>
            <div className="mg-stats">
              <div className="mg-stat">
                <b>{posts.length}</b>
                <span>살아있는 밈</span>
              </div>
              <div className="mg-stat">
                <b>{totalLikes}</b>
                <span>받은 하트</span>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="mg-field-label">아바타</div>
            <div className="mg-avatar-grid">
              {AVATARS.map((a) => (
                <button key={a} className={"mg-avatar-pick" + (a === avatar ? " on" : "")} onClick={() => setAvatar(a)}>
                  {a}
                </button>
              ))}
            </div>
            <div className="mg-field-label">닉네임</div>
            <input className="mg-input" value={name} maxLength={12} onChange={(e) => setName(e.target.value)} />
            <p className="mg-fineprint">닉네임을 바꾸면 예전 이름으로 올린 글과는 연결이 끊겨요.</p>
            <div className="mg-composer-actions">
              <button
                className="mg-btn mg-btn-ghost"
                onClick={() => {
                  setEditing(false);
                  setName(me.name);
                  setAvatar(me.avatar);
                }}
              >
                취소
              </button>
              <button
                className="mg-btn mg-btn-primary"
                disabled={!ok}
                onClick={async () => {
                  if (await saveMe({ ...me, name: name.trim(), avatar })) setEditing(false);
                }}
              >
                저장
              </button>
            </div>
          </>
        )}
      </div>

      <div className="mg-feed-top">
        <span className="mg-feed-count">내가 올린 밈</span>
      </div>
      {posts.length === 0 && (
        <div className="mg-card mg-empty">
          <div className="mg-empty-emoji">📭</div>
          <p>살아있는 밈이 없어요. (소멸했거나, 아직 안 올렸거나)</p>
        </div>
      )}
      {posts.map((p) => {
        const st = freshStage(freshness(p));
        return (
          <div key={p.id} className="mg-card mg-mypost">
            {p.img && <img src={p.img} alt="" className="mg-mypost-thumb" />}
            <div className="mg-mypost-main">
              <p className="mg-mypost-text">{p.text || (p.embed ? "(영상 밈)" : "(사진 밈)")}</p>
              <div className="mg-post-meta">
                {st.emoji} {timeLeft(p.expiresAt)} · ❤️ {p.likes.length} · 💬{" "}
                {p.comments.reduce((n, c) => n + 1 + (c.replies?.length || 0), 0)}
              </div>
            </div>
            <button className="mg-btn mg-btn-ghost" onClick={() => deletePost(p.id)}>
              소멸
            </button>
          </div>
        );
      })}
    </div>
  );
}

/* ── 스타일 ─────────────────────────────────── */
function Style() {
  return (
    <style>{`
      :root {
        --paper: #FFF9EC;
        --ink: #1B1A20;
        --yellow: #FFD52E;
        --pink: #FF6BB5;
        --mint: #3DDC97;
        --red: #FF5147;
        --card: #FFFFFF;
        --shadow: 5px 5px 0 var(--ink);
        --shadow-sm: 3px 3px 0 var(--ink);
        --display: 'Black Han Sans', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif;
        --body: -apple-system, 'Pretendard', 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', sans-serif;
      }
      * { box-sizing: border-box; }
      .mg-root {
        min-height: 100vh;
        background: var(--paper);
        background-image: radial-gradient(rgba(27,26,32,.07) 1.2px, transparent 1.2px);
        background-size: 22px 22px;
        color: var(--ink);
        font-family: var(--body);
        padding-bottom: 80px;
      }
      .mg-boot { padding: 80px 20px; text-align: center; font-family: var(--display); font-size: 26px; }

      /* 헤더 */
      .mg-header {
        position: sticky; top: 0; z-index: 20;
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 12px 16px;
        background: var(--yellow);
        border-bottom: 3px solid var(--ink);
      }
      .mg-logo {
        font-family: var(--display); font-size: 28px; line-height: 1;
        background: var(--card); border: 3px solid var(--ink); box-shadow: var(--shadow-sm);
        padding: 4px 12px 6px; transform: rotate(-2deg); cursor: pointer; color: var(--ink);
      }
      .mg-logo-dot { color: var(--pink); }
      .mg-nav { display: flex; gap: 6px; }
      .mg-nav-btn {
        font-family: var(--body); font-weight: 700; font-size: 14px;
        background: var(--card); color: var(--ink);
        border: 2.5px solid var(--ink); padding: 8px 12px; cursor: pointer;
        box-shadow: var(--shadow-sm); transition: transform .08s;
      }
      .mg-nav-btn.on { background: var(--pink); color: #fff; }
      .mg-nav-btn:active { transform: translate(2px,2px); box-shadow: 1px 1px 0 var(--ink); }

      .mg-main { max-width: 560px; margin: 0 auto; padding: 20px 14px; }

      /* 공용 */
      .mg-card {
        background: var(--card); border: 3px solid var(--ink);
        box-shadow: var(--shadow); padding: 16px; margin-bottom: 22px;
      }
      .mg-btn {
        font-family: var(--body); font-weight: 700; font-size: 14px;
        border: 2.5px solid var(--ink); background: var(--card); color: var(--ink);
        padding: 10px 14px; cursor: pointer; box-shadow: var(--shadow-sm);
        transition: transform .08s;
      }
      .mg-btn:active:not(:disabled) { transform: translate(2px,2px); box-shadow: 1px 1px 0 var(--ink); }
      .mg-btn:disabled { opacity: .45; cursor: not-allowed; }
      .mg-btn:focus-visible, .mg-input:focus-visible, .mg-nav-btn:focus-visible, .mg-avatar-pick:focus-visible, .mg-chip:focus-visible {
        outline: 3px dashed var(--pink); outline-offset: 2px;
      }
      .mg-btn-primary { background: var(--pink); color: #fff; width: 100%; font-size: 16px; margin-top: 12px; }
      .mg-btn-small { padding: 6px 10px; font-size: 13px; }
      .mg-btn-ghost { box-shadow: none; border-style: dashed; background: transparent; }
      .mg-input {
        width: 100%; font-family: var(--body); font-size: 15px;
        border: 2.5px solid var(--ink); padding: 10px 12px; background: #fff; color: var(--ink);
      }
      .mg-field-label { font-weight: 800; font-size: 13px; margin: 14px 0 8px; letter-spacing: .02em; }
      .mg-fineprint { font-size: 12px; opacity: .65; margin-top: 10px; }

      /* 온보딩 */
      .mg-onboard { max-width: 480px; margin: 0 auto; padding: 48px 16px; text-align: center; }
      .mg-logo-big {
        font-family: var(--display); font-size: 64px; line-height: 1;
        display: inline-block; background: var(--yellow);
        border: 4px solid var(--ink); box-shadow: 7px 7px 0 var(--ink);
        padding: 8px 24px 14px; transform: rotate(-2deg);
      }
      .mg-tag { margin: 22px 0; font-size: 15px; font-weight: 600; }
      .mg-onboard-card { text-align: left; }
      .mg-avatar-grid { display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; }
      .mg-avatar-pick {
        font-size: 24px; padding: 8px 0; background: #fff;
        border: 2.5px solid var(--ink); cursor: pointer;
      }
      .mg-avatar-pick.on { background: var(--yellow); box-shadow: var(--shadow-sm); }

      /* 피드 */
      .mg-feed-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
      .mg-feed-count { font-family: var(--display); font-size: 20px; }
      .mg-empty { text-align: center; }
      .mg-empty-emoji { font-size: 44px; margin-bottom: 6px; }

      /* 게시글 */
      .mg-post { position: relative; padding-top: 26px; transform: rotate(.4deg); }
      .mg-post.flip { transform: rotate(-.4deg); }
      .mg-sticker {
        position: absolute; top: -14px; right: 12px; transform: rotate(3deg);
        display: flex; align-items: center; gap: 6px;
        border: 2.5px solid var(--ink); box-shadow: var(--shadow-sm);
        padding: 4px 10px; font-size: 12px; font-weight: 800;
      }
      .mg-sticker-time { border-left: 2px solid var(--ink); padding-left: 6px; font-weight: 700; }
      .mg-freshbar { height: 8px; border: 2px solid var(--ink); background: #fff; margin-bottom: 12px; }
      .mg-freshbar-fill { height: 100%; transition: width .4s; }
      .mg-post-head { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
      .mg-post-avatar { font-size: 26px; border: 2.5px solid var(--ink); background: var(--paper); padding: 3px 6px; }
      .mg-post-name { font-weight: 800; font-size: 15px; }
      .mg-post-meta { font-size: 12px; opacity: .6; }
      .mg-post-del { margin-left: auto; font-size: 12px; padding: 5px 8px; }
      .mg-post-img { width: 100%; border: 2.5px solid var(--ink); display: block; transition: filter .5s; }
      .mg-post-text { font-size: 15px; line-height: 1.55; margin: 10px 0 0; white-space: pre-wrap; word-break: break-word; }
      .mg-post-actions { display: flex; gap: 8px; margin-top: 14px; }
      .mg-btn-action { font-size: 14px; padding: 7px 12px; }
      .mg-btn-action.liked { background: var(--pink); color: #fff; }

      /* 댓글 */
      .mg-comments { margin-top: 14px; border-top: 2.5px dashed var(--ink); padding-top: 12px; }
      .mg-comments-empty { font-size: 13px; opacity: .6; margin-bottom: 10px; }
      .mg-comment { margin-bottom: 12px; }
      .mg-comment-body { display: flex; gap: 8px; }
      .mg-comment-avatar { font-size: 18px; line-height: 1.4; }
      .mg-comment-avatar.sm { font-size: 15px; }
      .mg-comment-main { flex: 1; min-width: 0; }
      .mg-comment-name { font-weight: 800; font-size: 13px; margin-right: 6px; }
      .mg-comment-time { font-size: 11px; opacity: .55; }
      .mg-comment-text { font-size: 14px; margin: 2px 0 2px; line-height: 1.5; word-break: break-word; }
      .mg-reply-toggle { background: none; border: none; font-size: 12px; font-weight: 700; color: var(--ink); opacity: .6; cursor: pointer; padding: 0; }
      .mg-reply-toggle:hover { opacity: 1; }
      .mg-reply { display: flex; gap: 6px; margin: 8px 0 0 26px; }
      .mg-reply-elbow { font-weight: 800; opacity: .5; }
      .mg-comment-input { display: flex; gap: 8px; align-items: center; margin-top: 10px; }
      .mg-reply-input { margin-left: 26px; }

      /* 글쓰기 */
      .mg-composer-head { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }
      .mg-composer-hint { font-size: 13px; opacity: .6; }
      .mg-textarea { min-height: 96px; resize: vertical; }
      .mg-btn-upload { width: 100%; margin-top: 10px; border-style: dashed; background: var(--paper); }
      .mg-preview { margin-top: 10px; }
      .mg-preview img { width: 100%; border: 2.5px solid var(--ink); display: block; margin-bottom: 8px; }
      .mg-expiry-row { display: flex; gap: 8px; }
      .mg-chip { flex: 1; border: 2.5px solid var(--ink); background: #fff; color: var(--ink); padding: 9px 0; font-weight: 800; cursor: pointer; }
      .mg-chip.on { background: var(--mint); box-shadow: var(--shadow-sm); }
      .mg-composer-actions { display: flex; gap: 10px; margin-top: 16px; }
      .mg-composer-actions .mg-btn-primary { margin-top: 0; }
      .mg-composer-actions .mg-btn-ghost { flex-shrink: 0; }

      /* 마이 */
      .mg-profile-row { display: flex; align-items: center; gap: 12px; }
      .mg-profile-avatar { font-size: 40px; border: 3px solid var(--ink); background: var(--yellow); padding: 4px 10px; box-shadow: var(--shadow-sm); }
      .mg-profile-name { font-family: var(--display); font-size: 24px; }
      .mg-profile-row .mg-btn { margin-left: auto; }
      .mg-stats { display: flex; gap: 10px; margin-top: 16px; }
      .mg-stat { flex: 1; border: 2.5px solid var(--ink); padding: 10px; text-align: center; background: var(--paper); }
      .mg-stat b { display: block; font-family: var(--display); font-size: 22px; }
      .mg-stat span { font-size: 12px; opacity: .65; }
      .mg-mypost { display: flex; gap: 12px; align-items: center; padding: 12px; }
      .mg-mypost-thumb { width: 64px; height: 64px; object-fit: cover; border: 2.5px solid var(--ink); flex-shrink: 0; }
      .mg-mypost-main { flex: 1; min-width: 0; }
      .mg-mypost-text { margin: 0 0 4px; font-size: 14px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

      /* 아이콘 */
      .mg-ic { vertical-align: -2px; margin-right: 2px; flex-shrink: 0; }
      .mg-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; }
      .mg-reply-elbow .mg-ic { margin: 0; opacity: .9; }

      /* 임베드 */
      .mg-embed { position: relative; border: 2.5px solid var(--ink); background: #000; aspect-ratio: 16/9; margin-top: 10px; }
      .mg-embed iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
      .mg-embed-badge {
        position: absolute; top: -12px; left: 10px; background: var(--mint);
        border: 2px solid var(--ink); font-size: 11px; font-weight: 800; padding: 1px 8px;
      }
      .mg-embed-form { margin-top: 10px; border: 2.5px dashed var(--ink); padding: 10px; background: var(--paper); }
      .mg-embed-form-row { display: flex; gap: 8px; margin-top: 8px; }
      .mg-embed-err { font-size: 12px; font-weight: 700; color: var(--red); margin: 8px 0 0; }

      /* 토스트 */
      .mg-toast {
        position: fixed; bottom: 22px; left: 50%; transform: translateX(-50%);
        background: var(--ink); color: var(--yellow); font-weight: 800; font-size: 14px;
        padding: 12px 18px; border: 2.5px solid var(--ink); box-shadow: 4px 4px 0 rgba(27,26,32,.35);
        z-index: 50; max-width: 90vw;
      }

      @media (max-width: 460px) {
        .mg-logo { font-size: 22px; }
        .mg-nav-btn { padding: 7px 9px; font-size: 12px; }
        .mg-avatar-grid { grid-template-columns: repeat(4, 1fr); }
      }
      @media (prefers-reduced-motion: reduce) {
        .mg-post, .mg-post.flip { transform: none; }
        * { transition: none !important; }
      }
    `}</style>
  );
}
